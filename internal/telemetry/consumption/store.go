package consumption

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
)

// Store reads telemetry_messages and persists derived consumption. The tables
// are created by telemetry.OpenStore's migration.
type Store struct {
	DB       *sql.DB
	Profiles *ProfileSet
	Factors  *FactorRegistry
	now      func() time.Time
}

func NewStore(db *sql.DB, profiles *ProfileSet, factors *FactorRegistry) *Store {
	return &Store{DB: db, Profiles: profiles, Factors: factors, now: func() time.Time { return time.Now().UTC() }}
}

// SeedFactors inserts the registry's factors if absent. An existing row with the
// same id but different content is an error: factors are immutable, so a
// correction must be published under a new id.
func (s *Store) SeedFactors(ctx context.Context) error {
	for _, f := range s.Factors.factors {
		res, err := s.DB.ExecContext(ctx, `INSERT INTO emission_factors
		(id,country,quantity,method,kg_per_kwh,gas_coverage,source,source_url,source_ref,period_start,period_end,status,notes)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (id) DO NOTHING`,
			f.ID, f.Country, f.Quantity, f.Method, f.KgPerKWh, f.GasCoverage, f.Source, f.SourceURL, f.SourceRef,
			f.PeriodStart, f.PeriodEnd, string(f.Status), f.Notes)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 1 {
			continue
		}
		var kg float64
		var start, end time.Time
		var status string
		if err := s.DB.QueryRowContext(ctx, `SELECT kg_per_kwh,period_start,period_end,status FROM emission_factors WHERE id=$1`, f.ID).
			Scan(&kg, &start, &end, &status); err != nil {
			return err
		}
		if kg != f.KgPerKWh || !start.Equal(f.PeriodStart) || !end.Equal(f.PeriodEnd) || status != string(f.Status) {
			return fmt.Errorf("emission factor %s already stored with different content; publish the correction under a new id", f.ID)
		}
	}
	return nil
}

// Request selects one meter and period for a calculation.
type Request struct {
	TenantID, FacilityID string
	GatewaySerial        string
	DeviceID             string
	Country              string // required for electricity
	From, To             time.Time
}

// Stored is a persisted calculation.
type Stored struct {
	ID          string
	Calculation *Calculation // nil for kinds without an emissions method, such as water
	Intervals   []Interval
	Result      Result
	CoveredFrom time.Time
	CoveredTo   time.Time
}

var ErrNoReadings = errors.New("no usable readings in the requested period")

// LoadSamples decodes stored messages for one device. Messages with a parse
// error are left out; tenant and facility always constrain the query.
func (s *Store) LoadSamples(ctx context.Context, tenant, facility, gateway, device string, from, to time.Time) ([]Sample, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT id, received_at, payload FROM telemetry_messages
	WHERE tenant_id=$1 AND facility_id=$2 AND gateway_serial=$3
	AND COALESCE(NULLIF(ltrim(meter_id,'0'),''),'0')=$4
	AND parse_error='' AND received_at >= $5 AND received_at <= $6 ORDER BY received_at, id`,
		tenant, facility, gateway, NormalizeDeviceID(device), from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var samples []Sample
	for rows.Next() {
		var id string
		var at time.Time
		var payload []byte
		if err := rows.Scan(&id, &at, &payload); err != nil {
			return nil, err
		}
		r, err := DecodeReading(payload, gateway)
		if err != nil || r.Diagnostic {
			continue
		}
		samples = append(samples, Sample{MessageID: id, At: at, CommOK: r.CommOK, Values: r.Values})
	}
	return samples, rows.Err()
}

// Calculate computes the request and persists the intervals and calculation.
// Rerunning is idempotent for intervals; each calculation is appended as a new
// record.
func (s *Store) Calculate(ctx context.Context, req Request) (*Stored, error) {
	out, profile, err := s.Compute(ctx, req)
	if err != nil {
		return nil, err
	}
	out.ID = uuid.NewString()
	if err := s.persist(ctx, req, profile, out); err != nil {
		return nil, err
	}
	return out, nil
}

// Compute derives intervals and, where the device kind has an emissions method,
// the calculation, without writing anything. Reads use it for previews.
func (s *Store) Compute(ctx context.Context, req Request) (*Stored, MeterProfile, error) {
	if req.TenantID == "" || req.FacilityID == "" || req.GatewaySerial == "" || req.DeviceID == "" {
		return nil, MeterProfile{}, errors.New("tenant, facility, gateway and device are required")
	}
	if !req.To.After(req.From) {
		return nil, MeterProfile{}, errors.New("period end must be after its start")
	}
	profile, ok := s.Profiles.Lookup(req.GatewaySerial, req.DeviceID)
	if !ok {
		return nil, MeterProfile{}, fmt.Errorf("no meter profile for gateway %s device %s", req.GatewaySerial, req.DeviceID)
	}
	samples, err := s.LoadSamples(ctx, req.TenantID, req.FacilityID, req.GatewaySerial, req.DeviceID, req.From, req.To)
	if err != nil {
		return nil, MeterProfile{}, err
	}
	res, err := ComputeIntervals(profile, samples)
	if err != nil {
		return nil, MeterProfile{}, err
	}
	if len(res.Intervals) == 0 {
		return nil, MeterProfile{}, ErrNoReadings
	}
	out := &Stored{Intervals: res.Intervals, Result: res,
		CoveredFrom: res.Intervals[0].Start, CoveredTo: res.Intervals[len(res.Intervals)-1].End}

	if profile.Kind == KindElectricity {
		if req.Country == "" {
			return nil, MeterProfile{}, errors.New("country is required to select the emission factor")
		}
		calc, err := CalculateElectricity(profile, res.Intervals, s.Factors, req.Country)
		if err != nil {
			return nil, MeterProfile{}, err
		}
		// A calculation covering less of the period than requested is not a
		// whole-period figure, however clean its intervals are.
		if profile.MaxGap > 0 {
			if out.CoveredFrom.Sub(req.From) > profile.MaxGap || req.To.Sub(out.CoveredTo) > profile.MaxGap {
				calc.Complete = false
				calc.Warnings = append(calc.Warnings, fmt.Sprintf(
					"readings cover %s to %s, not the whole requested period", out.CoveredFrom.Format(time.RFC3339), out.CoveredTo.Format(time.RFC3339)))
			}
		}
		out.Calculation = &calc
	}
	return out, profile, nil
}

func (s *Store) persist(ctx context.Context, req Request, p MeterProfile, out *Stored) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := s.now()
	for _, iv := range out.Intervals {
		if _, err := tx.ExecContext(ctx, `INSERT INTO consumption_intervals
		(tenant_id,facility_id,gateway_serial,device_id,profile_version,kind,start_at,end_at,quantity,unit,export_quantity,status,reason,start_message_id,end_message_id,computed_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
		ON CONFLICT (tenant_id,facility_id,gateway_serial,device_id,profile_version,start_at,end_at) DO UPDATE SET
		quantity=EXCLUDED.quantity, unit=EXCLUDED.unit, export_quantity=EXCLUDED.export_quantity, status=EXCLUDED.status,
		reason=EXCLUDED.reason, start_message_id=EXCLUDED.start_message_id, end_message_id=EXCLUDED.end_message_id, computed_at=EXCLUDED.computed_at`,
			req.TenantID, req.FacilityID, req.GatewaySerial, NormalizeDeviceID(req.DeviceID), p.Version, string(p.Kind),
			iv.Start, iv.End, iv.Quantity, iv.Unit, iv.ExportQuantity, string(iv.Status), iv.Reason, iv.StartMessageID, iv.EndMessageID, now); err != nil {
			return err
		}
	}
	if c := out.Calculation; c != nil {
		factors, _ := json.Marshal(c.FactorsUsed)
		excluded, _ := json.Marshal(map[string]any{"kwh": c.ExcludedKWh, "count": c.ExcludedCount})
		warnings, _ := json.Marshal(c.Warnings)
		if c.Warnings == nil {
			warnings = []byte("[]")
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO emission_calculations
		(id,tenant_id,facility_id,gateway_serial,device_id,country,profile_version,requested_from,requested_to,covered_from,covered_to,
		 counted_kwh,kg_co2,gas_coverage,complete,factors_used,excluded,warnings,created_at)
		VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
			out.ID, req.TenantID, req.FacilityID, req.GatewaySerial, NormalizeDeviceID(req.DeviceID), c.Country, c.ProfileVersion,
			req.From, req.To, out.CoveredFrom, out.CoveredTo, c.CountedKWh, c.KgCO2, c.GasCoverage, c.Complete,
			string(factors), string(excluded), string(warnings), now); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// StoredCalculation is a row of emission_calculations.
type StoredCalculation struct {
	ID             string          `json:"id"`
	FacilityID     string          `json:"facility_id"`
	GatewaySerial  string          `json:"gateway_serial"`
	DeviceID       string          `json:"device_id"`
	Country        string          `json:"country"`
	ProfileVersion string          `json:"profile_version"`
	RequestedFrom  time.Time       `json:"requested_from"`
	RequestedTo    time.Time       `json:"requested_to"`
	CoveredFrom    *time.Time      `json:"covered_from,omitempty"`
	CoveredTo      *time.Time      `json:"covered_to,omitempty"`
	CountedKWh     float64         `json:"counted_kwh"`
	KgCO2          float64         `json:"kg_co2"`
	GasCoverage    string          `json:"gas_coverage"`
	Complete       bool            `json:"complete"`
	FactorsUsed    json.RawMessage `json:"factors_used"`
	Excluded       json.RawMessage `json:"excluded"`
	Warnings       json.RawMessage `json:"warnings"`
	CreatedAt      time.Time       `json:"created_at"`
}

// List returns the tenant's saved calculations for a facility, newest first.
func (s *Store) List(ctx context.Context, tenant, facility string, limit int) ([]StoredCalculation, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT id,facility_id,gateway_serial,device_id,country,profile_version,requested_from,requested_to,
	covered_from,covered_to,counted_kwh,kg_co2,gas_coverage,complete,factors_used,excluded,warnings,created_at
	FROM emission_calculations WHERE tenant_id=$1 AND facility_id=$2 ORDER BY created_at DESC, id LIMIT $3`, tenant, facility, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := make([]StoredCalculation, 0)
	for rows.Next() {
		var c StoredCalculation
		if err := rows.Scan(&c.ID, &c.FacilityID, &c.GatewaySerial, &c.DeviceID, &c.Country, &c.ProfileVersion, &c.RequestedFrom, &c.RequestedTo,
			&c.CoveredFrom, &c.CoveredTo, &c.CountedKWh, &c.KgCO2, &c.GasCoverage, &c.Complete, &c.FactorsUsed, &c.Excluded, &c.Warnings, &c.CreatedAt); err != nil {
			return nil, err
		}
		result = append(result, c)
	}
	return result, rows.Err()
}

// Meters lists the devices of a gateway that delivered usable readings in the
// period, as stored (leading zeros preserved).
func (s *Store) Meters(ctx context.Context, tenant, facility, gateway string, from, to time.Time) ([]string, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT DISTINCT meter_id FROM telemetry_messages
	WHERE tenant_id=$1 AND facility_id=$2 AND gateway_serial=$3 AND parse_error=''
	AND received_at >= $4 AND received_at <= $5 ORDER BY meter_id`, tenant, facility, gateway, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// NormalizeCountry maps the country names and codes facilities carry to the
// ISO alpha-2 code factors are keyed by. Unknown names return "".
func NormalizeCountry(v string) string {
	switch t := strings.ToUpper(strings.TrimSpace(v)); t {
	case "IN", "IND", "INDIA":
		return "IN"
	case "GH", "GHA", "GHANA":
		return "GH"
	default:
		if len(t) == 2 {
			return t
		}
		return ""
	}
}
