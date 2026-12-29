// Hand-written Nexus client extension, installed by scripts/build_datamodel.sh.
package nexus_client

import (
	"context"
	"fmt"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	"k8s.io/apimachinery/pkg/api/meta"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/apimachinery/pkg/runtime/schema"
	"k8s.io/client-go/tools/cache"
	inventory "saurient-platform/build/apis/inventory.saurient.io/v1"
	"saurient-platform/build/helper"
	"strconv"
)

// SubscribeFacilityConfiguration uses the Nexus subscription stores. Serving
// starts only after their initial snapshots have synchronized.
func (c *Clientset) SubscribeFacilityConfiguration(ctx context.Context) error {
	// Facility authorization and parent traversal use the same Nexus caches.
	(&rootRootSaurientV1Chainer{client: c}).Subscribe()
	(&configConfigSaurientV1Chainer{client: c}).Subscribe()
	(&runtimeRuntimeSaurientV1Chainer{client: c}).Subscribe()
	(&inventoryInventorySaurientV1Chainer{client: c}).Subscribe()
	(&tenantInventorySaurientV1Chainer{client: c}).Subscribe()
	(&facilityInventorySaurientV1Chainer{client: c}).Subscribe()
	(&utilitysetupInventorySaurientV1Chainer{client: c}).Subscribe()
	(&facilityassetInventorySaurientV1Chainer{client: c}).Subscribe()
	(&meterbindingInventorySaurientV1Chainer{client: c}).Subscribe()
	(&mappingrevisionInventorySaurientV1Chainer{client: c}).Subscribe()
	(&electricitycontributionInventorySaurientV1Chainer{client: c}).Subscribe()
	for _, key := range []string{"utilitysetups.inventory.saurient.io", "facilityassets.inventory.saurient.io", "meterbindings.inventory.saurient.io", "mappingrevisions.inventory.saurient.io", "electricitycontributions.inventory.saurient.io"} {
		value, _ := c.subscriptions.Load(key)
		sub := value.(*subscription)
		acknowledge := func(raw interface{}) {
			if tombstone, ok := raw.(cache.DeletedFinalStateUnknown); ok {
				raw = tombstone.Obj
			}
			observed, err := meta.Accessor(raw)
			if err != nil {
				return
			}
			pending, ok := sub.WriteCacheObjects.Load(observed.GetName())
			if !ok {
				return
			}
			written, err := meta.Accessor(pending)
			if err != nil {
				return
			}
			a, errA := strconv.ParseUint(observed.GetResourceVersion(), 10, 64)
			b, errB := strconv.ParseUint(written.GetResourceVersion(), 10, 64)
			if errA == nil && errB == nil && a >= b {
				sub.WriteCacheObjects.CompareAndDelete(observed.GetName(), pending)
			}
		}
		if _, err := sub.informer.AddEventHandler(cache.ResourceEventHandlerFuncs{AddFunc: acknowledge, UpdateFunc: func(_, obj interface{}) { acknowledge(obj) }, DeleteFunc: acknowledge}); err != nil {
			return err
		}
	}
	return c.WaitForCacheSync(ctx)
}

// configurationObjects merges the existing Nexus read/write caches so a save
// is visible immediately, before its watch event arrives. Deep copies prevent
// callers from mutating shared informer objects.
func (c *Clientset) configurationObjects(key string) ([]runtime.Object, bool, error) {
	value, subscribed := c.subscriptions.Load(key)
	if !subscribed {
		return nil, false, nil
	}
	sub := value.(*subscription)
	select {
	case <-sub.stop:
		return nil, true, fmt.Errorf("Nexus configuration subscription stopped")
	default:
	}
	if !sub.informer.HasSynced() {
		return nil, true, fmt.Errorf("Nexus configuration subscription not synchronized")
	}
	objects := map[string]runtime.Object{}
	for _, raw := range sub.informer.GetStore().List() {
		obj := raw.(runtime.Object)
		metadata, err := meta.Accessor(obj)
		if err != nil {
			return nil, true, err
		}
		objects[metadata.GetName()] = obj
	}
	sub.WriteCacheObjects.Range(func(key, value interface{}) bool {
		obj := value.(runtime.Object)
		newer, _ := meta.Accessor(obj)
		old, exists := objects[key.(string)]
		if exists {
			older, _ := meta.Accessor(old)
			a, _ := strconv.ParseUint(older.GetResourceVersion(), 10, 64)
			b, _ := strconv.ParseUint(newer.GetResourceVersion(), 10, 64)
			if a >= b && a != 0 {
				return true
			}
		}
		objects[key.(string)] = obj
		return true
	})
	result := make([]runtime.Object, 0, len(objects))
	for _, obj := range objects {
		result = append(result, obj.DeepCopyObject())
	}
	return result, true, nil
}
func (c *Clientset) configurationWritten(key string, obj runtime.Object) {
	metadata, _ := meta.Accessor(obj)
	if sub, ok := c.subscriptions.Load(key); ok {
		sub.(*subscription).WriteCacheObjects.Store(metadata.GetName(), obj.DeepCopyObject())
	}
	labels := metadata.GetLabels()
	parentType := "tenants.inventory.saurient.io"
	c.AddGraphChild(parentType, helper.GetHashedName(parentType, labels, labels[parentType]), key, metadata.GetName())
}

// ReadUtilitySetups serves the Nexus cache after subscription sync. The transport
// path supports clients deliberately constructed without subscriptions in tests.
func (c *Clientset) ReadUtilitySetups(ctx context.Context, options metav1.ListOptions, fresh ...bool) ([]inventory.UtilitySetup, error) {
	objects, cached, err := c.configurationObjects("utilitysetups.inventory.saurient.io")
	if err != nil {
		return nil, err
	}
	if !cached || (len(fresh) > 0 && fresh[0]) {
		list, err := c.baseClient.InventorySaurientV1().UtilitySetups().List(ctx, options)
		if err != nil {
			return nil, err
		}
		return list.Items, nil
	}
	result := make([]inventory.UtilitySetup, 0, len(objects))
	for _, obj := range objects {
		result = append(result, *obj.(*inventory.UtilitySetup))
	}
	return result, nil
}

// SaveUtilitySetupCAS preserves create uniqueness and resource-version conflicts;
// the generic generated Update method patches without a version precondition.
func (c *Clientset) SaveUtilitySetupCAS(ctx context.Context, obj *inventory.UtilitySetup, expected int) error {
	writer := c.baseClient.InventorySaurientV1().UtilitySetups()
	var saved *inventory.UtilitySetup
	var err error
	if expected == 0 {
		saved, err = writer.Create(ctx, obj, metav1.CreateOptions{})
	} else {
		old, readErr := writer.Get(ctx, obj.Name, metav1.GetOptions{})
		if readErr != nil {
			return readErr
		}
		if old.Spec.Revision != expected || old.Spec.TenantID != obj.Spec.TenantID || old.Spec.FacilityID != obj.Spec.FacilityID {
			return apierrors.NewConflict(schema.GroupResource{Group: "inventory.saurient.io", Resource: "utilitysetups"}, obj.Name, fmt.Errorf("configuration revision changed"))
		}
		obj = obj.DeepCopy()
		obj.ResourceVersion = old.ResourceVersion
		saved, err = writer.Update(ctx, obj, metav1.UpdateOptions{})
	}
	if err != nil {
		return err
	}
	c.configurationWritten("utilitysetups.inventory.saurient.io", saved)
	return nil
}

// ReadFacilityAssets serves the Nexus cache after subscription sync. The transport
// path supports clients deliberately constructed without subscriptions in tests.
func (c *Clientset) ReadFacilityAssets(ctx context.Context, options metav1.ListOptions, fresh ...bool) ([]inventory.FacilityAsset, error) {
	objects, cached, err := c.configurationObjects("facilityassets.inventory.saurient.io")
	if err != nil {
		return nil, err
	}
	if !cached || (len(fresh) > 0 && fresh[0]) {
		list, err := c.baseClient.InventorySaurientV1().FacilityAssets().List(ctx, options)
		if err != nil {
			return nil, err
		}
		return list.Items, nil
	}
	result := make([]inventory.FacilityAsset, 0, len(objects))
	for _, obj := range objects {
		result = append(result, *obj.(*inventory.FacilityAsset))
	}
	return result, nil
}

// SaveFacilityAssetCAS preserves create uniqueness and resource-version conflicts;
// the generic generated Update method patches without a version precondition.
func (c *Clientset) SaveFacilityAssetCAS(ctx context.Context, obj *inventory.FacilityAsset, expected int) error {
	writer := c.baseClient.InventorySaurientV1().FacilityAssets()
	var saved *inventory.FacilityAsset
	var err error
	if expected == 0 {
		saved, err = writer.Create(ctx, obj, metav1.CreateOptions{})
	} else {
		old, readErr := writer.Get(ctx, obj.Name, metav1.GetOptions{})
		if readErr != nil {
			return readErr
		}
		if old.Spec.Revision != expected || old.Spec.TenantID != obj.Spec.TenantID || old.Spec.FacilityID != obj.Spec.FacilityID {
			return apierrors.NewConflict(schema.GroupResource{Group: "inventory.saurient.io", Resource: "facilityassets"}, obj.Name, fmt.Errorf("configuration revision changed"))
		}
		obj = obj.DeepCopy()
		obj.ResourceVersion = old.ResourceVersion
		saved, err = writer.Update(ctx, obj, metav1.UpdateOptions{})
	}
	if err != nil {
		return err
	}
	c.configurationWritten("facilityassets.inventory.saurient.io", saved)
	return nil
}

// ReadMeterBindings serves the Nexus cache after subscription sync. The transport
// path supports clients deliberately constructed without subscriptions in tests.
func (c *Clientset) ReadMeterBindings(ctx context.Context, options metav1.ListOptions, fresh ...bool) ([]inventory.MeterBinding, error) {
	objects, cached, err := c.configurationObjects("meterbindings.inventory.saurient.io")
	if err != nil {
		return nil, err
	}
	if !cached || (len(fresh) > 0 && fresh[0]) {
		list, err := c.baseClient.InventorySaurientV1().MeterBindings().List(ctx, options)
		if err != nil {
			return nil, err
		}
		return list.Items, nil
	}
	result := make([]inventory.MeterBinding, 0, len(objects))
	for _, obj := range objects {
		result = append(result, *obj.(*inventory.MeterBinding))
	}
	return result, nil
}

// SaveMeterBindingCAS preserves create uniqueness and resource-version conflicts;
// the generic generated Update method patches without a version precondition.
func (c *Clientset) SaveMeterBindingCAS(ctx context.Context, obj *inventory.MeterBinding, expected int) error {
	writer := c.baseClient.InventorySaurientV1().MeterBindings()
	var saved *inventory.MeterBinding
	var err error
	if expected == 0 {
		saved, err = writer.Create(ctx, obj, metav1.CreateOptions{})
	} else {
		old, readErr := writer.Get(ctx, obj.Name, metav1.GetOptions{})
		if readErr != nil {
			return readErr
		}
		if old.Spec.Revision != expected || old.Spec.TenantID != obj.Spec.TenantID || old.Spec.FacilityID != obj.Spec.FacilityID {
			return apierrors.NewConflict(schema.GroupResource{Group: "inventory.saurient.io", Resource: "meterbindings"}, obj.Name, fmt.Errorf("configuration revision changed"))
		}
		obj = obj.DeepCopy()
		obj.ResourceVersion = old.ResourceVersion
		saved, err = writer.Update(ctx, obj, metav1.UpdateOptions{})
	}
	if err != nil {
		return err
	}
	c.configurationWritten("meterbindings.inventory.saurient.io", saved)
	return nil
}

// ReadMappingRevisions serves the Nexus cache after subscription sync. The transport
// path supports clients deliberately constructed without subscriptions in tests.
func (c *Clientset) ReadMappingRevisions(ctx context.Context, options metav1.ListOptions, fresh ...bool) ([]inventory.MappingRevision, error) {
	objects, cached, err := c.configurationObjects("mappingrevisions.inventory.saurient.io")
	if err != nil {
		return nil, err
	}
	if !cached || (len(fresh) > 0 && fresh[0]) {
		list, err := c.baseClient.InventorySaurientV1().MappingRevisions().List(ctx, options)
		if err != nil {
			return nil, err
		}
		return list.Items, nil
	}
	result := make([]inventory.MappingRevision, 0, len(objects))
	for _, obj := range objects {
		result = append(result, *obj.(*inventory.MappingRevision))
	}
	return result, nil
}

// SaveMappingRevisionCAS preserves create uniqueness and resource-version conflicts;
// the generic generated Update method patches without a version precondition.
func (c *Clientset) SaveMappingRevisionCAS(ctx context.Context, obj *inventory.MappingRevision, expected int) error {
	writer := c.baseClient.InventorySaurientV1().MappingRevisions()
	var saved *inventory.MappingRevision
	var err error
	if expected == 0 {
		saved, err = writer.Create(ctx, obj, metav1.CreateOptions{})
	} else {
		return fmt.Errorf("mapping revisions are immutable")
	}
	if err != nil {
		return err
	}
	c.configurationWritten("mappingrevisions.inventory.saurient.io", saved)
	return nil
}

// ReadElectricityContributions serves the Nexus cache after subscription sync. The transport
// path supports clients deliberately constructed without subscriptions in tests.
func (c *Clientset) ReadElectricityContributions(ctx context.Context, options metav1.ListOptions, fresh ...bool) ([]inventory.ElectricityContribution, error) {
	objects, cached, err := c.configurationObjects("electricitycontributions.inventory.saurient.io")
	if err != nil {
		return nil, err
	}
	if !cached || (len(fresh) > 0 && fresh[0]) {
		list, err := c.baseClient.InventorySaurientV1().ElectricityContributions().List(ctx, options)
		if err != nil {
			return nil, err
		}
		return list.Items, nil
	}
	result := make([]inventory.ElectricityContribution, 0, len(objects))
	for _, obj := range objects {
		result = append(result, *obj.(*inventory.ElectricityContribution))
	}
	return result, nil
}

// SaveElectricityContributionCAS preserves create uniqueness and resource-version conflicts;
// the generic generated Update method patches without a version precondition.
func (c *Clientset) SaveElectricityContributionCAS(ctx context.Context, obj *inventory.ElectricityContribution, expected int) error {
	writer := c.baseClient.InventorySaurientV1().ElectricityContributions()
	var saved *inventory.ElectricityContribution
	var err error
	if expected == 0 {
		saved, err = writer.Create(ctx, obj, metav1.CreateOptions{})
	} else {
		old, readErr := writer.Get(ctx, obj.Name, metav1.GetOptions{})
		if readErr != nil {
			return readErr
		}
		if old.Spec.Revision != expected || old.Spec.TenantID != obj.Spec.TenantID || old.Spec.FacilityID != obj.Spec.FacilityID {
			return apierrors.NewConflict(schema.GroupResource{Group: "inventory.saurient.io", Resource: "electricitycontributions"}, obj.Name, fmt.Errorf("configuration revision changed"))
		}
		obj = obj.DeepCopy()
		obj.ResourceVersion = old.ResourceVersion
		saved, err = writer.Update(ctx, obj, metav1.UpdateOptions{})
	}
	if err != nil {
		return err
	}
	c.configurationWritten("electricitycontributions.inventory.saurient.io", saved)
	return nil
}
