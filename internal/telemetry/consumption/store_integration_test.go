package consumption_test

import (
	"context"
	"encoding/base64"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"saurient-platform/internal/telemetry"
	"saurient-platform/internal/telemetry/consumption"
)

// Opt-in: needs a disposable TimescaleDB, as for the other telemetry
// integration tests (TELEMETRY_TEST_DATABASE_URL).
func openStore(t *testing.T) (*telemetry.Store, *consumption.Store) {
	dsn := os.Getenv("TELEMETRY_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TELEMETRY_TEST_DATABASE_URL is not set")
	}
	key := base64.StdEncoding.EncodeToString([]byte(strings.Repeat("k", 32)))
	ts, err := telemetry.OpenStore(context.Background(), dsn, key)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ts.DB.Close() })
	cs := consumption.NewStore(ts.DB, consumption.DefaultProfiles(), consumption.DefaultFactors())
	if err := cs.SeedFactors(context.Background()); err != nil {
		t.Fatal(err)
	}
	return ts, cs
}

func addMessage(t *testing.T, ts *telemetry.Store, tenant, facility string, at time.Time, payload string) {
	t.Helper()
	m := telemetry.Message{ID: uuid.NewString(), SourceID: "src", TenantID: tenant, FacilityID: facility, ReceivedAt: at,
		Topic: "SIAS/MBIOT_ETH/00101/UTILITY", Payload: []byte(payload)}
	m.Decode("00101")
	if err := ts.Append(context.Background(), m); err != nil {
		t.Fatal(err)
	}
}

func elecPayload(wh, vah int) string {
	return fmt.Sprintf(`{"LOC":"HINDYS","SNO":"00101","DEVID":"0001","COMM":"1","INST":"LG6400N","WhRec":"%014d.0","VAhRec":"%014d.0","WhDel":"000000000.00"}`, wh, vah)
}

func TestCalculatePersistsIntervalsAndCalculation(t *testing.T) {
	ts, cs := openStore(t)
	ctx := context.Background()
	tenant, other := "tenant-"+uuid.NewString(), "tenant-"+uuid.NewString()
	facility := "fac-1"
	t0 := time.Date(2026, 12, 23, 9, 0, 0, 0, time.UTC)
	for i := 0; i < 5; i++ { // 1 kWh per minute
		addMessage(t, ts, tenant, facility, t0.Add(time.Duration(i)*time.Minute), elecPayload(73000000+i*1000, 77000000+i*1200))
	}
	// A reading from another tenant and a gateway diagnostic must not leak in.
	addMessage(t, ts, other, facility, t0.Add(30*time.Second), elecPayload(1, 1))
	addMessage(t, ts, tenant, facility, t0.Add(90*time.Second), "{\n \"DEVID\":0,\n\"CSQ\": 15\n}")

	req := consumption.Request{TenantID: tenant, FacilityID: facility, GatewaySerial: "00101", DeviceID: "0001",
		Country: "IN", From: t0, To: t0.Add(4 * time.Minute)}
	got, err := cs.Calculate(ctx, req)
	if err != nil {
		t.Fatal(err)
	}
	c := got.Calculation
	if c == nil || len(got.Intervals) != 4 || c.CountedKWh < 3.999 || c.CountedKWh > 4.001 || !c.Complete {
		t.Fatalf("%+v", got)
	}
	if want := c.CountedKWh * 0.675; c.KgCO2 < want-1e-9 || c.KgCO2 > want+1e-9 {
		t.Fatalf("kg %v want %v", c.KgCO2, want)
	}

	// Recomputing is idempotent for intervals and appends a calculation.
	if _, err := cs.Calculate(ctx, req); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := ts.DB.QueryRow(`SELECT count(*) FROM consumption_intervals WHERE tenant_id=$1`, tenant).Scan(&n); err != nil || n != 4 {
		t.Fatalf("intervals stored: %d %v", n, err)
	}
	list, err := cs.List(ctx, tenant, facility, 10)
	if err != nil || len(list) != 2 || list[0].GasCoverage != "CO2" {
		t.Fatalf("%v %+v", err, list)
	}
	if others, _ := cs.List(ctx, other, facility, 10); len(others) != 0 {
		t.Fatal("calculations leaked across tenants")
	}

	// A window the readings only partly cover is not reported as complete.
	req.From, req.To = t0, t0.Add(30*time.Minute)
	part, err := cs.Calculate(ctx, req)
	if err != nil || part.Calculation.Complete {
		t.Fatalf("partial coverage must be incomplete: %v %+v", err, part.Calculation)
	}

	// No readings is an error, never a zero result.
	req.From, req.To = t0.Add(48*time.Hour), t0.Add(49*time.Hour)
	if _, err := cs.Calculate(ctx, req); err == nil {
		t.Fatal("empty period produced a result")
	}
	// Unknown country has no factor.
	req.From, req.To, req.Country = t0, t0.Add(4*time.Minute), "ZZ"
	if _, err := cs.Calculate(ctx, req); err == nil {
		t.Fatal("unknown country produced a result")
	}
}

func TestSeedFactorsRejectsChangedContent(t *testing.T) {
	_, cs := openStore(t)
	ctx := context.Background()
	if err := cs.SeedFactors(ctx); err != nil { // second run: unchanged rows are fine
		t.Fatal(err)
	}
	changed, _ := consumption.NewFactorRegistry(consumption.EmissionFactor{
		ID: "IN-CEA-V22-FY2025-26", Country: "IN", Quantity: "grid_electricity", Method: "location_based", KgPerKWh: 0.999,
		GasCoverage: "CO2", Source: "x", SourceRef: "x", Status: consumption.FactorPublished,
		PeriodStart: time.Date(2025, 4, 1, 0, 0, 0, 0, time.UTC), PeriodEnd: time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC)})
	if err := consumption.NewStore(cs.DB, cs.Profiles, changed).SeedFactors(ctx); err == nil {
		t.Fatal("a silently changed factor was accepted")
	}
}
