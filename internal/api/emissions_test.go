package api

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"saurient-platform/internal/nexus"
	"saurient-platform/internal/telemetry"
	"saurient-platform/internal/telemetry/consumption"
)

func TestEmissionsRequireSignedTenant(t *testing.T) {
	mux := http.NewServeMux()
	(&EmissionsHandler{}).RegisterRoutes(mux)
	owner, _ := GenerateToken(&nexus.OrganisationUserModel{ID: "u", TenantID: "tenant-a", Role: "Organisation Owner"})
	viewer, _ := GenerateToken(&nexus.OrganisationUserModel{ID: "v", TenantID: "tenant-a", Role: "Viewer"})
	for _, tc := range []struct {
		method, path, token, tenant string
		want                        int
	}{
		{"GET", "/api/v1/telemetry/consumption?facility_id=f", "", "tenant-a", 401},
		{"GET", "/api/v1/telemetry/consumption?facility_id=f", owner, "tenant-b", 403},
		{"GET", "/api/v1/telemetry/consumption?facility_id=f", owner, "tenant-a", 503}, // no database configured
		{"POST", "/api/v1/telemetry/emissions/calculate", viewer, "tenant-a", 403},     // writes need a manager role
		{"GET", "/api/v1/telemetry/emissions/calculate", owner, "tenant-a", 405},
		{"POST", "/api/v1/telemetry/emissions", owner, "tenant-a", 405},
	} {
		r := httptest.NewRequest(tc.method, tc.path, nil)
		r.Header.Set("Authorization", "Bearer "+tc.token)
		r.Header.Set("X-Tenant-ID", tc.tenant)
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		if w.Code != tc.want {
			t.Fatalf("%s %s: got %d want %d", tc.method, tc.path, w.Code, tc.want)
		}
	}
}

func TestWaterConsumptionResponsePreservesMappingAssumptions(t *testing.T) {
	profile, ok := consumption.DefaultProfiles().Lookup("00100", "0021")
	if !ok {
		t.Fatal("expected the SIAS flow profile")
	}
	start := time.Date(2026, 12, 29, 0, 0, 0, 0, time.UTC)
	result := meterFrom("0021", profile, &consumption.Stored{
		CoveredFrom: start, CoveredTo: start.Add(2 * time.Minute),
		Intervals: []consumption.Interval{
			{Start: start, End: start.Add(time.Minute), Quantity: 2, Unit: "m3", Status: consumption.StatusOK},
			{Start: start.Add(time.Minute), End: start.Add(2 * time.Minute), Quantity: 100, Unit: "m3", Status: consumption.StatusImplausible, Reason: "rate exceeds limit"},
		},
	})
	encoded, err := json.Marshal(result)
	if err != nil {
		t.Fatal(err)
	}
	var decoded meterResult
	if err := json.Unmarshal(encoded, &decoded); err != nil {
		t.Fatal(err)
	}
	if len(decoded.Assumptions) != len(profile.Assumptions) || len(decoded.Assumptions) == 0 {
		t.Fatalf("water has no emissions warnings: mapping assumptions must be exposed independently: %s", encoded)
	}
	for i, assumption := range profile.Assumptions {
		if decoded.Assumptions[i] != assumption {
			t.Fatalf("mapping assumption changed: %s", encoded)
		}
	}
	if decoded.Emissions != nil || decoded.ValidQuantity != 2 || len(decoded.Excluded) != 1 || decoded.ProfileVersion != profile.Version {
		t.Fatalf("water consumption must retain its quality boundary without inventing emissions: %s", encoded)
	}
}

func TestEmissionsEndToEndInTimescale(t *testing.T) {
	dsn := os.Getenv("TELEMETRY_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set TELEMETRY_TEST_DATABASE_URL to an isolated TimescaleDB")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	store, err := telemetry.OpenStore(ctx, dsn, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{5}, 32)))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.DB.Close() })
	cs := consumption.NewStore(store.DB, consumption.DefaultProfiles(), consumption.DefaultFactors())
	if err := cs.SeedFactors(ctx); err != nil {
		t.Fatal(err)
	}
	tenant, other := "emis-"+uuid.NewString(), "emis-"+uuid.NewString()
	t.Cleanup(func() {
		for _, table := range []string{"telemetry_sources", "telemetry_messages", "consumption_intervals", "emission_calculations"} {
			_, _ = store.DB.Exec(`DELETE FROM `+table+` WHERE tenant_id=$1 OR tenant_id=$2`, tenant, other)
		}
	})
	src, err := store.SaveSource(ctx, telemetry.Source{TenantID: tenant, FacilityID: "fac-1", Device: telemetry.DeviceWG05,
		Host: "127.0.0.1", Port: 1883, Username: "u", Password: "p", Topic: tenant + "/UTILITY", GatewaySerial: "00101", QoS: 0})
	if err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC().Truncate(time.Second)
	add := func(tn string, at time.Time, payload string) {
		m := telemetry.Message{ID: uuid.NewString(), SourceID: src.ID, TenantID: tn, FacilityID: "fac-1", ReceivedAt: at, Topic: src.Topic, Payload: []byte(payload)}
		m.Decode("00101")
		if err := store.Append(ctx, m); err != nil {
			t.Fatal(err)
		}
	}
	for i := 0; i < 5; i++ { // 1 kWh per minute on the main meter
		at := now.Add(-time.Duration(5-i) * time.Minute)
		add(tenant, at, fmt.Sprintf(`{"SNO":"00101","DEVID":"0001","COMM":"1","INST":"LG6400N","WhRec":"%014d.0","VAhRec":"%014d.0","WhDel":"0"}`, 73000000+i*1000, 77000000+i*1200))
		add(tenant, at, `{"SNO":"00101","DEVID":"0020","COMM":"1","INST":"TS_880","o2A":"000000018.82"}`) // boiler: ignored
		add(tenant, at, `{"SNO":"00101","DEVID":"0077","COMM":"1","X":"1"}`)                              // unknown device
	}
	add(other, now.Add(-time.Minute), `{"SNO":"00101","DEVID":"0001","WhRec":"1.0","VAhRec":"1.0"}`)

	h := &EmissionsHandler{Telemetry: store, Consumption: cs,
		CountryOf: func(context.Context, string, string) (string, error) { return "India", nil }}
	mux := http.NewServeMux()
	h.RegisterRoutes(mux)
	token, _ := GenerateToken(&nexus.OrganisationUserModel{ID: "o", TenantID: tenant, Role: "Organisation Owner"})
	otherToken, _ := GenerateToken(&nexus.OrganisationUserModel{ID: "o", TenantID: other, Role: "Organisation Owner"})
	call := func(method, path, tok string, body any) *httptest.ResponseRecorder {
		data, _ := json.Marshal(body)
		r := httptest.NewRequest(method, path, bytes.NewReader(data))
		r.Header.Set("Authorization", "Bearer "+tok)
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		return w
	}

	w := call("GET", "/api/v1/telemetry/consumption?facility_id=fac-1", token, nil)
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	var preview struct {
		Country string        `json:"country"`
		Meters  []meterResult `json:"meters"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &preview); err != nil {
		t.Fatal(err)
	}
	if preview.Country != "IN" || len(preview.Meters) != 3 {
		t.Fatalf("%s", w.Body.String())
	}
	byID := map[string]meterResult{}
	for _, m := range preview.Meters {
		byID[m.MeterID] = m
	}
	main := byID["0001"]
	if main.Emissions == nil || main.ValidQuantity < 3.999 || main.ValidQuantity > 4.001 || main.Emissions.GasCoverage != "CO2" {
		t.Fatalf("main meter: %+v", main)
	}
	if want := main.ValidQuantity * 0.675; main.Emissions.KgCO2 < want-1e-9 || main.Emissions.KgCO2 > want+1e-9 {
		t.Fatalf("kg %v want %v", main.Emissions.KgCO2, want)
	}
	if !byID["0020"].Ignored || byID["0077"].Error == "" {
		t.Fatalf("ignored/unknown meters not reported: %+v %+v", byID["0020"], byID["0077"])
	}

	// Previews write nothing.
	var n int
	_ = store.DB.QueryRow(`SELECT count(*) FROM emission_calculations WHERE tenant_id=$1`, tenant).Scan(&n)
	if n != 0 {
		t.Fatal("a GET stored a calculation")
	}

	w = call("POST", "/api/v1/telemetry/emissions/calculate", token, map[string]any{"facility_id": "fac-1", "meter_id": "0001"})
	if w.Code != 200 || !bytes.Contains(w.Body.Bytes(), []byte(`"calculation_id"`)) {
		t.Fatal(w.Code, w.Body.String())
	}
	if w = call("POST", "/api/v1/telemetry/emissions/calculate", token, map[string]any{"facility_id": "fac-1", "meter_id": "0020"}); w.Code != 422 {
		t.Fatalf("boiler must be refused, got %d", w.Code)
	}
	w = call("GET", "/api/v1/telemetry/emissions?facility_id=fac-1", token, nil)
	if w.Code != 200 || !bytes.Contains(w.Body.Bytes(), []byte(`"kg_co2"`)) {
		t.Fatal(w.Code, w.Body.String())
	}

	// Another tenant sees nothing of this facility.
	if w = call("GET", "/api/v1/telemetry/consumption?facility_id=fac-1", otherToken, nil); w.Code != 404 {
		t.Fatalf("other tenant got %d", w.Code)
	}
	w = call("GET", "/api/v1/telemetry/emissions?facility_id=fac-1", otherToken, nil)
	if w.Code != 200 || bytes.Contains(w.Body.Bytes(), []byte(`"kg_co2"`)) {
		t.Fatalf("calculations leaked across tenants: %s", w.Body.String())
	}

	// A country with no factor is refused, not priced at zero.
	h.CountryOf = func(context.Context, string, string) (string, error) { return "Atlantis", nil }
	w = call("GET", "/api/v1/telemetry/consumption?facility_id=fac-1", token, nil)
	if !bytes.Contains(w.Body.Bytes(), []byte("no emission factor")) {
		t.Fatalf("%s", w.Body.String())
	}
}
