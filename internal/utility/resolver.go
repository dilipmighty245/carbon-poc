package utility

import (
	"context"
	"fmt"
	"sort"
	"time"

	"saurient-platform/internal/telemetry/consumption"
)

type Repository interface {
	Snapshot(context.Context, string, string) (Snapshot, error)
	SaveSetup(context.Context, Setup, int) error
	SaveAsset(context.Context, Asset, int) error
	SaveBinding(context.Context, Binding, int) error
	SaveRevision(context.Context, Revision, int) error
}

func (s Snapshot) Asset(id string) (Asset, bool) {
	for _, a := range s.Assets {
		if a.ID == id {
			return a, true
		}
	}
	return Asset{}, false
}
func (s Snapshot) Binding(id string) (Binding, bool) {
	for _, a := range s.Bindings {
		if a.ID == id {
			return a, true
		}
	}
	return Binding{}, false
}
func (s Snapshot) Revision(id string) (Revision, bool) {
	for _, a := range s.Revisions {
		if a.ID == id {
			return a, true
		}
	}
	return Revision{}, false
}
func (s Snapshot) AssetBound(id string) bool {
	for _, b := range s.Bindings {
		if len(b.Timeline) > 0 {
			r, ok := s.Revision(b.Timeline[len(b.Timeline)-1].RevisionID)
			if ok && r.Definition.AssetID == id {
				return true
			}
		}
	}
	return false
}

// Resolve uses activation history, never today's mapping for an older period.
// Empty revision IDs in the timeline mark explicitly disabled intervals.
func (s Snapshot) Resolve(req consumption.Request) ([]consumption.ProfilePeriod, error) {
	for _, b := range s.Bindings {
		if b.SourceID != req.SourceID || b.GatewaySerial != req.GatewaySerial || consumption.NormalizeDeviceID(b.MeterID) != consumption.NormalizeDeviceID(req.DeviceID) {
			continue
		}
		timeline := append([]Activation{}, b.Timeline...)
		sort.Slice(timeline, func(i, j int) bool { return timeline[i].At.Before(timeline[j].At) })
		var out []consumption.ProfilePeriod
		for i, a := range timeline {
			end := req.To
			if i+1 < len(timeline) && timeline[i+1].At.Before(end) {
				end = timeline[i+1].At
			}
			start := a.At
			if start.Before(req.From) {
				start = req.From
			}
			if end.Before(start) || a.RevisionID == "" {
				continue
			}
			r, ok := s.Revision(a.RevisionID)
			if !ok {
				return nil, fmt.Errorf("mapping history references unavailable revision %s", a.RevisionID)
			}
			asset, ok := s.Asset(r.Definition.AssetID)
			if !ok {
				return nil, fmt.Errorf("mapping asset unavailable")
			}
			// An archived asset retains its historical mapping; disabling its binding
			// before archiving establishes the cutoff in the timeline.
			out = append(out, consumption.ProfilePeriod{SourceID: b.SourceID, BindingID: b.ID, From: start, To: end, EndExclusive: i+1 < len(timeline) && !timeline[i+1].At.After(req.To), Profile: r.Profile(b, asset)})
		}
		return out, nil
	}
	return nil, nil
}
func Resolver(repo Repository) func(context.Context, consumption.Request) ([]consumption.ProfilePeriod, error) {
	return func(ctx context.Context, req consumption.Request) ([]consumption.ProfilePeriod, error) {
		s, err := repo.Snapshot(ctx, req.TenantID, req.FacilityID)
		if err != nil {
			return nil, err
		}
		return s.Resolve(req)
	}
}

// ActiveRevision returns the revision effective at a given receipt time.
func (b Binding) ActiveRevision(at time.Time) string {
	id := ""
	for _, a := range b.Timeline {
		if !a.At.After(at) {
			id = a.RevisionID
		}
	}
	return id
}

// PreparedResolver loads configuration once and scopes every lookup to its owner.
func PreparedResolver(repo Repository) func(context.Context, string, string) (consumption.ProfileResolver, error) {
	return func(ctx context.Context, tenant, facility string) (consumption.ProfileResolver, error) {
		var snapshot Snapshot
		var err error
		if reader, ok := repo.(interface {
			SnapshotFor(context.Context, string, string, string) (Snapshot, error)
		}); ok {
			snapshot, err = reader.SnapshotFor(ctx, tenant, facility, "calculation")
		} else {
			snapshot, err = repo.Snapshot(ctx, tenant, facility)
		}
		if err != nil {
			return nil, err
		}
		return func(_ context.Context, req consumption.Request) ([]consumption.ProfilePeriod, error) {
			if req.TenantID != tenant || req.FacilityID != facility {
				return nil, fmt.Errorf("mapping snapshot belongs to another facility")
			}
			return snapshot.Resolve(req)
		}, nil
	}
}
