package api

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"github.com/google/uuid"
	"net/http/httptest"
	"os"
	inventory "saurient-platform/build/apis/inventory.saurient.io/v1"
	nexusclient "saurient-platform/build/nexus-client"
	"saurient-platform/internal/electricity"
	"saurient-platform/internal/nexus"
	"saurient-platform/internal/telemetry"
	"saurient-platform/internal/telemetry/consumption"
	"saurient-platform/internal/utility"
	"testing"
	"time"
)

func TestElectricityContributionFreezeAndReproduceInTimescale(t *testing.T) {
	dsn := os.Getenv("ELECTRICITY_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set ELECTRICITY_TEST_DATABASE_URL to an isolated database")
	}
	ctx := context.Background()
	store, err := telemetry.OpenStore(ctx, dsn, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{4}, 32)))
	if err != nil {
		t.Fatal(err)
	}
	defer store.DB.Close()
	client := nexusclient.NewFakeClient()
	_, _ = nexus.EnsureGraphRoots(ctx, client)
	tenant := "electricity-fixture-" + uuid.NewString()
	for _, id := range []string{"facility", "other"} {
		if _, err := nexus.SaveFacilityNode(ctx, client, tenant, inventory.FacilitySpec{FacilityID: id, Name: id, CountryCode: "IN"}); err != nil {
			t.Fatal(err)
		}
	}
	source, err := store.SaveSource(ctx, telemetry.Source{TenantID: tenant, FacilityID: "facility", Device: telemetry.DeviceWG05, Host: "127.0.0.1", Port: 1883, Topic: "isolated-fixture", GatewaySerial: "FIXTURE-GW"})
	if err != nil {
		t.Fatal(err)
	}
	at := time.Now().UTC().Add(-10 * time.Minute).Truncate(time.Second)
	repo := &nexus.UtilityRepository{Client: client}
	meta := func(id string) utility.Meta {
		return utility.Meta{ID: id, TenantID: tenant, FacilityID: "facility", Revision: 1}
	}
	asset := utility.Asset{Meta: meta("asset"), Name: "Isolated electricity fixture", Location: "Test", Utility: "electrical"}
	if err := repo.SaveAsset(ctx, asset, 0); err != nil {
		t.Fatal(err)
	}
	binding := utility.Binding{Meta: meta("binding"), SourceID: source.ID, GatewaySerial: source.GatewaySerial, MeterID: "0007", Timeline: []utility.Activation{{At: at.Add(-time.Minute), RevisionID: "mapping-v1"}}}
	definition := utility.Definition{AssetID: asset.ID, Role: "main", SourceMode: "measured", Kind: "electricity", Field: "WhRec", Unit: "Wh", Multiplier: 1, CommField: "COMM", OnlineValue: "1", MaxRate: 10000, MaxGapSeconds: 120}
	if err := repo.SaveRevision(ctx, utility.Revision{Meta: meta("mapping-v1"), BindingID: binding.ID, Definition: definition}, 0); err != nil {
		t.Fatal(err)
	}
	if err := repo.SaveBinding(ctx, binding, 0); err != nil {
		t.Fatal(err)
	}
	for i, value := range []int{1200000, 1250000} {
		m := telemetry.Message{ID: uuid.NewString(), TenantID: tenant, FacilityID: "facility", SourceID: source.ID, Topic: source.Topic, ReceivedAt: at.Add(time.Duration(i) * time.Minute), Payload: []byte(fmt.Sprintf(`{"SNO":"FIXTURE-GW","DEVID":"0007","COMM":"1","WhRec":%d}`, value))}
		m.Decode(source.GatewaySerial)
		if err := store.Append(ctx, m); err != nil {
			t.Fatal(err)
		}
	}
	cs := consumption.NewStore(store.DB, nil, consumption.DefaultFactors())
	cs.PrepareProfiles = utility.PreparedResolver(repo)
	h := &ElectricityHandler{Client: client, Repo: &nexus.ElectricityRepository{Client: client}, Emissions: &EmissionsHandler{Telemetry: store, Consumption: cs, CountryOf: func(context.Context, string, string) (string, error) { return "IN", nil }}}
	token := func(role, tn string) string {
		value, _ := GenerateToken(&nexus.OrganisationUserModel{ID: "test-owner", Role: role, TenantID: tn})
		return value
	}
	owner := token("Organisation Owner", tenant)
	call := func(method, path, tok string, body any) *httptest.ResponseRecorder {
		raw, _ := json.Marshal(body)
		r := httptest.NewRequest(method, "/api/v1/electricity/"+path, bytes.NewReader(raw))
		r.Header.Set("Authorization", "Bearer "+tok)
		w := httptest.NewRecorder()
		h.Handle(w, r)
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
	path := "batches?facility_id=facility"
	input := electricity.Input{BatchID: "test-production-sheet", Product: "Test fixture", MeterID: "7", From: at, To: at.Add(time.Minute), TimeZone: "Asia/Kolkata", OutputQuantity: 100, OutputUnit: "kg", ProductionEvidence: "test sheet", Allocation: electricity.Allocation{Mode: "shared", Numerator: 40, Denominator: 100, Basis: "mass", Justification: "test allocation only", ApprovedBy: "test engineer", EvidenceRef: "test evidence"}}
	body := map[string]any{"revision": 0, "input": input}
	check(call("POST", path, token("Operator", tenant), body), 403, nil)
	check(call("GET", path, token("Organisation Owner", "outside"), nil), 404, nil)
	check(call("GET", path, token("Facility Manager", tenant), nil), 403, nil)
	bad := input
	bad.OutputQuantity = 0
	check(call("POST", path, owner, map[string]any{"input": bad}), 400, nil)
	var batch electricity.Batch
	check(call("POST", path, owner, body), 200, &batch)
	resource := "batches/" + batch.ID
	var preview struct {
		Result      electricity.Result      `json:"result"`
		Diagnostics electricity.Diagnostics `json:"diagnostics"`
	}
	check(call("POST", resource+"/preview?facility_id=facility", owner, map[string]any{"revision": 1}), 200, &preview)
	if preview.Result.AllocatedKWh != 20 || preview.Diagnostics.CandidateCount != 2 || preview.Diagnostics.AcceptedIntervals != 1 {
		t.Fatalf("wrong contribution: %+v", preview)
	}
	check(call("GET", resource+"?facility_id=other", owner, nil), 404, nil)
	check(call("POST", resource+"/freeze?facility_id=facility", owner, map[string]any{"revision": 1}), 400, nil)
	check(call("POST", resource+"/freeze?facility_id=facility", owner, map[string]any{"revision": 1, "acknowledge_limitations": true}), 200, &batch)
	if batch.State != "frozen" || batch.Revision != 2 || batch.EvidenceID == "" {
		t.Fatalf("freeze metadata: %+v", batch)
	}
	// Editing the live mapping must not affect the saved evidence.
	definition.Multiplier = 9
	if err := repo.SaveRevision(ctx, utility.Revision{Meta: meta("mapping-v2"), BindingID: binding.ID, Definition: definition}, 0); err != nil {
		t.Fatal(err)
	}
	binding.Revision = 2
	binding.Timeline = append(binding.Timeline, utility.Activation{At: at.Add(-30 * time.Second), RevisionID: "mapping-v2"})
	if err := repo.SaveBinding(ctx, binding, 1); err != nil {
		t.Fatal(err)
	}
	// Reopen database connections before retrieving evidence: no process-local
	// result cache is needed for frozen reproduction.
	reopened, err := telemetry.OpenStore(ctx, dsn, base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{4}, 32)))
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.DB.Close()
	h.Emissions.Telemetry = reopened
	var evidence struct {
		Reproduced bool               `json:"reproduced"`
		Result     electricity.Result `json:"reproduced_result"`
	}
	epath := "evidence/" + batch.EvidenceID + "?facility_id=facility"
	check(call("GET", epath, owner, nil), 200, &evidence)
	if !evidence.Reproduced || evidence.Result.AllocatedKWh != 20 {
		t.Fatalf("frozen result changed: %+v", evidence)
	}
	check(call("GET", "evidence/"+batch.EvidenceID+"?facility_id=other", owner, nil), 404, nil)
	check(call("PUT", resource+"?facility_id=facility", owner, map[string]any{"revision": 2, "input": input}), 409, nil)
	check(call("POST", resource+"/freeze?facility_id=facility", owner, map[string]any{"revision": 2, "acknowledge_limitations": true}), 409, nil)
	if _, err := store.DB.Exec(`UPDATE electricity_evidence SET content_hash='changed' WHERE id=$1`, batch.EvidenceID); err == nil {
		t.Fatal("immutable evidence updated")
	}
	if _, err := store.DB.Exec(`DELETE FROM electricity_evidence WHERE id=$1`, batch.EvidenceID); err == nil {
		t.Fatal("immutable evidence deleted")
	}
	// A correction is a new draft retaining its predecessor; it cannot edit it.
	var successor electricity.Batch
	check(call("POST", path, owner, map[string]any{"input": input, "previous_id": batch.ID}), 200, &successor)
	if successor.PreviousID != batch.ID || successor.ID == batch.ID || successor.State != "draft" {
		t.Fatal("successor lost history")
	}
	input.MeterID = "99"
	var missing electricity.Batch
	check(call("POST", path, owner, map[string]any{"input": input}), 200, &missing)
	w := call("POST", "batches/"+missing.ID+"/preview?facility_id=facility", owner, map[string]any{"revision": 1})
	check(w, 422, nil)
	var diagnostic map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &diagnostic)
	if diagnostic["diagnostics"] == nil {
		t.Fatal("missing mapping has no diagnostics")
	}
}
