package electricity

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"saurient-platform/internal/telemetry/consumption"
	"time"
)

type Reading struct {
	ID        string          `json:"id"`
	At        time.Time       `json:"received_at"`
	Payload   json.RawMessage `json:"payload"`
	Duplicate bool            `json:"duplicate"`
	Retained  bool            `json:"retained"`
}
type Manifest struct {
	Version     string                       `json:"version"`
	Batch       Batch                        `json:"batch"`
	SourceID    string                       `json:"source_id"`
	Gateway     string                       `json:"gateway_serial"`
	Country     string                       `json:"country"`
	TimeBasis   string                       `json:"timestamp_basis"`
	Readings    []Reading                    `json:"readings"`
	Mappings    []consumption.ProfilePeriod  `json:"mappings"`
	Diagnostics Diagnostics                  `json:"diagnostics"`
	Factors     []consumption.EmissionFactor `json:"factors"`
	Intervals   []consumption.Interval       `json:"intervals"`
	Calculation consumption.Calculation      `json:"calculation"`
	Result      Result                       `json:"result"`
	FrozenAt    time.Time                    `json:"frozen_at"`
	FrozenBy    string                       `json:"frozen_by"`
}
type Diagnostics struct {
	CandidateCount    int                        `json:"candidate_count"`
	AcceptedIntervals int                        `json:"accepted_intervals"`
	SkippedOffline    int                        `json:"skipped_offline"`
	SkippedMissing    int                        `json:"skipped_missing"`
	Exclusions        map[consumption.Status]int `json:"exclusions"`
	RequestedFrom     time.Time                  `json:"requested_from"`
	RequestedTo       time.Time                  `json:"requested_to"`
	TimeZone          string                     `json:"time_zone"`
	TimeBasis         string                     `json:"timestamp_basis"`
}

func Compute(b Batch, source, gateway, country string, periods []consumption.ProfilePeriod, readings []Reading, factors *consumption.FactorRegistry) (*Manifest, Diagnostics, error) {
	d := Diagnostics{CandidateCount: len(readings), Exclusions: map[consumption.Status]int{}, RequestedFrom: b.Input.From, RequestedTo: b.Input.To, TimeZone: b.Input.TimeZone, TimeBasis: "server_received_at"}
	if len(periods) == 0 {
		return nil, d, errors.New("mapping required for the selected meter and actual production window")
	}
	for _, p := range periods {
		if p.Profile.Kind != consumption.KindElectricity || p.Profile.Ignored {
			return nil, d, errors.New("the selected window must have an electricity mapping throughout its mapped periods")
		}
	}
	samples := make([]consumption.Sample, 0, len(readings))
	for _, raw := range readings {
		decoded, err := consumption.DecodeReading(raw.Payload, gateway)
		if err != nil || decoded.Diagnostic {
			return nil, d, fmt.Errorf("stored reading %s cannot be decoded", raw.ID)
		}
		if decoded.GatewaySerial != gateway || consumption.NormalizeDeviceID(decoded.DeviceID) != consumption.NormalizeDeviceID(b.Input.MeterID) {
			return nil, d, errors.New("reading belongs to another meter")
		}
		// No restart-safe device event ID exists. Retained or MQTT duplicate deliveries
		// cannot establish a fresh observation and must not silently earn an interval.
		if raw.Duplicate || raw.Retained {
			decoded.Fields = map[string]string{}
			decoded.Values = map[string]float64{}
			decoded.CommOK = false
		}
		samples = append(samples, consumption.Sample{MessageID: raw.ID, At: raw.At, Fields: decoded.Fields, Values: decoded.Values, CommOK: decoded.CommOK})
	}
	req := consumption.Request{TenantID: b.TenantID, FacilityID: b.FacilityID, SourceID: source, GatewaySerial: gateway, DeviceID: b.Input.MeterID, Country: country, From: b.Input.From, To: b.Input.To}
	out, _, err := consumption.ComputeMapped(req, periods, samples, factors)
	if err != nil {
		return nil, d, err
	}
	d.SkippedOffline = out.Result.SkippedComm
	d.SkippedMissing = out.Result.SkippedMissing
	for _, iv := range out.Intervals {
		if iv.Status == consumption.StatusOK {
			d.AcceptedIntervals++
		} else {
			d.Exclusions[iv.Status]++
		}
	}
	if d.AcceptedIntervals == 0 || out.Calculation == nil {
		return nil, d, errors.New("no usable electricity intervals; inspect gaps, resets, communication status and quality limits")
	}
	if out.Result.SkippedComm > 0 || out.Result.SkippedMissing > 0 {
		out.Calculation.Complete = false
		out.Calculation.Warnings = append(out.Calculation.Warnings, "Some deliveries were offline, retained, duplicate or missing a required register; only eligible bounding readings contribute.")
	}
	if out.Calculation.CountedKWh == 0 {
		warnings := []string{}
		for _, warning := range out.Calculation.Warnings {
			if warning != "no valid intervals: there is no result, not a zero result" {
				warnings = append(warnings, warning)
			}
		}
		out.Calculation.Warnings = warnings
	}
	result, err := Calculate(b.Input, *out.Calculation)
	if err != nil {
		return nil, d, err
	}
	for _, period := range periods {
		mode := period.Profile.SourceMode
		if mode == "" {
			mode = "unknown"
		}
		if result.SourceMode == "" {
			result.SourceMode = mode
		} else if result.SourceMode != mode {
			result.SourceMode = "mixed"
		}
	}
	return &Manifest{Version: MethodVersion, Diagnostics: d, Batch: b, SourceID: source, Gateway: gateway, Country: country, TimeBasis: d.TimeBasis, Readings: readings, Mappings: periods, Factors: factors.Snapshot(), Intervals: out.Intervals, Calculation: *out.Calculation, Result: result}, d, nil
}
func EncodeManifest(m Manifest) ([]byte, string, error) {
	raw, err := json.Marshal(m)
	if err != nil {
		return nil, "", err
	}
	if len(raw) > 32<<20 {
		return nil, "", errors.New("evidence exceeds the 32 MiB package limit")
	}
	hash := sha256.Sum256(raw)
	return raw, hex.EncodeToString(hash[:]), nil
}

// Reproduce uses only frozen inputs; live mappings, source settings and factors
// cannot change the result. The hash identifies these exact stored JSON bytes.
func Reproduce(raw []byte, wantHash string) (Result, error) {
	hash := sha256.Sum256(raw)
	if hex.EncodeToString(hash[:]) != wantHash {
		return Result{}, errors.New("evidence content hash does not match")
	}
	var m Manifest
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&m); err != nil {
		return Result{}, err
	}
	if m.Version != MethodVersion {
		return Result{}, errors.New("unsupported evidence method version")
	}
	factors, err := consumption.NewFactorRegistry(m.Factors...)
	if err != nil {
		return Result{}, err
	}
	again, _, err := Compute(m.Batch, m.SourceID, m.Gateway, m.Country, m.Mappings, m.Readings, factors)
	if err != nil {
		return Result{}, err
	}
	sameJSON := func(a, b any) bool {
		left, _ := json.Marshal(a)
		right, _ := json.Marshal(b)
		return bytes.Equal(left, right)
	}
	if !sameJSON(again.Intervals, m.Intervals) || !sameJSON(again.Calculation, m.Calculation) || !sameJSON(again.Diagnostics, m.Diagnostics) {
		return Result{}, errors.New("frozen interval or calculation trace does not reproduce")
	}
	a, b := again.Result, m.Result
	close := func(x, y float64) bool { return math.Abs(x-y) <= 1e-9*math.Max(1, math.Max(math.Abs(x), math.Abs(y))) }
	if !close(a.AllocatedKWh, b.AllocatedKWh) || !close(a.KgCO2, b.KgCO2) || !close(a.Intensity, b.Intensity) || a.GasCoverage != b.GasCoverage || a.Simulated != b.Simulated || a.CompleteIntervals != b.CompleteIntervals || a.SourceMode != b.SourceMode {
		return Result{}, errors.New("frozen result does not reproduce")
	}
	return a, nil
}
