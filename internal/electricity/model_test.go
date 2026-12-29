package electricity

import (
	"encoding/json"
	"math"
	"saurient-platform/internal/telemetry/consumption"
	"testing"
	"time"
)

func fixture(t *testing.T) (Batch, []consumption.ProfilePeriod, []Reading, *consumption.FactorRegistry) {
	t.Helper()
	at := time.Date(2026, 1, 2, 10, 0, 0, 0, time.UTC)
	batch := Batch{ID: "batch-record", TenantID: "tenant", FacilityID: "facility", Revision: 1, State: "draft", Input: Input{BatchID: "production-sheet-1", Product: "Test fixture", MeterID: "0007", From: at, To: at.Add(time.Minute), TimeZone: "Asia/Kolkata", OutputQuantity: 100, OutputUnit: "kg", ProductionEvidence: "isolated production sheet", Allocation: Allocation{Mode: "shared", Numerator: 40, Denominator: 100, Basis: "production mass", Justification: "Isolated test fixture", ApprovedBy: "test approver", EvidenceRef: "test allocation sheet"}}}
	profile := consumption.MeterProfile{Version: "revision-1", GatewaySerial: "TEST", DeviceID: "7", Kind: consumption.KindElectricity, SourceMode: "measured", CommField: "COMM", OnlineValue: "1", MaxGap: 2 * time.Minute, MaxRate: 10000, Registers: []consumption.Register{{Field: "WhRec", Role: consumption.RoleImport, SourceUnit: "Wh", BaseUnit: "kWh", Multiplier: .001, EquipmentMultiplier: 1, UnitConversion: .001}}}
	readings := []Reading{{ID: "r1", At: at, Payload: json.RawMessage(`{"SNO":"TEST","DEVID":"7","COMM":"1","WhRec":1200000}`)}, {ID: "r2", At: at.Add(time.Minute), Payload: json.RawMessage(`{"SNO":"TEST","DEVID":"0007","COMM":"1","WhRec":1250000}`)}}
	factors, err := consumption.NewFactorRegistry(consumption.EmissionFactor{ID: "isolated-factor", Country: "IN", Quantity: "grid_electricity", Method: "location_based", KgPerKWh: .6, GasCoverage: "CO2", Source: "test fixture only", SourceRef: "not for real pilot", PeriodStart: at.Add(-time.Hour), PeriodEnd: at.Add(time.Hour), Status: consumption.FactorPublished})
	if err != nil {
		t.Fatal(err)
	}
	return batch, []consumption.ProfilePeriod{{SourceID: "source", BindingID: "binding", From: at, To: at.Add(time.Minute), Profile: profile}}, readings, factors
}
func TestSharedAllocationAndFrozenReproduction(t *testing.T) {
	b, p, r, f := fixture(t)
	m, d, err := Compute(b, "source", "TEST", "IN", p, r, f)
	if err != nil {
		t.Fatal(err)
	}
	if d.CandidateCount != 2 || d.AcceptedIntervals != 1 || m.Result.MeterKWh != 50 || m.Result.AllocatedKWh != 20 || m.Result.KgCO2 != 12 || math.Abs(m.Result.Intensity-.12) > 1e-10 {
		t.Fatalf("unexpected independent arithmetic: %+v %+v", m.Result, d)
	}
	raw, hash, err := EncodeManifest(*m)
	if err != nil {
		t.Fatal(err)
	}
	// Changing current mappings/inputs must not rewrite the frozen JSON snapshot.
	p[0].Profile.Registers[0].Multiplier = 99
	b.Input.OutputQuantity = 1
	again, err := Reproduce(raw, hash)
	if err != nil || again.AllocatedKWh != 20 || again.Intensity != .12 {
		t.Fatalf("frozen reproduction: %+v %v", again, err)
	}
	if _, err := Reproduce(append(raw, ' '), hash); err == nil {
		t.Fatal("changed content accepted")
	}
	var tampered Manifest
	if err := json.Unmarshal(raw, &tampered); err != nil {
		t.Fatal(err)
	}
	tampered.Result.KgCO2 = 99
	raw, hash, err = EncodeManifest(tampered)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Reproduce(raw, hash); err == nil {
		t.Fatal("stored result not reconciled against inputs")
	}
}
func TestRejectMissingInvalidProductionAndAllocation(t *testing.T) {
	base, _, _, _ := fixture(t)
	for _, change := range []func(*Input){
		func(i *Input) { i.OutputQuantity = 0 }, func(i *Input) { i.OutputQuantity = -1 }, func(i *Input) { i.OutputQuantity = math.NaN() }, func(i *Input) { i.OutputUnit = "" }, func(i *Input) { i.ProductionEvidence = "" },
		func(i *Input) { i.TimeZone = "" }, func(i *Input) { i.TimeZone = "invalid/zone" }, func(i *Input) { i.To = i.From }, func(i *Input) { i.To = time.Now().Add(time.Hour) },
		func(i *Input) { i.Allocation.Numerator = 0 }, func(i *Input) { i.Allocation.Denominator = 0 }, func(i *Input) { i.Allocation.Numerator = 101 }, func(i *Input) { i.Allocation.ApprovedBy = "" }, func(i *Input) { i.Allocation.EvidenceRef = "" }, func(i *Input) { i.Allocation.Mode = "direct" },
	} {
		input := base.Input
		change(&input)
		if err := input.Validate(time.Now()); err == nil {
			t.Fatalf("invalid input accepted: %+v", input)
		}
	}
	input := base.Input
	input.Allocation.Mode = "direct"
	input.Allocation.Numerator = 1
	input.Allocation.Denominator = 1
	if err := input.Validate(time.Now()); err != nil {
		t.Fatal(err)
	}
}
func TestMissingResetRetainedAndRevisionBoundary(t *testing.T) {
	b, p, r, f := fixture(t)
	if _, d, err := Compute(b, "source", "TEST", "IN", nil, r, f); err == nil || d.CandidateCount != 2 {
		t.Fatal("missing mapping lost diagnostics")
	}
	if _, _, err := Compute(b, "source", "TEST", "IN", p, r[:1], f); err == nil {
		t.Fatal("one reading produced result")
	}
	r[1].Payload = json.RawMessage(`{"SNO":"TEST","DEVID":"7","COMM":"1","WhRec":1}`)
	if _, d, err := Compute(b, "source", "TEST", "IN", p, r, f); err == nil || d.Exclusions[consumption.StatusResetSuspected] != 1 {
		t.Fatalf("reset accepted: %+v %v", d, err)
	}
	b, p, r, f = fixture(t)
	r[1].Retained = true
	if _, _, err := Compute(b, "source", "TEST", "IN", p, r, f); err == nil {
		t.Fatal("retained delivery earned fresh interval")
	}
	b, p, r, f = fixture(t)
	p[0].To = b.Input.From.Add(30 * time.Second)
	p[0].EndExclusive = true
	p = append(p, consumption.ProfilePeriod{From: b.Input.From.Add(30 * time.Second), To: b.Input.To, Profile: p[0].Profile})
	if _, _, err := Compute(b, "source", "TEST", "IN", p, r, f); err == nil {
		t.Fatal("delta crossed mapping boundary")
	}
}
func TestSimulationLabelAndMeasuredZero(t *testing.T) {
	b, p, r, f := fixture(t)
	p[0].Profile.Simulated = true
	m, _, err := Compute(b, "source", "TEST", "IN", p, r, f)
	if err != nil || !m.Result.Simulated {
		t.Fatal("lost simulation provenance", err)
	}
	b, p, r, f = fixture(t)
	r[1].Payload = r[0].Payload
	m, d, err := Compute(b, "source", "TEST", "IN", p, r, f)
	if err != nil || d.AcceptedIntervals != 1 || m.Result.AllocatedKWh != 0 {
		t.Fatalf("measured zero confused with missing: %+v %v", d, err)
	}
}

func TestBrowserTimeZonesAvailableWithoutSystemZoneinfo(t *testing.T) {
	b, _, _, _ := fixture(t)
	for _, zone := range []string{"Asia/Calcutta", "Asia/Kolkata", "UTC", "America/New_York"} {
		b.Input.TimeZone = zone
		if err := b.Input.Validate(time.Now()); err != nil {
			t.Fatalf("browser time zone %s rejected: %v", zone, err)
		}
	}
}
