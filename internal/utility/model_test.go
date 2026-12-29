package utility

import (
	"context"
	"fmt"
	"saurient-platform/internal/telemetry/consumption"
	"testing"
	"time"
)

func exampleDefinition() Definition {
	return Definition{AssetID: "asset", Role: "submeter", SourceMode: "measured", Kind: "electricity", Field: "Energy", Unit: "Wh", Multiplier: 2, CommField: "Online", OnlineValue: "yes", MaxRate: 1000, MaxGapSeconds: 120}
}
func TestDefinitionValidation(t *testing.T) {
	valid := exampleDefinition()
	if err := valid.Validate(); err != nil {
		t.Fatal(err)
	}
	for _, change := range []func(*Definition){func(d *Definition) { d.Unit = "m3" }, func(d *Definition) { d.Multiplier = 0 }, func(d *Definition) { d.MaxGapSeconds = 0 }, func(d *Definition) { d.Field = "DEVID" }, func(d *Definition) { d.MaxRate = -1 }, func(d *Definition) { d.Tags = []Tag{{Metric: "", Scale: 1}} }} {
		d := valid
		change(&d)
		if d.Validate() == nil {
			t.Fatalf("accepted invalid definition: %+v", d)
		}
	}
	d := valid
	d.Kind = "monitoring"
	d.Field = ""
	d.MaxRate = 0
	if err := d.Validate(); err != nil {
		t.Fatal(err)
	}
}
func TestMappingRevisionBoundariesAndCommunication(t *testing.T) {
	at := time.Date(2026, 12, 29, 0, 0, 0, 0, time.UTC)
	first := exampleDefinition()
	second := first
	second.Field = "NewEnergy"
	second.Multiplier = 3
	s := Snapshot{Assets: []Asset{{Meta: Meta{ID: "asset"}, Name: "Pump", Location: "Room"}}, Bindings: []Binding{{Meta: Meta{ID: "binding"}, SourceID: "source", GatewaySerial: "NEW-GW", MeterID: "0007", Timeline: []Activation{{At: at, RevisionID: "r1"}, {At: at.Add(2 * time.Minute), RevisionID: "r2"}}}}, Revisions: []Revision{{Meta: Meta{ID: "r1"}, Definition: first}, {Meta: Meta{ID: "r2"}, Definition: second}}}
	req := consumption.Request{SourceID: "source", GatewaySerial: "NEW-GW", DeviceID: "7", From: at, To: at.Add(4 * time.Minute), Country: "IN"}
	periods, err := s.Resolve(req)
	if err != nil {
		t.Fatal(err)
	}
	samples := []consumption.Sample{}
	for i := 0; i < 5; i++ {
		samples = append(samples, consumption.Sample{At: at.Add(time.Duration(i) * time.Minute), Fields: map[string]string{"Online": "yes"}, Values: map[string]float64{"Energy": float64(10000 + i*1000), "NewEnergy": float64(500 + i*1000)}})
	}
	out, _, err := consumption.ComputeMapped(req, periods, samples, consumption.DefaultFactors())
	if err != nil {
		t.Fatal(err)
	}
	if out.Calculation.CountedKWh != 8 || out.Calculation.Complete || len(out.Intervals) != 3 {
		t.Fatalf("cross-boundary delta counted: %+v", out)
	}
	if out.Intervals[0].ProfileVersion != "r1" || out.Intervals[1].ProfileVersion != "r2" {
		t.Fatal("lost revision provenance")
	}
	req.SourceID = "replacement"
	if p, _ := s.Resolve(req); len(p) != 0 {
		t.Fatal("source replacement reused old binding")
	}
}

// Multiple meter lookups share a request snapshot; subsequent requests reload it.
type countingRepository struct {
	Repository
	calls int
	fail  error
}

func (r *countingRepository) Snapshot(context.Context, string, string) (Snapshot, error) {
	r.calls++
	return Snapshot{}, r.fail
}
func TestPreparedResolverLoadsOnceAndRejectsOtherOwners(t *testing.T) {
	repo := &countingRepository{}
	prepare := PreparedResolver(repo)
	resolve, err := prepare(context.Background(), "tenant", "facility")
	if err != nil {
		t.Fatal(err)
	}
	for _, meter := range []string{"1", "2", "3"} {
		if _, err := resolve(context.Background(), consumption.Request{TenantID: "tenant", FacilityID: "facility", DeviceID: meter}); err != nil {
			t.Fatal(err)
		}
	}
	if repo.calls != 1 {
		t.Fatalf("loaded %d snapshots for one request", repo.calls)
	}
	if _, err := resolve(context.Background(), consumption.Request{TenantID: "other", FacilityID: "facility"}); err == nil {
		t.Fatal("accepted another tenant")
	}
	if _, err := resolve(context.Background(), consumption.Request{TenantID: "tenant", FacilityID: "other"}); err == nil {
		t.Fatal("accepted another facility")
	}
	if _, err := prepare(context.Background(), "tenant", "facility"); err != nil {
		t.Fatal(err)
	}
	if repo.calls != 2 {
		t.Fatal("snapshot leaked across requests")
	}
	repo.fail = fmt.Errorf("storage unavailable")
	if _, err := prepare(context.Background(), "tenant", "facility"); err == nil {
		t.Fatal("storage failure used stale snapshot")
	}
}
