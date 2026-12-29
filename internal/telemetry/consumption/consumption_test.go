package consumption

import (
	"context"
	"errors"
	"math"
	"testing"
	"time"

	"saurient-platform/internal/engine"
)

// Real payloads captured from SIAS gateways on 2026-12-23.
const (
	elec1 = `{"LOC":"HINDYS","SNO":"00101","DEVID":"0001","COMM":"1","INST":"LG6400N","VLL":"000000413.00","VLN":"000000238.52","TA":"000000129.30","WhRec":"00000073356232.0","VAhRec":"00000077043712.0","WhDel":"000000000.00","VAhDel":"000000000.00"}`
	elec2 = `{"LOC":"HINDYS","SNO":"00101","DEVID":"0001","COMM":"1","INST":"LG6400N","VLL":"000000418.52","VLN":"000000241.69","TA":"000000100.28","WhRec":"00000073357352.0","VAhRec":"00000077045032.0","WhDel":"000000000.00","VAhDel":"000000000.00"}`
	diag  = "{\n \"DEVID\":0,\n\"CSQ\": 15,\n\"DI0\": 1,\n\"BAT_VOL\": 2.35,\n\"BAT_PER\": 67\n}"
	flow  = `{"LOC":"DASAMI","SNO":"00100","DEVID":"28","COMM":"1","INST":"BOI_0287","FR":"-2.54","FT":"422"}`
)

var t0 = time.Date(2026, 12, 23, 9, 21, 4, 0, time.UTC)

func mustDecode(t *testing.T, payload string) Reading {
	t.Helper()
	r, err := DecodeReading([]byte(payload), "00101")
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func sample(t *testing.T, payload string, at time.Time, id string) Sample {
	r := mustDecode(t, payload)
	return Sample{MessageID: id, At: at, CommOK: r.CommOK, Values: r.Values}
}

func near(t *testing.T, name string, got, want, tol float64) {
	t.Helper()
	if math.Abs(got-want) > tol {
		t.Fatalf("%s = %v, want %v", name, got, want)
	}
}

func TestDecodeZeroPaddedStringsAndNumbers(t *testing.T) {
	r := mustDecode(t, elec1)
	if r.GatewaySerial != "00101" || r.DeviceID != "0001" || r.Instrument != "LG6400N" || !r.CommOK {
		t.Fatalf("identity: %+v", r)
	}
	near(t, "WhRec", r.Values["WhRec"], 73356232.0, 0)
	near(t, "VLL", r.Values["VLL"], 413, 0)
	if _, ok := r.Values["SNO"]; ok {
		t.Fatal("identifiers must not become values")
	}
}

func TestDecodeGatewayDiagnostic(t *testing.T) {
	r := mustDecode(t, diag)
	if !r.Diagnostic || r.GatewaySerial != "00101" || r.Values["BAT_PER"] != 67 {
		t.Fatalf("diagnostic: %+v", r)
	}
}

func TestDecodeRejectsBadInput(t *testing.T) {
	for _, p := range []string{`null`, `[]`, `{"SNO":"00101"}`, `{"DEVID":"0001"}`, `{"SNO":"","DEVID":"1"}`, `{"SNO":"00101","DEVID":""}`} {
		if _, err := DecodeReading([]byte(p), ""); err == nil {
			t.Fatalf("%s accepted", p)
		}
	}
	r, err := DecodeReading([]byte(`{"SNO":"00101","DEVID":"1","WhRec":"NaN","x":"abc","y":"Inf"}`), "")
	if err != nil || len(r.Values) != 0 {
		t.Fatalf("non-finite or text values must be dropped, got %+v %v", r, err)
	}
}

func TestDecodeCommLost(t *testing.T) {
	r := mustDecode(t, `{"SNO":"00100","DEVID":"27","COMM":"0","FR":"0.00","FT":"363"}`)
	if r.CommOK {
		t.Fatal("COMM 0 must mark the reading stale")
	}
}

func TestNormalizeDeviceID(t *testing.T) {
	for in, want := range map[string]string{"0001": "1", "0020": "20", "21": "21", "0": "0", "0000": "0"} {
		if got := NormalizeDeviceID(in); got != want {
			t.Fatalf("%q -> %q, want %q", in, got, want)
		}
	}
}

func profile(t *testing.T) MeterProfile {
	p, ok := DefaultProfiles().Lookup("00101", "0001")
	if !ok {
		t.Fatal("profile missing")
	}
	return p
}

func TestRealElectricityInterval(t *testing.T) {
	res, err := ComputeIntervals(profile(t), []Sample{
		sample(t, elec2, t0.Add(61*time.Second), "m2"),
		sample(t, elec1, t0, "m1"), // out of order on purpose
	})
	if err != nil || len(res.Intervals) != 1 {
		t.Fatalf("%v %+v", err, res)
	}
	iv := res.Intervals[0]
	if iv.Status != StatusOK || iv.StartMessageID != "m1" || iv.EndMessageID != "m2" {
		t.Fatalf("%+v", iv)
	}
	near(t, "kWh", iv.Quantity, 1.12, 1e-9) // 1120 Wh
	if iv.Unit != "kWh" || iv.ExportQuantity != 0 {
		t.Fatalf("%+v", iv)
	}
}

func TestIntervalFaults(t *testing.T) {
	p := profile(t)
	mk := func(wh, vah float64, at time.Duration) Sample {
		return Sample{MessageID: at.String(), At: t0.Add(at), CommOK: true,
			Values: map[string]float64{"WhRec": wh, "VAhRec": vah, "WhDel": 0}}
	}
	for _, tc := range []struct {
		name string
		a, b Sample
		want Status
	}{
		{"reset", mk(1000, 1100, 0), mk(10, 12, time.Minute), StatusResetSuspected},
		{"implausible", mk(0, 0, 0), mk(900000, 950000, time.Minute), StatusImplausible}, // 900 kWh in 1 min
		{"gap", mk(0, 0, 0), mk(1000, 1100, 20*time.Minute), StatusGap},
		{"pf above 1", mk(0, 0, 0), mk(1000, 800, time.Minute), StatusInconsistent},
		{"same time", mk(0, 0, 0), mk(10, 12, 0), StatusNonMonotonic},
		{"ok", mk(0, 0, 0), mk(1000, 1100, time.Minute), StatusOK},
	} {
		res, err := ComputeIntervals(p, []Sample{tc.a, tc.b})
		if err != nil || len(res.Intervals) != 1 {
			t.Fatalf("%s: %v %+v", tc.name, err, res)
		}
		if got := res.Intervals[0].Status; got != tc.want {
			t.Fatalf("%s: status %s (%s), want %s", tc.name, got, res.Intervals[0].Reason, tc.want)
		}
	}
}

func TestStaleAndIncompleteSamplesAreSkippedNotZero(t *testing.T) {
	p := profile(t)
	stale := Sample{MessageID: "s", At: t0.Add(30 * time.Second), CommOK: false, Values: map[string]float64{"WhRec": 5}}
	missing := Sample{MessageID: "x", At: t0.Add(40 * time.Second), CommOK: true, Values: map[string]float64{"VLL": 400}}
	res, err := ComputeIntervals(p, []Sample{
		sample(t, elec1, t0, "m1"), stale, missing, sample(t, elec2, t0.Add(61*time.Second), "m2"),
	})
	if err != nil || res.SkippedComm != 1 || res.SkippedMissing != 1 || len(res.Intervals) != 1 {
		t.Fatalf("%v %+v", err, res)
	}
	if res.Intervals[0].Status != StatusOK {
		t.Fatalf("stale value must not poison the interval: %+v", res.Intervals[0])
	}
}

func TestIgnoredAndUnknownDevices(t *testing.T) {
	ps := DefaultProfiles()
	boiler, _ := ps.Lookup("00101", "0020")
	if _, err := ComputeIntervals(boiler, nil); err == nil {
		t.Fatal("ignored boiler device must not produce intervals")
	}
	if _, ok := ps.Lookup("00101", "0099"); ok {
		t.Fatal("unknown device resolved")
	}
	if _, ok := ps.Lookup("00100", "28"); !ok {
		t.Fatal("flow meter profile missing")
	}
}

func TestWaterFlowIntervalsHaveNoEmissionsMethod(t *testing.T) {
	p, _ := DefaultProfiles().Lookup("00100", "28")
	a := Sample{MessageID: "a", At: t0, CommOK: true, Values: map[string]float64{"FT": 422}}
	b := Sample{MessageID: "b", At: t0.Add(time.Minute), CommOK: true, Values: map[string]float64{"FT": 424}}
	res, err := ComputeIntervals(p, []Sample{a, b})
	if err != nil || res.Intervals[0].Unit != "m3" || res.Intervals[0].Quantity != 2 {
		t.Fatalf("%v %+v", err, res)
	}
	if _, err := CalculateElectricity(p, res.Intervals, DefaultFactors(), "IN"); err == nil {
		t.Fatal("water must not be priced with an electricity factor")
	}
	r := mustDecode(t, flow)
	if r.Values["FR"] != -2.54 {
		t.Fatal("negative flow rate must be preserved, not clamped")
	}
}

func TestIndiaFactorByPeriod(t *testing.T) {
	f := DefaultFactors()
	for _, tc := range []struct {
		at           time.Time
		id           string
		extrapolated bool
	}{
		{time.Date(2025, 3, 31, 23, 0, 0, 0, ist), "IN-CEA-V21-FY2024-25", false},
		{time.Date(2025, 4, 1, 0, 0, 0, 0, ist), "IN-CEA-V22-FY2025-26", false},
		{time.Date(2026, 3, 31, 12, 0, 0, 0, ist), "IN-CEA-V22-FY2025-26", false},
		{t0, "IN-CEA-V22-FY2025-26", true}, // December 2026 is FY2026-27: not yet published
	} {
		res, err := f.Resolve("in", tc.at)
		if err != nil || res.Factor.ID != tc.id || res.Extrapolated != tc.extrapolated {
			t.Fatalf("%s: %+v %v", tc.at, res, err)
		}
	}
	if _, err := f.Resolve("IN", time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC)); !errors.Is(err, ErrNoFactor) {
		t.Fatalf("before the earliest factor must fail, got %v", err)
	}
}

func TestUnknownCountryFailsInsteadOfZero(t *testing.T) {
	if _, err := DefaultFactors().Resolve("XX", t0); !errors.Is(err, ErrNoFactor) {
		t.Fatalf("got %v", err)
	}
}

func TestExampleFactorsAreOptIn(t *testing.T) {
	ex := EmissionFactor{ID: "ex", Country: "IN", Quantity: "grid_electricity", Method: "location_based", KgPerKWh: 0.5,
		GasCoverage: "CO2", Status: FactorExample, Source: "illustration", SourceRef: "none",
		PeriodStart: t0.Add(-time.Hour), PeriodEnd: t0.Add(time.Hour)}
	r, err := NewFactorRegistry(ex)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := r.Resolve("IN", t0); !errors.Is(err, ErrNoFactor) {
		t.Fatal("example factor used without opt-in")
	}
	r.AllowExample = true
	if _, err := r.Resolve("IN", t0); err != nil {
		t.Fatal(err)
	}
}

func TestFactorValidation(t *testing.T) {
	base := EmissionFactor{ID: "a", Country: "IN", KgPerKWh: 1, Source: "s", SourceRef: "r", PeriodStart: t0, PeriodEnd: t0.Add(time.Hour)}
	bad := []EmissionFactor{
		{}, // nothing
		func() EmissionFactor { f := base; f.KgPerKWh = 0; return f }(),
		func() EmissionFactor { f := base; f.SourceRef = ""; return f }(),
		func() EmissionFactor { f := base; f.PeriodEnd = f.PeriodStart; return f }(),
	}
	for i, f := range bad {
		if _, err := NewFactorRegistry(f); err == nil {
			t.Fatalf("case %d accepted", i)
		}
	}
	if _, err := NewFactorRegistry(base, base); err == nil {
		t.Fatal("duplicate id accepted")
	}
}

func TestElectricityEmissionsEndToEnd(t *testing.T) {
	p := profile(t)
	res, _ := ComputeIntervals(p, []Sample{sample(t, elec1, t0, "m1"), sample(t, elec2, t0.Add(61*time.Second), "m2")})
	calc, err := CalculateElectricity(p, res.Intervals, DefaultFactors(), "IN")
	if err != nil {
		t.Fatal(err)
	}
	near(t, "kWh", calc.CountedKWh, 1.12, 1e-9)
	near(t, "kgCO2", calc.KgCO2, 1.12*0.675, 1e-9) // extrapolated FY2025-26 factor
	if !calc.Complete || calc.GasCoverage != "CO2" || len(calc.FactorsUsed) != 1 || !calc.FactorsUsed[0].Extrapolated {
		t.Fatalf("%+v", calc)
	}
	if !contains(calc.Warnings, "CO2 only") || !contains(calc.Warnings, "does not cover") {
		t.Fatalf("warnings must say CO2-only and extrapolated: %v", calc.Warnings)
	}
}

func TestExcludedIntervalsMakeResultIncompleteAndNeverZero(t *testing.T) {
	p := profile(t)
	bad := []Interval{{Status: StatusResetSuspected, Quantity: -5, Unit: "kWh", End: t0}}
	calc, err := CalculateElectricity(p, bad, DefaultFactors(), "IN")
	if err != nil {
		t.Fatal(err)
	}
	if calc.Complete || calc.CountedKWh != 0 || calc.ExcludedCount[StatusResetSuspected] != 1 {
		t.Fatalf("%+v", calc)
	}
	if !contains(calc.Warnings, "not a zero result") {
		t.Fatalf("%v", calc.Warnings)
	}
}

func TestMissingFactorBlocksCalculation(t *testing.T) {
	p := profile(t)
	ok := []Interval{{Status: StatusOK, Quantity: 1, Unit: "kWh", End: t0}}
	if _, err := CalculateElectricity(p, ok, DefaultFactors(), "BR"); !errors.Is(err, ErrNoFactor) {
		t.Fatalf("got %v", err)
	}
}

func TestGhanaFactorIsProvisional(t *testing.T) {
	p := profile(t)
	ok := []Interval{{Status: StatusOK, Quantity: 100, Unit: "kWh", End: time.Date(2024, 6, 1, 0, 0, 0, 0, time.UTC)}}
	calc, err := CalculateElectricity(p, ok, DefaultFactors(), "GH")
	if err != nil {
		t.Fatal(err)
	}
	near(t, "kgCO2", calc.KgCO2, 35, 1e-9)
	if !contains(calc.Warnings, "provisional") {
		t.Fatalf("%v", calc.Warnings)
	}
}

func contains(list []string, sub string) bool {
	for _, s := range list {
		for i := 0; i+len(sub) <= len(s); i++ {
			if s[i:i+len(sub)] == sub {
				return true
			}
		}
	}
	return false
}

func TestEngineWiring(t *testing.T) {
	p := profile(t)
	res, _ := ComputeIntervals(p, []Sample{sample(t, elec1, t0, "m1"), sample(t, elec2, t0.Add(61*time.Second), "m2")})
	calc, err := CalculateElectricity(p, res.Intervals, DefaultFactors(), "IN")
	if err != nil {
		t.Fatal(err)
	}
	inputs, err := EngineInputs(calc, false)
	if err != nil {
		t.Fatal(err)
	}
	rb := engine.CalculationRulebook{
		Version: "t", Scope2Formula: VarElectricityKWh + " * " + VarGridFactor, RequiredInputs: RequiredScope2Inputs,
	}
	out, err := engine.NewCELEngine().Evaluate(context.Background(), rb, inputs)
	if err != nil {
		t.Fatal(err)
	}
	near(t, "engine scope 2", out.Scope2Kg, calc.KgCO2, 1e-9)

	// Dropping a required input must fail instead of reporting zero.
	delete(inputs, VarGridFactor)
	if _, err := engine.NewCELEngine().Evaluate(context.Background(), rb, inputs); err == nil {
		t.Fatal("missing factor must block the calculation")
	}
}

func TestEngineInputsRefuseIncompleteData(t *testing.T) {
	partial := Calculation{CountedKWh: 5, KgCO2: 3, Complete: false, ExcludedCount: map[Status]int{StatusGap: 1}}
	if _, err := EngineInputs(partial, false); !errors.Is(err, ErrIncompleteData) {
		t.Fatalf("got %v", err)
	}
	if in, err := EngineInputs(partial, true); err != nil || in[VarElectricityKWh] != 5.0 {
		t.Fatalf("%v %v", in, err)
	}
	if _, err := EngineInputs(Calculation{}, true); !errors.Is(err, ErrIncompleteData) {
		t.Fatal("no data must never become zero emissions")
	}
}

func TestSimulatedSubmeterConsumption(t *testing.T) {
	p, ok := DefaultProfiles().Lookup("09001", "0001")
	if !ok || !p.Simulated || p.Description != "A-Block electricity submeter" {
		t.Fatalf("missing demo mapping: %+v", p)
	}
	at := time.Date(2026, 12, 29, 0, 0, 0, 0, time.UTC)
	samples := []Sample{
		{At: at, CommOK: true, Values: map[string]float64{"kWh": 100}},
		{At: at.Add(time.Minute), CommOK: true, Values: map[string]float64{"kWh": 102}},
		{At: at.Add(2 * time.Minute), CommOK: true, Values: map[string]float64{"kWh": 1}},
		{At: at.Add(3 * time.Minute), CommOK: false, Values: map[string]float64{"kWh": 500}},
		{At: at.Add(10 * time.Minute), CommOK: true, Values: map[string]float64{"kWh": 2}},
	}
	result, err := ComputeIntervals(p, samples)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Intervals) != 3 || result.SkippedComm != 1 {
		t.Fatalf("unexpected intervals: %+v", result)
	}
	if result.Intervals[0].Quantity != 2 || result.Intervals[0].Unit != "kWh" || result.Intervals[0].Status != StatusOK {
		t.Fatalf("kWh should not be divided by 1000: %+v", result.Intervals[0])
	}
	if result.Intervals[1].Status != StatusResetSuspected || result.Intervals[2].Status != StatusGap {
		t.Fatalf("quality checks lost: %+v", result.Intervals)
	}
	calc, err := CalculateElectricity(p, result.Intervals, DefaultFactors(), "IN")
	if err != nil {
		t.Fatal(err)
	}
	near(t, "demo kWh", calc.CountedKWh, 2, 1e-9)
	near(t, "demo CO2", calc.KgCO2, 1.35, 1e-9)
	if !calc.Simulated || !contains(calc.Warnings, "Simulated source") || calc.Complete {
		t.Fatalf("missing provenance or exclusions: %+v", calc)
	}
	for _, id := range []string{"0001", "0003", "0004", "0005", "0006", "0007", "0008", "0009", "0010", "0011", "0012"} {
		if profile, found := DefaultProfiles().Lookup("09001", id); !found || !profile.Simulated {
			t.Fatalf("missing profile %s", id)
		}
	}
	if _, found := DefaultProfiles().Lookup("09001", "0002"); found {
		t.Fatal("invented a meter not supplied by vendor")
	}
}
