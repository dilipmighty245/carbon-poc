package api

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http/httptest"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	inventory "saurient-platform/build/apis/inventory.saurient.io/v1"
	nexusclient "saurient-platform/build/nexus-client"
	"saurient-platform/internal/nexus"
	"saurient-platform/internal/telemetry"
	"saurient-platform/internal/telemetry/consumption"
	"saurient-platform/internal/utility"
)

// Isolated fixtures exercise the real PostgreSQL coordinator with two handlers.
// Kubernetes persistence is additionally covered by the connected acceptance run.
func TestFacilityConfigurationLifecycleInTimescale(t *testing.T) {
	dsn := os.Getenv("TELEMETRY_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set TELEMETRY_TEST_DATABASE_URL to an isolated TimescaleDB")
	}
	ctx := context.Background()
	db, err := telemetry.OpenStore(ctx, dsn, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{8}, 32)))
	if err != nil {
		t.Fatal(err)
	}
	defer db.DB.Close()
	tenant := "config-test-" + uuid.NewString()
	defer db.DB.Exec("DELETE FROM telemetry_sources WHERE tenant_id=$1", tenant)
	client := nexusclient.NewFakeClient()
	_, _ = nexus.EnsureGraphRoots(ctx, client)
	for _, id := range []string{"facility", "other"} {
		if _, err := nexus.SaveFacilityNode(ctx, client, tenant, inventory.FacilitySpec{FacilityID: id, Name: id}); err != nil {
			t.Fatal(err)
		}
	}
	_, err = db.SaveSource(ctx, telemetry.Source{TenantID: tenant, FacilityID: "facility", Device: telemetry.DeviceWG05, Host: "127.0.0.1", Port: 1883, Topic: "isolated-test", GatewaySerial: "UNLISTED-GATEWAY"})
	if err != nil {
		t.Fatal(err)
	}
	repo := &nexus.UtilityRepository{Client: client}
	org := NewOrganisationHandlerWithClient(client, nexus.GetNexusEngine())
	handlers := []*FacilityUtilityHandler{{Repo: repo, Telemetry: db, Organisation: org}, {Repo: repo, Telemetry: db, Organisation: org}}
	token := func(role, tn string) string {
		tok, _ := GenerateToken(&nexus.OrganisationUserModel{ID: "test", TenantID: tn, Role: role})
		return tok
	}
	owner := token("Organisation Owner", tenant)
	call := func(h int, method, path, auth string, body any) *httptest.ResponseRecorder {
		raw, _ := json.Marshal(body)
		r := httptest.NewRequest(method, "/api/v1/organisation/facilities/"+path, bytes.NewReader(raw))
		r.Header.Set("Authorization", "Bearer "+auth)
		w := httptest.NewRecorder()
		handlers[h].Handle(w, r)
		return w
	}
	check := func(w *httptest.ResponseRecorder, want int, dst any) {
		t.Helper()
		if w.Code != want {
			t.Fatalf("got %d want %d: %s", w.Code, want, w.Body.String())
		}
		if dst != nil {
			if err := json.Unmarshal(w.Body.Bytes(), dst); err != nil {
				t.Fatal(err)
			}
		}
	}
	setup := map[string]any{"revision": 0, "industry": "Manufacturing", "utilities": []string{"electrical", "water"}}
	check(call(0, "PUT", "facility/utility-configuration", owner, setup), 200, nil)
	check(call(0, "PUT", "facility/utility-configuration", owner, setup), 409, nil)
	check(call(0, "GET", "facility/utility-configuration", token("Organisation Owner", "outside"), nil), 404, nil)
	check(call(0, "PUT", "facility/utility-configuration", token("Operator", tenant), setup), 403, nil)
	check(call(0, "GET", "facility/utility-configuration", token("Facility Manager", tenant), nil), 403, nil)
	check(call(0, "GET", "facility/assets/absent/ignored", owner, nil), 404, nil)
	check(call(0, "POST", "facility/assets", owner, map[string]any{"name": "bad", "unexpected": 1}), 400, nil)
	var asset utility.Asset
	check(call(0, "POST", "facility/assets", owner, map[string]any{"name": "Motor", "utility": "electrical", "location": "Line A"}), 200, &asset)
	def := utility.Definition{AssetID: asset.ID, Kind: "electricity", Role: "submeter", SourceMode: "measured", Field: "Counter", Unit: "Wh", Multiplier: 1, CommField: "COMM", OnlineValue: "1", MaxRate: 100, MaxGapSeconds: 120}
	body := map[string]any{"meter_id": "0007", "definition": def}
	var created struct {
		Binding  utility.Binding  `json:"binding"`
		Revision utility.Revision `json:"revision"`
	}
	check(call(0, "POST", "facility/meter-mappings", owner, body), 201, &created)
	body["meter_id"] = "7"
	check(call(1, "POST", "facility/meter-mappings", owner, body), 409, nil)
	check(call(0, "POST", "other/meter-mappings", owner, body), 400, nil)
	check(call(0, "GET", "other/assets/"+asset.ID, owner, nil), 404, nil)
	check(call(0, "PATCH", "facility/meter-mappings/"+created.Binding.ID, owner, map[string]any{"revision": 1, "revision_id": created.Revision.ID, "effective_from": time.Now().Add(-time.Hour).UTC().Format(time.RFC3339)}), 200, nil)
	// The persisted resolver, not the legacy profile set, drives stored arithmetic.
	at := time.Now().UTC().Add(-5 * time.Minute).Truncate(time.Second)
	defer db.DB.Exec("DELETE FROM telemetry_messages WHERE tenant_id=$1", tenant)
	defer db.DB.Exec("DELETE FROM consumption_intervals WHERE tenant_id=$1", tenant)
	defer db.DB.Exec("DELETE FROM emission_calculations WHERE tenant_id=$1", tenant)
	for i, payload := range []string{`{"SNO":"UNLISTED-GATEWAY","DEVID":"7","COMM":"1","Counter":10000}`, `{"SNO":"UNLISTED-GATEWAY","DEVID":"0007","COMM":"1","Counter":11000}`} {
		message := telemetry.Message{ID: uuid.NewString(), TenantID: tenant, FacilityID: "facility", SourceID: created.Binding.SourceID, ReceivedAt: at.Add(time.Duration(i) * time.Minute), Topic: "isolated-test", Payload: []byte(payload)}
		message.Decode("UNLISTED-GATEWAY")
		if err := db.Append(ctx, message); err != nil {
			t.Fatal(err)
		}
	}
	cs := consumption.NewStore(db.DB, nil, consumption.DefaultFactors())
	cs.ResolveProfiles = utility.Resolver(repo)
	if err := cs.SeedFactors(ctx); err != nil {
		t.Fatal(err)
	}
	computed, err := cs.Calculate(ctx, consumption.Request{TenantID: tenant, FacilityID: "facility", SourceID: created.Binding.SourceID, GatewaySerial: "UNLISTED-GATEWAY", DeviceID: "7", From: at, To: at.Add(time.Minute), Country: "IN"})
	if err != nil {
		t.Fatal(err)
	}
	if computed.Calculation.CountedKWh != 1 || computed.Profiles[0].BindingID != created.Binding.ID || computed.Profiles[0].Profile.Registers[0].UnitConversion != .001 {
		t.Fatalf("persisted mapping not used: %+v", computed)
	}
	saved, err := cs.List(ctx, tenant, "facility", 10)
	if err != nil || len(saved) != 1 || len(saved[0].MappingSnapshots) == 0 {
		t.Fatalf("saved provenance missing: %+v %v", saved, err)
	}
	var savedProfiles []consumption.ProfilePeriod
	if err := json.Unmarshal(saved[0].MappingSnapshots, &savedProfiles); err != nil {
		t.Fatal(err)
	}
	if len(savedProfiles) != 1 || savedProfiles[0].SourceID != created.Binding.SourceID {
		t.Fatal("source identity missing from snapshot")
	}
	asset.Archived = true
	edit := map[string]any{"revision": 1, "name": asset.Name, "utility": asset.Utility, "location": asset.Location, "archived": true}
	check(call(0, "PATCH", "facility/assets/"+asset.ID, owner, edit), 409, nil)
	setup["revision"] = 1
	setup["utilities"] = []string{"water"}
	check(call(0, "PUT", "facility/utility-configuration", owner, setup), 409, nil)
	setup["utilities"] = []string{"electrical", "water"}
	// Both requests start with the same version: exactly one can commit.
	var wg sync.WaitGroup
	results := make(chan int, 2)
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			results <- call(i, "PUT", "facility/utility-configuration", owner, setup).Code
		}(i)
	}
	wg.Wait()
	close(results)
	codes := map[int]int{}
	for c := range results {
		codes[c]++
	}
	if codes[200] != 1 || codes[409] != 1 {
		t.Fatalf("concurrent updates: %v", codes)
	}
	check(call(0, "PATCH", "facility/meter-mappings/"+created.Binding.ID, owner, map[string]any{"revision": 2, "revision_id": "", "reason": "Equipment retired"}), 200, nil)
	check(call(0, "PATCH", "facility/assets/"+asset.ID, owner, edit), 200, nil)
	snapshot, err := repo.Snapshot(ctx, tenant, "facility")
	if err != nil {
		t.Fatal(err)
	}
	if len(snapshot.Revisions) != 1 || snapshot.Revisions[0].Definition.Field != "Counter" {
		t.Fatal("immutable history lost")
	}
	if periods, err := snapshot.Resolve(consumption.Request{SourceID: created.Binding.SourceID, GatewaySerial: "UNLISTED-GATEWAY", DeviceID: "7", From: time.Now(), To: time.Now().Add(time.Minute)}); err != nil || len(periods) != 0 {
		t.Fatalf("disabled mapping still resolved: %v %v", periods, err)
	}
}

func TestInterpretedTagsDoNotInventUnavailableValues(t *testing.T) {
	d := utility.Definition{CommField: "Online", OnlineValue: "yes", Tags: []utility.Tag{{Metric: "temperature", Field: "T", Unit: "C", Scale: .1, Offset: -2}}}
	for _, tc := range []struct {
		fields map[string]any
		want   string
	}{{map[string]any{"Online": "no", "T": "100"}, "offline or communication field missing"}, {map[string]any{"Online": "yes"}, "missing or nonnumeric"}, {map[string]any{"Online": "yes", "T": "invalid"}, "missing or nonnumeric"}} {
		got := interpretTags(d, tc.fields)
		if got[0]["status"] != tc.want || got[0]["value"] != nil {
			t.Fatalf("unavailable became a value: %v", got)
		}
	}
	got := interpretTags(d, map[string]any{"Online": "yes", "T": "100"})
	if got[0]["value"] != float64(8) {
		t.Fatalf("scaled tag: %v", got)
	}
}
