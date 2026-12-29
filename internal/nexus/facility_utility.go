package nexus

import (
	"context"
	"encoding/json"
	"errors"

	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	inventoryv1 "saurient-platform/build/apis/inventory.saurient.io/v1"
	nexusclient "saurient-platform/build/nexus-client"
	"saurient-platform/internal/utility"
)

// UtilityRepository stores typed tenant-owned Nexus records. It never falls
// back to browser/local process state when the configured graph is unavailable.
type UtilityRepository struct{ Client *nexusclient.Clientset }

func utilityEncode(model, spec any) error {
	raw, err := json.Marshal(model)
	if err != nil {
		return err
	}
	fields := map[string]json.RawMessage{}
	if err = json.Unmarshal(raw, &fields); err != nil {
		return err
	}
	if revision, ok := model.(utility.Revision); ok {
		fields["asset_id"], _ = json.Marshal(revision.Definition.AssetID)
	}
	fields["recordID"] = fields["id"]
	delete(fields, "id")
	for _, key := range []string{"definition", "timeline"} {
		if value, ok := fields[key]; ok {
			fields[key], _ = json.Marshal(string(value))
		}
	}
	raw, err = json.Marshal(fields)
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, spec)
}
func utilityDecode(spec, model any) error {
	raw, err := json.Marshal(spec)
	if err != nil {
		return err
	}
	fields := map[string]json.RawMessage{}
	if err = json.Unmarshal(raw, &fields); err != nil {
		return err
	}
	fields["id"] = fields["recordID"]
	delete(fields, "recordID")
	for _, key := range []string{"definition", "timeline"} {
		if value, ok := fields[key]; ok {
			var s string
			if err = json.Unmarshal(value, &s); err != nil {
				return err
			}
			if s != "" {
				fields[key] = json.RawMessage(s)
			} else {
				delete(fields, key)
			}
		}
	}
	raw, err = json.Marshal(fields)
	if err != nil {
		return err
	}
	return json.Unmarshal(raw, model)
}
func utilityError(err error) error {
	if apierrors.IsNotFound(err) {
		return utility.ErrNotFound
	}
	if apierrors.IsConflict(err) || apierrors.IsAlreadyExists(err) {
		return utility.ErrConflict
	}
	return err
}
func (r *UtilityRepository) Snapshot(ctx context.Context, tenantID, facilityID string) (utility.Snapshot, error) {
	return r.SnapshotFor(ctx, tenantID, facilityID, "all")
}

// SnapshotFor reads only the collections needed by a resource or calculation.
func (r *UtilityRepository) SnapshotFor(ctx context.Context, tenantID, facilityID, resource string) (utility.Snapshot, error) {
	result := utility.Snapshot{Setup: utility.Setup{Meta: utility.Meta{ID: facilityID, FacilityID: facilityID, TenantID: tenantID}, Utilities: []string{}}, Assets: []utility.Asset{}, Bindings: []utility.Binding{}, Revisions: []utility.Revision{}}
	if r.Client == nil {
		return result, errors.New("graph unavailable")
	}
	options := metav1.ListOptions{LabelSelector: "tenants.inventory.saurient.io=" + tenantID}
	if resource == "all" || resource == "utility-configuration" {
		objectsSetup, err := r.Client.ReadUtilitySetups(ctx, options, resource == "all")
		if err != nil {
			return result, err
		}
		for _, obj := range objectsSetup {
			if obj.Spec.TenantID != tenantID || obj.Spec.FacilityID != facilityID {
				continue
			}
			var value utility.Setup
			if err := utilityDecode(obj.Spec, &value); err != nil {
				return result, err
			}
			result.Setup = value
		}
	}
	if resource == "all" || resource == "assets" || resource == "calculation" {
		objectsAsset, err := r.Client.ReadFacilityAssets(ctx, options, resource == "all")
		if err != nil {
			return result, err
		}
		for _, obj := range objectsAsset {
			if obj.Spec.TenantID != tenantID || obj.Spec.FacilityID != facilityID {
				continue
			}
			var value utility.Asset
			if err := utilityDecode(obj.Spec, &value); err != nil {
				return result, err
			}
			result.Assets = append(result.Assets, value)
		}
	}
	if resource == "all" || resource == "meter-mappings" || resource == "calculation" {
		objectsBinding, err := r.Client.ReadMeterBindings(ctx, options, resource == "all")
		if err != nil {
			return result, err
		}
		for _, obj := range objectsBinding {
			if obj.Spec.TenantID != tenantID || obj.Spec.FacilityID != facilityID {
				continue
			}
			var value utility.Binding
			if err := utilityDecode(obj.Spec, &value); err != nil {
				return result, err
			}
			result.Bindings = append(result.Bindings, value)
		}
	}
	if resource == "all" || resource == "meter-mappings" || resource == "calculation" {
		objectsRevision, err := r.Client.ReadMappingRevisions(ctx, options, resource == "all")
		if err != nil {
			return result, err
		}
		for _, obj := range objectsRevision {
			if obj.Spec.TenantID != tenantID || obj.Spec.FacilityID != facilityID {
				continue
			}
			var value utility.Revision
			if err := utilityDecode(obj.Spec, &value); err != nil {
				return result, err
			}
			result.Revisions = append(result.Revisions, value)
		}
	}
	return result, nil
}

func (r *UtilityRepository) SaveSetup(ctx context.Context, value utility.Setup, expected int) error {
	if value.ID == "" || value.TenantID == "" || value.FacilityID == "" {
		return errors.New("record identity required")
	}
	if value.Revision != expected+1 {
		return utility.ErrConflict
	}
	var spec inventoryv1.UtilitySetupSpec
	if err := utilityEncode(value, &spec); err != nil {
		return err
	}
	obj := &inventoryv1.UtilitySetup{ObjectMeta: workspaceMetadata("utilitysetups.inventory.saurient.io", value.TenantID, value.ID), Spec: spec}
	return utilityError(r.Client.SaveUtilitySetupCAS(ctx, obj, expected))
}

func (r *UtilityRepository) SaveAsset(ctx context.Context, value utility.Asset, expected int) error {
	if value.ID == "" || value.TenantID == "" || value.FacilityID == "" {
		return errors.New("record identity required")
	}
	if value.Revision != expected+1 {
		return utility.ErrConflict
	}
	var spec inventoryv1.FacilityAssetSpec
	if err := utilityEncode(value, &spec); err != nil {
		return err
	}
	obj := &inventoryv1.FacilityAsset{ObjectMeta: workspaceMetadata("facilityassets.inventory.saurient.io", value.TenantID, value.ID), Spec: spec}
	return utilityError(r.Client.SaveFacilityAssetCAS(ctx, obj, expected))
}

func (r *UtilityRepository) SaveBinding(ctx context.Context, value utility.Binding, expected int) error {
	if value.ID == "" || value.TenantID == "" || value.FacilityID == "" {
		return errors.New("record identity required")
	}
	if value.Revision != expected+1 {
		return utility.ErrConflict
	}
	var spec inventoryv1.MeterBindingSpec
	if err := utilityEncode(value, &spec); err != nil {
		return err
	}
	obj := &inventoryv1.MeterBinding{ObjectMeta: workspaceMetadata("meterbindings.inventory.saurient.io", value.TenantID, value.ID), Spec: spec}
	return utilityError(r.Client.SaveMeterBindingCAS(ctx, obj, expected))
}

func (r *UtilityRepository) SaveRevision(ctx context.Context, value utility.Revision, expected int) error {
	if value.ID == "" || value.TenantID == "" || value.FacilityID == "" {
		return errors.New("record identity required")
	}
	if value.Revision != expected+1 {
		return utility.ErrConflict
	}
	var spec inventoryv1.MappingRevisionSpec
	if err := utilityEncode(value, &spec); err != nil {
		return err
	}
	obj := &inventoryv1.MappingRevision{ObjectMeta: workspaceMetadata("mappingrevisions.inventory.saurient.io", value.TenantID, value.ID), Spec: spec}
	return utilityError(r.Client.SaveMappingRevisionCAS(ctx, obj, expected))
}
