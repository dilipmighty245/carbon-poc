package nexus

import (
	"context"
	"encoding/json"
	"fmt"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	inventory "saurient-platform/build/apis/inventory.saurient.io/v1"
	nexusclient "saurient-platform/build/nexus-client"
	"saurient-platform/internal/electricity"
	"saurient-platform/internal/utility"
)

type ElectricityRepository struct{ Client *nexusclient.Clientset }

func (r *ElectricityRepository) List(ctx context.Context, tenant, facility string, fresh bool) ([]electricity.Batch, error) {
	objects, err := r.Client.ReadElectricityContributions(ctx, metav1.ListOptions{LabelSelector: "tenants.inventory.saurient.io=" + tenant}, fresh)
	if err != nil {
		return nil, err
	}
	out := []electricity.Batch{}
	for _, obj := range objects {
		if obj.Spec.TenantID != tenant || obj.Spec.FacilityID != facility {
			continue
		}
		var b electricity.Batch
		if err := json.Unmarshal([]byte(obj.Spec.Definition), &b); err != nil {
			return nil, err
		}
		if b.ID != obj.Spec.RecordID || b.TenantID != tenant || b.FacilityID != facility || b.Revision != obj.Spec.Revision {
			return nil, fmt.Errorf("electricity batch metadata mismatch")
		}
		out = append(out, b)
	}
	return out, nil
}
func (r *ElectricityRepository) Save(ctx context.Context, b electricity.Batch, expected int) error {
	if b.ID == "" || b.TenantID == "" || b.FacilityID == "" || b.Revision != expected+1 {
		return utility.ErrConflict
	}
	raw, err := json.Marshal(b)
	if err != nil {
		return err
	}
	obj := &inventory.ElectricityContribution{ObjectMeta: workspaceMetadata("electricitycontributions.inventory.saurient.io", b.TenantID, b.ID), Spec: inventory.ElectricityContributionSpec{RecordID: b.ID, TenantID: b.TenantID, FacilityID: b.FacilityID, Revision: b.Revision, Definition: string(raw)}}
	return utilityError(r.Client.SaveElectricityContributionCAS(ctx, obj, expected))
}
