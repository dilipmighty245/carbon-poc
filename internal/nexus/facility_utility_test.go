package nexus

import (
	"context"
	"errors"
	"fmt"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime"
	k8stesting "k8s.io/client-go/testing"
	"path/filepath"
	basefake "saurient-platform/build/client/clientset/versioned/fake"
	nexusclient "saurient-platform/build/nexus-client"
	"saurient-platform/internal/utility"
	"testing"
	"time"
)

func TestUtilityRecordsSurviveReopenAndRemainTenantScoped(t *testing.T) {
	path := filepath.Join(t.TempDir(), "graph.json")
	client, _, err := newLocalGraphClient(path)
	if err != nil {
		t.Fatal(err)
	}
	repo := UtilityRepository{Client: client}
	ctx := context.Background()
	meta := utility.Meta{ID: "same", TenantID: "tenant-a", FacilityID: "facility", Revision: 1}
	if err = repo.SaveSetup(ctx, utility.Setup{Meta: meta, Industry: "Manufacturing", Utilities: []string{"electrical"}}, 0); err != nil {
		t.Fatal(err)
	}
	if err = repo.SaveAsset(ctx, utility.Asset{Meta: meta, Name: "Pump", Utility: "electrical", Location: "Room"}, 0); err != nil {
		t.Fatal(err)
	}
	if err = repo.SaveBinding(ctx, utility.Binding{Meta: meta, SourceID: "source", GatewaySerial: "arbitrary", MeterID: "1", Timeline: []utility.Activation{}}, 0); err != nil {
		t.Fatal(err)
	}
	if err = repo.SaveRevision(ctx, utility.Revision{Meta: meta, BindingID: "same", Definition: utility.Definition{AssetID: "same", Kind: "monitoring"}}, 0); err != nil {
		t.Fatal(err)
	}
	client, _, err = newLocalGraphClient(path)
	if err != nil {
		t.Fatal(err)
	}
	repo = UtilityRepository{Client: client}
	s, err := repo.Snapshot(ctx, "tenant-a", "facility")
	if err != nil {
		t.Fatal(err)
	}
	if s.Setup.Industry != "Manufacturing" || len(s.Assets) != 1 || len(s.Bindings) != 1 || len(s.Revisions) != 1 {
		t.Fatalf("records not restored: %+v", s)
	}
	if other, err := repo.Snapshot(ctx, "tenant-b", "facility"); err != nil || len(other.Assets) != 0 || other.Setup.Industry != "" {
		t.Fatalf("tenant leak: %+v %v", other, err)
	}
	if other, err := repo.Snapshot(ctx, "tenant-a", "other"); err != nil || len(other.Assets) != 0 {
		t.Fatalf("facility leak: %+v %v", other, err)
	}
	a := s.Assets[0]
	a.Revision = 2
	a.Name = "Changed"
	if err = repo.SaveAsset(ctx, a, 1); err != nil {
		t.Fatal(err)
	}
	if err = repo.SaveAsset(ctx, a, 1); !errors.Is(err, utility.ErrConflict) {
		t.Fatalf("stale update accepted: %v", err)
	}
	rev := s.Revisions[0]
	rev.Revision = 2
	if err = repo.SaveRevision(ctx, rev, 1); err == nil {
		t.Fatal("immutable revision was overwritten")
	}
}

func TestUtilityResourceReadsOnlyRequiredCollections(t *testing.T) {
	client := nexusclient.NewFakeClient()
	repo := UtilityRepository{Client: client}
	tracker, ok := client.BaseClient().(interface{ Actions() []k8stesting.Action })
	if !ok {
		t.Fatal("fake action tracker unavailable")
	}
	for _, tc := range []struct {
		resource string
		want     []string
	}{
		{"utility-configuration", []string{"utilitysetups"}},
		{"assets", []string{"facilityassets"}},
		{"calculation", []string{"facilityassets", "meterbindings", "mappingrevisions"}},
	} {
		before := len(tracker.Actions())
		if _, err := repo.SnapshotFor(context.Background(), "tenant", "facility", tc.resource); err != nil {
			t.Fatal(err)
		}
		actions := tracker.Actions()[before:]
		if len(actions) != len(tc.want) {
			t.Fatalf("%s made %d requests, want %d", tc.resource, len(actions), len(tc.want))
		}
		for i, action := range actions {
			if action.GetVerb() != "list" || action.GetResource().Resource != tc.want[i] {
				t.Fatalf("unexpected read: %v", action)
			}
		}
	}
}

func TestUtilityNexusCacheReceivesEventsAndKeepsWritesVisible(t *testing.T) {
	client := nexusclient.NewFakeClient()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := client.SubscribeFacilityConfiguration(ctx); err != nil {
		t.Fatal(err)
	}
	defer client.UnsubscribeAll()
	repo := UtilityRepository{Client: client}
	asset := utility.Asset{Meta: utility.Meta{ID: "asset", TenantID: "tenant-a", FacilityID: "facility", Revision: 1}, Name: "Original"}
	if err := repo.SaveAsset(ctx, asset, 0); err != nil {
		t.Fatal(err)
	}
	// This must pass immediately, even if the subscription has not seen the write.
	got, err := repo.SnapshotFor(ctx, "tenant-a", "facility", "assets")
	if err != nil || len(got.Assets) != 1 || got.Assets[0].Name != "Original" {
		t.Fatalf("read after write: %+v %v", got, err)
	}
	other := asset
	other.TenantID = "tenant-b"
	other.Name = "Other tenant"
	if err := repo.SaveAsset(ctx, other, 0); err != nil {
		t.Fatal(err)
	}
	got, err = repo.SnapshotFor(ctx, "tenant-a", "facility", "assets")
	if err != nil || len(got.Assets) != 1 || got.Assets[0].TenantID != "tenant-a" {
		t.Fatalf("cache tenant leak: %+v %v", got, err)
	}
	tracker := client.BaseClient().(interface{ Actions() []k8stesting.Action })
	before := len(tracker.Actions())
	for i := 0; i < 3; i++ {
		if _, err := repo.SnapshotFor(ctx, "tenant-a", "facility", "assets"); err != nil {
			t.Fatal(err)
		}
	}
	for _, action := range tracker.Actions()[before:] {
		if action.GetVerb() == "get" || action.GetVerb() == "list" {
			t.Fatalf("cache read accessed transport: %v", action)
		}
	}
	// Simulate another API instance changing a record directly in storage.
	writer := client.BaseClient().InventorySaurientV1().FacilityAssets()
	object, err := writer.Get(ctx, workspaceMetadata("facilityassets.inventory.saurient.io", "tenant-a", "asset").Name, metav1.GetOptions{})
	if err != nil {
		t.Fatal(err)
	}
	object.Spec.Name = "External update"
	object.Spec.Revision = 2
	object.ResourceVersion = "999"
	if _, err := writer.Update(ctx, object, metav1.UpdateOptions{}); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(3 * time.Second)
	for {
		got, err = repo.SnapshotFor(ctx, "tenant-a", "facility", "assets")
		if err == nil && len(got.Assets) == 1 && got.Assets[0].Name == "External update" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("watch update not reflected: %+v %v", got, err)
		}
		time.Sleep(10 * time.Millisecond)
	}
	// Force reads used under the cross-replica write lock must see storage errors.
	base := client.BaseClient().(*basefake.Clientset)
	base.PrependReactor("list", "*", func(k8stesting.Action) (bool, runtime.Object, error) { return true, nil, fmt.Errorf("offline") })
	if _, err := repo.Snapshot(ctx, "tenant-a", "facility"); err == nil {
		t.Fatal("mutation snapshot hid storage failure")
	}
	if _, err := repo.SnapshotFor(ctx, "tenant-a", "facility", "assets"); err != nil {
		t.Fatalf("subscribed read missed cache: %v", err)
	}
}
