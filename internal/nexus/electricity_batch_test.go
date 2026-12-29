package nexus

import (
	"context"
	"errors"
	"path/filepath"
	"saurient-platform/internal/electricity"
	"saurient-platform/internal/utility"
	"testing"
)

func TestElectricityContributionPersistsAndScopesRevisions(t *testing.T) {
	path := filepath.Join(t.TempDir(), "graph.json")
	client, _, err := newLocalGraphClient(path)
	if err != nil {
		t.Fatal(err)
	}
	repo := ElectricityRepository{Client: client}
	ctx := context.Background()
	b := electricity.Batch{ID: "same-id", TenantID: "tenant-a", FacilityID: "facility", Revision: 1, State: "draft", Input: electricity.Input{BatchID: "production-1"}}
	if err := repo.Save(ctx, b, 0); err != nil {
		t.Fatal(err)
	}
	b.TenantID = "tenant-b"
	if err := repo.Save(ctx, b, 0); err != nil {
		t.Fatal(err)
	}
	client, _, err = newLocalGraphClient(path)
	if err != nil {
		t.Fatal(err)
	}
	repo.Client = client
	got, err := repo.List(ctx, "tenant-a", "facility", false)
	if err != nil || len(got) != 1 || got[0].TenantID != "tenant-a" {
		t.Fatalf("reload/scope: %+v %v", got, err)
	}
	if other, err := repo.List(ctx, "tenant-a", "other", false); err != nil || len(other) != 0 {
		t.Fatal("facility leak", err)
	}
	b = got[0]
	b.Revision = 2
	b.State = "frozen"
	b.EvidenceID = "evidence-1"
	if err := repo.Save(ctx, b, 1); err != nil {
		t.Fatal(err)
	}
	if err := repo.Save(ctx, b, 1); !errors.Is(err, utility.ErrConflict) {
		t.Fatalf("stale save accepted: %v", err)
	}
}
