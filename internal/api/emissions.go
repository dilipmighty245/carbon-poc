package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"

	"saurient-platform/internal/telemetry"
	"saurient-platform/internal/telemetry/consumption"
)

const maxConsumptionWindow = 31 * 24 * time.Hour

// EmissionsHandler serves metered consumption and Scope 2 emissions derived from
// stored telemetry. Nothing here generates data: with no readings the answer is
// "no readings", never zero.
type EmissionsHandler struct {
	Telemetry   *telemetry.Store
	Consumption *consumption.Store
	// CountryOf returns the facility's country (name or code). It may be nil, in
	// which case callers must pass country explicitly.
	CountryOf func(ctx context.Context, tenantID, facilityID string) (string, error)
}

func (h *EmissionsHandler) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("/api/v1/telemetry/consumption", h.handleConsumption)
	mux.HandleFunc("/api/v1/telemetry/emissions", h.handleList)
	mux.HandleFunc("/api/v1/telemetry/emissions/calculate", h.handleCalculate)
}

type meterResult struct {
	SourceMode       string                      `json:"source_mode,omitempty"`
	MeterRole        string                      `json:"meter_role,omitempty"`
	AssetID          string                      `json:"asset_id,omitempty"`
	MappingSnapshots []consumption.ProfilePeriod `json:"mapping_snapshots,omitempty"`
	Simulated        bool                        `json:"simulated,omitempty"`
	MeterID          string                      `json:"meter_id"`
	Kind             consumption.Kind            `json:"kind"`
	Description      string                      `json:"description,omitempty"`
	ProfileVersion   string                      `json:"profile_version,omitempty"`
	Assumptions      []string                    `json:"assumptions,omitempty"`
	Ignored          bool                        `json:"ignored,omitempty"`
	IgnoreReason     string                      `json:"ignore_reason,omitempty"`
	Error            string                      `json:"error,omitempty"`
	Unit             string                      `json:"unit,omitempty"`
	ValidQuantity    float64                     `json:"valid_quantity"`
	IntervalCounts   map[consumption.Status]int  `json:"interval_counts,omitempty"`
	Excluded         []excludedInterval          `json:"excluded_intervals,omitempty"`
	CoveredFrom      *time.Time                  `json:"covered_from,omitempty"`
	CoveredTo        *time.Time                  `json:"covered_to,omitempty"`
	Emissions        *emissionsResult            `json:"emissions,omitempty"`
	CalculationID    string                      `json:"calculation_id,omitempty"`
}

type excludedInterval struct {
	Start  time.Time          `json:"start"`
	End    time.Time          `json:"end"`
	Status consumption.Status `json:"status"`
	Reason string             `json:"reason"`
}

type emissionsResult struct {
	Country     string                         `json:"country"`
	KgCO2       float64                        `json:"kg_co2"`
	GasCoverage string                         `json:"gas_coverage"`
	CountedKWh  float64                        `json:"counted_kwh"`
	Complete    bool                           `json:"complete"`
	Factors     []consumption.FactorUse        `json:"factors_used"`
	ExcludedKWh map[consumption.Status]float64 `json:"excluded_kwh,omitempty"`
	Warnings    []string                       `json:"warnings"`
}

func calculationProfile(periods []consumption.ProfilePeriod) consumption.MeterProfile {
	p := periods[len(periods)-1].Profile
	for _, period := range periods {
		if !period.Profile.Ignored {
			p = period.Profile
		}
	}
	return p
}

func meterFrom(meterID string, p consumption.MeterProfile, st *consumption.Stored) meterResult {
	m := meterResult{SourceMode: p.SourceMode, MeterRole: p.MeterRole, AssetID: p.AssetID, MappingSnapshots: st.Profiles, Simulated: p.Simulated, MeterID: meterID, Kind: p.Kind, Description: p.Description, ProfileVersion: p.Version,
		Assumptions:    p.Assumptions,
		IntervalCounts: map[consumption.Status]int{}}
	for _, iv := range st.Intervals {
		m.IntervalCounts[iv.Status]++
		if iv.Status == consumption.StatusOK {
			m.ValidQuantity += iv.Quantity
			m.Unit = iv.Unit
		} else {
			m.Excluded = append(m.Excluded, excludedInterval{iv.Start, iv.End, iv.Status, iv.Reason})
		}
		if m.Unit == "" {
			m.Unit = iv.Unit
		}
	}
	from, to := st.CoveredFrom, st.CoveredTo
	m.CoveredFrom, m.CoveredTo = &from, &to
	if c := st.Calculation; c != nil {
		m.Simulated = c.Simulated
		warnings := c.Warnings
		if warnings == nil {
			warnings = []string{}
		}
		m.Emissions = &emissionsResult{Country: c.Country, KgCO2: c.KgCO2, GasCoverage: c.GasCoverage, CountedKWh: c.CountedKWh,
			Complete: c.Complete, Factors: c.FactorsUsed, ExcludedKWh: c.ExcludedKWh, Warnings: warnings}
	}
	return m
}

func (h *EmissionsHandler) ready(w http.ResponseWriter, r *http.Request, write bool) (tenant string, ok bool) {
	setCORSHeaders(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return "", false
	}
	want := http.MethodGet
	if write {
		want = http.MethodPost
	}
	if r.Method != want {
		writeJSONError(w, "method not allowed", http.StatusMethodNotAllowed)
		return "", false
	}
	tenant, ok = telemetryTenant(w, r, write)
	if !ok {
		return "", false
	}
	if h.Telemetry == nil || h.Consumption == nil {
		writeJSONError(w, "telemetry database is not configured", http.StatusServiceUnavailable)
		return "", false
	}
	return tenant, true
}

// facilityCountry prefers an explicit country, then the facility's own.
func (h *EmissionsHandler) facilityCountry(ctx context.Context, tenant, facility, explicit string) (string, bool) {
	raw := explicit
	if raw == "" && h.CountryOf != nil {
		raw, _ = h.CountryOf(ctx, tenant, facility)
	}
	code := consumption.NormalizeCountry(raw)
	return code, code != ""
}

func parseWindow(from, to string) (time.Time, time.Time, error) {
	end := time.Now().UTC()
	start := end.Add(-24 * time.Hour)
	var err error
	if from != "" {
		if start, err = time.Parse(time.RFC3339Nano, from); err != nil {
			return start, end, errors.New("from and to must be RFC3339 timestamps")
		}
	}
	if to != "" {
		if end, err = time.Parse(time.RFC3339Nano, to); err != nil {
			return start, end, errors.New("from and to must be RFC3339 timestamps")
		}
	}
	if !end.After(start) {
		return start, end, errors.New("from must be before to")
	}
	if end.Sub(start) > maxConsumptionWindow {
		return start, end, errors.New("period may not exceed 31 days")
	}
	return start, end, nil
}

// handleConsumption previews every profiled meter of the facility's gateway for
// a period. It writes nothing.
func (h *EmissionsHandler) handleConsumption(w http.ResponseWriter, r *http.Request) {
	tenant, ok := h.ready(w, r, false)
	if !ok {
		return
	}
	q := r.URL.Query()
	facility := q.Get("facility_id")
	if facility == "" {
		writeJSONError(w, "facility_id is required", http.StatusBadRequest)
		return
	}
	from, to, err := parseWindow(q.Get("from"), q.Get("to"))
	if err != nil {
		writeJSONError(w, err.Error(), http.StatusBadRequest)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	source, err := h.Telemetry.Source(ctx, tenant, facility)
	if errors.Is(err, sql.ErrNoRows) {
		writeJSONError(w, "no telemetry device configured for this facility", http.StatusNotFound)
		return
	}
	if err != nil {
		writeJSONError(w, "telemetry storage unavailable", http.StatusServiceUnavailable)
		return
	}
	country, haveCountry := h.facilityCountry(ctx, tenant, facility, q.Get("country"))
	ids, err := h.Consumption.Meters(ctx, tenant, facility, source.GatewaySerial, from, to)
	if err != nil {
		writeJSONError(w, "telemetry storage unavailable", http.StatusServiceUnavailable)
		return
	}
	resolve, err := h.Consumption.ResolverForFacility(ctx, tenant, facility)
	if err != nil {
		writeJSONError(w, "meter configuration unavailable", http.StatusServiceUnavailable)
		return
	}
	meters := make([]meterResult, 0, len(ids))
	for _, id := range ids {
		req := consumption.Request{TenantID: tenant, FacilityID: facility, SourceID: source.ID, GatewaySerial: source.GatewaySerial, DeviceID: id, Country: country, From: from, To: to}
		periods, resolveErr := resolve(ctx, req)
		if resolveErr != nil {
			writeJSONError(w, "meter configuration unavailable", http.StatusServiceUnavailable)
			return
		}
		if len(periods) == 0 {
			meters = append(meters, meterResult{MeterID: id, Error: "mapping required: configure this meter for the selected period"})
			continue
		}
		profile := calculationProfile(periods)
		allIgnored := true
		for _, period := range periods {
			if !period.Profile.Ignored {
				allIgnored = false
			}
		}
		if allIgnored {
			meters = append(meters, meterResult{MeterID: id, Kind: profile.Kind, ProfileVersion: profile.Version, Ignored: true, IgnoreReason: profile.IgnoreReason, MappingSnapshots: periods})
			continue
		}
		if profile.Kind == consumption.KindElectricity && !haveCountry {
			meters = append(meters, meterResult{Simulated: profile.Simulated, MeterID: id, Kind: profile.Kind, Description: profile.Description,
				ProfileVersion: profile.Version, Assumptions: profile.Assumptions,
				Error: "facility country has no emission factor: set the facility country or pass country"})
			continue
		}
		st, _, err := h.Consumption.ComputeWithProfiles(ctx, req, periods)
		if err != nil {
			msg := err.Error()
			if errors.Is(err, consumption.ErrNoReadings) {
				msg = "fewer than two usable readings in this period"
			} else if errors.Is(err, consumption.ErrNoFactor) {
				msg = "no emission factor is available for this country and period"
			}
			meters = append(meters, meterResult{Simulated: profile.Simulated, MeterID: id, Kind: profile.Kind, Description: profile.Description,
				ProfileVersion: profile.Version, Assumptions: profile.Assumptions, Error: msg})
			continue
		}
		meters = append(meters, meterFrom(id, profile, st))
	}
	_ = json.NewEncoder(w).Encode(map[string]any{
		"facility_id": facility, "gateway_serial": source.GatewaySerial, "country": country,
		"from": from, "to": to, "meters": meters,
		"note": "Per-meter figures are not summed: main and sub-meters can overlap.",
	})
}

// handleCalculate computes and stores a calculation for one meter and period.
func (h *EmissionsHandler) handleCalculate(w http.ResponseWriter, r *http.Request) {
	tenant, ok := h.ready(w, r, true)
	if !ok {
		return
	}
	var body struct {
		FacilityID string `json:"facility_id"`
		MeterID    string `json:"meter_id"`
		From       string `json:"from"`
		To         string `json:"to"`
		Country    string `json:"country"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<16)).Decode(&body); err != nil || body.FacilityID == "" || body.MeterID == "" {
		writeJSONError(w, "facility_id and meter_id are required", http.StatusBadRequest)
		return
	}
	from, to, err := parseWindow(body.From, body.To)
	if err != nil {
		writeJSONError(w, err.Error(), http.StatusBadRequest)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	source, err := h.Telemetry.Source(ctx, tenant, body.FacilityID)
	if errors.Is(err, sql.ErrNoRows) {
		writeJSONError(w, "no telemetry device configured for this facility", http.StatusNotFound)
		return
	}
	if err != nil {
		writeJSONError(w, "telemetry storage unavailable", http.StatusServiceUnavailable)
		return
	}
	country, haveCountry := h.facilityCountry(ctx, tenant, body.FacilityID, body.Country)
	req := consumption.Request{TenantID: tenant, FacilityID: body.FacilityID, SourceID: source.ID, GatewaySerial: source.GatewaySerial, DeviceID: body.MeterID, Country: country, From: from, To: to}
	periods, resolveErr := h.Consumption.ProfilesFor(ctx, req)
	if resolveErr != nil {
		writeJSONError(w, "meter configuration unavailable", 503)
		return
	}
	if len(periods) == 0 {
		writeJSONError(w, "mapping required for this meter and period", 422)
		return
	}
	profile := calculationProfile(periods)
	allIgnored := true
	for _, period := range periods {
		if !period.Profile.Ignored {
			allIgnored = false
		}
	}
	if allIgnored {
		writeJSONError(w, "this mapping is monitoring-only or excluded", 422)
		return
	}
	switch {
	case profile.Kind == consumption.KindElectricity && !haveCountry:
		writeJSONError(w, "facility country has no emission factor: set the facility country or pass country", http.StatusUnprocessableEntity)
		return
	}
	st, err := h.Consumption.CalculateWithProfiles(ctx, req, periods)
	switch {
	case errors.Is(err, consumption.ErrMappingKind):
		writeJSONError(w, err.Error(), http.StatusUnprocessableEntity)
		return
	case errors.Is(err, consumption.ErrNoReadings):
		writeJSONError(w, "fewer than two usable readings in this period", http.StatusUnprocessableEntity)
		return
	case errors.Is(err, consumption.ErrNoFactor):
		writeJSONError(w, "no emission factor is available for this country and period", http.StatusUnprocessableEntity)
		return
	case err != nil:
		writeJSONError(w, "unable to calculate emissions", http.StatusServiceUnavailable)
		return
	}
	m := meterFrom(body.MeterID, profile, st)
	m.CalculationID = st.ID
	_ = json.NewEncoder(w).Encode(m)
}

// handleList returns saved calculations for a facility.
func (h *EmissionsHandler) handleList(w http.ResponseWriter, r *http.Request) {
	tenant, ok := h.ready(w, r, false)
	if !ok {
		return
	}
	facility := r.URL.Query().Get("facility_id")
	if facility == "" {
		writeJSONError(w, "facility_id is required", http.StatusBadRequest)
		return
	}
	limit := 20
	if v := r.URL.Query().Get("limit"); v != "" {
		var err error
		if limit, err = strconv.Atoi(v); err != nil || limit < 1 || limit > 200 {
			writeJSONError(w, "limit must be 1..200", http.StatusBadRequest)
			return
		}
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	list, err := h.Consumption.List(ctx, tenant, facility, limit)
	if err != nil {
		writeJSONError(w, "telemetry storage unavailable", http.StatusServiceUnavailable)
		return
	}
	_ = json.NewEncoder(w).Encode(map[string]any{"facility_id": facility, "calculations": list})
}
