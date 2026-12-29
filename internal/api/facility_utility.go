package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	nexusclient "saurient-platform/build/nexus-client"
	"saurient-platform/internal/nexus"
	"saurient-platform/internal/telemetry"
	"saurient-platform/internal/telemetry/consumption"
	"saurient-platform/internal/utility"
)

type FacilityUtilityHandler struct {
	Repo         utility.Repository
	Telemetry    *telemetry.Store
	Consumption  *consumption.Store
	Organisation *OrganisationHandler
}

func utilityRoute(path string) bool {
	parts := strings.Split(strings.TrimPrefix(path, "/api/v1/organisation/facilities/"), "/")
	return len(parts) >= 2 && utility.Has([]string{"utility-configuration", "assets", "meter-mappings"}, parts[1])
}
func (h *FacilityUtilityHandler) Handle(w http.ResponseWriter, r *http.Request) {
	setCORSHeaders(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	write := r.Method != http.MethodGet
	tenantID, ok := telemetryTenant(w, r, write)
	if !ok {
		return
	}
	parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/api/v1/organisation/facilities/"), "/")
	if len(parts) < 2 || parts[0] == "" || len(parts) > 4 {
		writeJSONError(w, "unknown facility resource", 404)
		return
	}
	facilityID, resource := parts[0], parts[1]
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	if h.Repo == nil || h.Organisation == nil || h.Organisation.client == nil {
		writeJSONError(w, "configuration storage unavailable", 503)
		return
	}
	facility, err := nexus.GetFacilityNode(ctx, h.Organisation.client, tenantID, facilityID)
	if apierrors.IsNotFound(err) || nexusclient.IsChildNotFound(err) {
		writeJSONError(w, "facility unavailable", 404)
		return
	}
	if err != nil {
		writeJSONError(w, "configuration storage unavailable", 503)
		return
	}
	claims, _ := ValidateToken(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
	// Resolve assignment from the persisted user, not an editable request field.
	if strings.EqualFold(strings.ReplaceAll(claims.Role, " ", ""), "facilitymanager") {
		user, err := nexus.GetUserNodeByEmail(ctx, h.Organisation.client, tenantID, claims.Email)
		if err != nil || user == nil {
			writeJSONError(w, "facility assignment unavailable", 403)
			return
		}
		scope := user.Spec.FacilityScope
		if scope != "All Facilities" && scope != facilityID && scope != facility.Spec.Name {
			writeJSONError(w, "facility is outside your assignment", 403)
			return
		}
	}
	// PostgreSQL advisory transaction locks serialize cross-record mutations
	// across API replicas. The configuration itself is persisted in Nexus.
	var tx *sql.Tx
	if write {
		if h.Telemetry == nil || h.Telemetry.DB == nil {
			writeJSONError(w, "telemetry database is required for coordinated configuration writes", 503)
			return
		}
		tx, err = h.Telemetry.DB.BeginTx(ctx, nil)
		if err == nil {
			_, err = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1,0))", "facility-utility:"+tenantID+":"+facilityID)
		}
		if tx != nil {
			defer tx.Rollback()
		}
		if err != nil {
			writeJSONError(w, "configuration storage unavailable", 503)
			return
		}
	}
	var snapshot utility.Snapshot
	if reader, ok := h.Repo.(interface {
		SnapshotFor(context.Context, string, string, string) (utility.Snapshot, error)
	}); ok && !write {
		snapshot, err = reader.SnapshotFor(ctx, tenantID, facilityID, resource)
	} else {
		snapshot, err = h.Repo.Snapshot(ctx, tenantID, facilityID)
	}
	if err != nil {
		writeJSONError(w, "configuration storage unavailable", 503)
		return
	}
	actor := claims.UserID
	meta := func(id string, version int) utility.Meta {
		return utility.Meta{ID: id, TenantID: tenantID, FacilityID: facilityID, Revision: version + 1, UpdatedBy: actor, UpdatedAt: time.Now().UTC().Format(time.RFC3339Nano)}
	}
	var result any
	code := 200
	switch resource {
	case "utility-configuration":
		if len(parts) != 2 {
			code = 404
			break
		}
		if r.Method == http.MethodGet {
			result = snapshot.Setup
			break
		}
		if r.Method != http.MethodPut {
			code = 405
			break
		}
		var input struct {
			Revision  int      `json:"revision"`
			Industry  string   `json:"industry"`
			Utilities []string `json:"utilities"`
		}
		if err = utilityBody(w, r, &input); err != nil {
			code = 400
			break
		}
		if input.Revision != snapshot.Setup.Revision {
			err = utility.ErrConflict
			break
		}
		s := utility.Setup{Meta: meta(facilityID, input.Revision), Industry: strings.TrimSpace(input.Industry), Utilities: input.Utilities}
		if err = utility.ValidateSetup(s); err != nil {
			code = 400
			break
		}
		for _, a := range snapshot.Assets {
			if !a.Archived && !utility.Has(s.Utilities, a.Utility) {
				err = fmt.Errorf("archive assets using %s before removing that utility", a.Utility)
				code = 409
				break
			}
		}
		if err != nil {
			break
		}
		err = h.Repo.SaveSetup(ctx, s, input.Revision)
		result = s
	case "assets":
		if len(parts) > 3 {
			code = 404
			break
		}
		if r.Method == http.MethodGet {
			if len(parts) == 2 {
				result = snapshot.Assets
			} else if a, found := snapshot.Asset(parts[2]); found {
				result = a
			} else {
				err = utility.ErrNotFound
			}
			break
		}
		if (r.Method != http.MethodPost || len(parts) != 2) && (r.Method != http.MethodPatch || len(parts) != 3) {
			code = 405
			break
		}
		var input struct {
			Revision      int    `json:"revision"`
			Name          string `json:"name"`
			Utility       string `json:"utility"`
			Location      string `json:"location"`
			EquipmentType string `json:"equipment_type"`
			Manufacturer  string `json:"manufacturer"`
			Model         string `json:"model"`
			Archived      bool   `json:"archived"`
		}
		if err = utilityBody(w, r, &input); err != nil {
			code = 400
			break
		}
		id := "asset-" + uuid.NewString()
		if r.Method == http.MethodPatch {
			id = parts[2]
			old, found := snapshot.Asset(id)
			if !found {
				err = utility.ErrNotFound
				break
			}
			if old.Revision != input.Revision {
				err = utility.ErrConflict
				break
			}
			if snapshot.AssetBound(id) && (input.Archived || input.Utility != old.Utility) {
				err = errors.New("disable the asset's active mappings before archiving or changing utility")
				code = 409
				break
			}
		} else if input.Revision != 0 {
			err = utility.ErrConflict
			break
		}
		a := utility.Asset{Meta: meta(id, input.Revision), Name: strings.TrimSpace(input.Name), Location: strings.TrimSpace(input.Location), Utility: input.Utility, EquipmentType: input.EquipmentType, Manufacturer: input.Manufacturer, Model: input.Model, Archived: input.Archived}
		if err = utility.ValidateAsset(a, snapshot.Setup); err != nil {
			code = 400
			break
		}
		err = h.Repo.SaveAsset(ctx, a, input.Revision)
		result = a
	case "meter-mappings":
		if r.Method == http.MethodGet {
			if len(parts) > 3 {
				code = 404
				break
			}
			if len(parts) == 2 {
				result = map[string]any{"bindings": snapshot.Bindings, "revisions": snapshot.Revisions}
				break
			}
			if parts[2] == "observed" {
				result, err = h.observed(ctx, tenantID, facilityID)
				break
			}
			if parts[2] == "legacy-suggestions" {
				result, err = h.legacy(ctx, tenantID, facilityID)
				break
			}
			b, found := snapshot.Binding(parts[2])
			if !found {
				err = utility.ErrNotFound
				break
			}
			revisions := []utility.Revision{}
			for _, rev := range snapshot.Revisions {
				if rev.BindingID == b.ID {
					revisions = append(revisions, rev)
				}
			}
			result = map[string]any{"binding": b, "revisions": revisions}
			break
		}
		if len(parts) == 3 && parts[2] == "preview" && r.Method == http.MethodPost {
			var input struct {
				MeterID    string             `json:"meter_id"`
				Definition utility.Definition `json:"definition"`
				From       string             `json:"from"`
				To         string             `json:"to"`
			}
			if err = utilityBody(w, r, &input); err != nil {
				code = 400
				break
			}
			if err = validateDefinition(input.Definition, snapshot); err != nil {
				code = 400
				break
			}
			var from, to time.Time
			from, to, err = parseWindow(input.From, input.To)
			if err != nil {
				code = 400
				break
			}
			if h.Consumption == nil || h.Telemetry == nil {
				code = 503
				break
			}
			var source telemetry.Source
			source, err = h.Telemetry.Source(ctx, tenantID, facilityID)
			if err != nil {
				break
			}
			if !validMeterID(input.MeterID) {
				err = errors.New("meter ID is required")
				code = 400
				break
			}
			a, _ := snapshot.Asset(input.Definition.AssetID)
			rev := utility.Revision{Meta: meta("preview-not-saved", 0), Definition: input.Definition}
			p := rev.Profile(utility.Binding{GatewaySerial: source.GatewaySerial, MeterID: input.MeterID}, a)

			country := ""
			if fm := nexus.FacilityModelFromNode(facility); fm != nil {
				country = consumption.NormalizeCountry(fm.CountryCode)
				if country == "" {
					country = consumption.NormalizeCountry(fm.Country)
				}
			}
			req := consumption.Request{TenantID: tenantID, FacilityID: facilityID, SourceID: source.ID, GatewaySerial: source.GatewaySerial, DeviceID: input.MeterID, From: from, To: to, Country: country}
			samples, sampleErr := h.Consumption.LoadSamples(ctx, tenantID, facilityID, source.GatewaySerial, input.MeterID, from, to, source.ID)
			if sampleErr != nil {
				err = sampleErr
				break
			}
			tags := []map[string]any{}
			var sampleAt *time.Time
			if len(samples) > 0 {
				last := samples[len(samples)-1]
				sampleAt = &last.At
				fields := map[string]any{}
				for k, v := range last.Fields {
					fields[k] = v
				}
				tags = interpretTags(input.Definition, fields)
			}
			if p.Ignored {
				result = map[string]any{"monitoring_only": true, "message": p.IgnoreReason, "interpreted_tags": tags, "sample_received_at": sampleAt}
				break
			}
			var st *consumption.Stored
			st, _, err = h.Consumption.ComputeWithProfiles(ctx, req, []consumption.ProfilePeriod{{From: from, To: to, Profile: p}})
			if err == nil {
				raw, _ := json.Marshal(meterFrom(input.MeterID, p, st))
				value := map[string]any{}
				_ = json.Unmarshal(raw, &value)
				value["interpreted_tags"] = tags
				value["sample_received_at"] = sampleAt
				result = value
			} else {
				code = 422
			}
			break
		}
		if r.Method == http.MethodPost && len(parts) == 2 {
			var input struct {
				MeterID    string             `json:"meter_id"`
				Definition utility.Definition `json:"definition"`
			}
			if err = utilityBody(w, r, &input); err != nil {
				code = 400
				break
			}
			if !validMeterID(input.MeterID) {
				err = errors.New("meter ID must contain 1–64 letters, numbers, hyphens or underscores")
				code = 400
				break
			}
			if err = validateDefinition(input.Definition, snapshot); err != nil {
				code = 400
				break
			}
			var source telemetry.Source
			source, err = h.Telemetry.Source(ctx, tenantID, facilityID)
			if err != nil {
				break
			}
			for _, b := range snapshot.Bindings {
				if b.SourceID == source.ID && b.GatewaySerial == source.GatewaySerial && consumption.NormalizeDeviceID(b.MeterID) == consumption.NormalizeDeviceID(input.MeterID) {
					err = errors.New("this meter already has a binding; edit its existing mapping")
					code = 409
					break
				}
			}
			if err != nil {
				break
			}
			b := utility.Binding{Meta: meta("mapping-"+uuid.NewString(), 0), SourceID: source.ID, GatewaySerial: source.GatewaySerial, MeterID: strings.TrimSpace(input.MeterID), Timeline: []utility.Activation{}}
			rev := utility.Revision{Meta: meta("revision-"+uuid.NewString(), 0), BindingID: b.ID, Definition: input.Definition}
			// Create immutable revision first; an unreferenced revision after a failed
			// binding create is harmless and never becomes active implicitly.
			if err = h.Repo.SaveRevision(ctx, rev, 0); err == nil {
				err = h.Repo.SaveBinding(ctx, b, 0)
			}
			result = map[string]any{"binding": b, "revision": rev}
			code = 201
			break
		}
		if len(parts) < 3 {
			code = 405
			break
		}
		b, found := snapshot.Binding(parts[2])
		if !found {
			err = utility.ErrNotFound
			break
		}
		if r.Method == http.MethodPost && len(parts) == 4 && parts[3] == "revisions" {
			var input struct {
				Revision   int                `json:"revision"`
				Definition utility.Definition `json:"definition"`
			}
			if err = utilityBody(w, r, &input); err != nil {
				code = 400
				break
			}
			if input.Revision != b.Revision {
				err = utility.ErrConflict
				break
			}
			if err = validateDefinition(input.Definition, snapshot); err != nil {
				code = 400
				break
			}
			rev := utility.Revision{Meta: meta("revision-"+uuid.NewString(), 0), BindingID: b.ID, Definition: input.Definition}
			err = h.Repo.SaveRevision(ctx, rev, 0)
			result = rev
			code = 201
			break
		}
		if r.Method == http.MethodPatch && len(parts) == 3 {
			var input struct {
				Revision      int    `json:"revision"`
				RevisionID    string `json:"revision_id"`
				EffectiveFrom string `json:"effective_from"`
				Reason        string `json:"reason"`
			}
			if err = utilityBody(w, r, &input); err != nil {
				code = 400
				break
			}
			if input.Revision != b.Revision {
				err = utility.ErrConflict
				break
			}
			at := time.Now().UTC()
			if input.RevisionID != "" {
				rev, ok := snapshot.Revision(input.RevisionID)
				if !ok || rev.BindingID != b.ID {
					err = utility.ErrNotFound
					break
				}
				if err = validateDefinition(rev.Definition, snapshot); err != nil {
					code = 400
					break
				}
				source, e := h.Telemetry.Source(ctx, tenantID, facilityID)
				if e != nil {
					err = e
					break
				}
				if source.ID != b.SourceID || source.GatewaySerial != b.GatewaySerial {
					err = errors.New("gateway changed; create a binding for the currently registered source")
					code = 409
					break
				}
			} else if strings.TrimSpace(input.Reason) == "" || len(input.Reason) > 500 {
				err = errors.New("a disable reason of 1–500 characters is required")
				code = 400
				break
			}
			if input.EffectiveFrom != "" {
				if len(b.Timeline) > 0 {
					err = errors.New("only first activation may be backdated; later changes take effect now")
					code = 400
					break
				}
				at, err = time.Parse(time.RFC3339Nano, input.EffectiveFrom)
				if err != nil || at.After(time.Now()) {
					err = errors.New("first activation requires a valid past effective time")
					code = 400
					break
				}
			}
			b.Timeline = append(b.Timeline, utility.Activation{At: at, RevisionID: input.RevisionID, Reason: input.Reason})
			b.Meta = meta(b.ID, input.Revision)
			err = h.Repo.SaveBinding(ctx, b, input.Revision)
			result = b
			break
		}
		code = 405
	default:
		code = 404
	}
	if errors.Is(err, utility.ErrConflict) {
		code = 409
	} else if errors.Is(err, utility.ErrNotFound) || errors.Is(err, sql.ErrNoRows) {
		code = 404
	} else if err != nil && (code == 200 || code == 201) {
		code = 503
	}
	if err != nil || code >= 400 {
		message := http.StatusText(code)
		if err != nil && code < 500 {
			message = err.Error()
		}
		writeJSONError(w, message, code)
		return
	}
	if tx != nil {
		if err = tx.Commit(); err != nil {
			writeJSONError(w, "save outcome uncertain; reload configuration before retrying", 503)
			return
		}
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(result)
}
func utilityBody(w http.ResponseWriter, r *http.Request, v any) error {
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 128<<10))
	d.DisallowUnknownFields()
	if err := d.Decode(v); err != nil {
		return errors.New("invalid configuration JSON: " + err.Error())
	}
	if d.Decode(&struct{}{}) != io.EOF {
		return errors.New("send one JSON object")
	}
	return nil
}
func validateDefinition(d utility.Definition, s utility.Snapshot) error {
	if err := d.Validate(); err != nil {
		return err
	}
	a, found := s.Asset(d.AssetID)
	if !found || a.Archived {
		return errors.New("select an active asset in this facility")
	}
	if !utility.Has(s.Setup.Utilities, a.Utility) {
		return errors.New("asset utility is not enabled")
	}
	return nil
}
func validMeterID(s string) bool {
	if len(s) < 1 || len(s) > 64 {
		return false
	}
	for _, c := range s {
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-' || c == '_') {
			return false
		}
	}
	return consumption.NormalizeDeviceID(s) != "0"
}
func (h *FacilityUtilityHandler) observed(ctx context.Context, tenant, facility string) (any, error) {
	if h.Telemetry == nil {
		return nil, errors.New("telemetry unavailable")
	}
	source, err := h.Telemetry.Source(ctx, tenant, facility)
	if err != nil {
		return nil, err
	}
	rows, err := h.Telemetry.DB.QueryContext(ctx, `SELECT DISTINCT ON (meter_id) meter_id,received_at,payload FROM telemetry_messages WHERE tenant_id=$1 AND facility_id=$2 AND source_id=$3 AND gateway_serial=$4 AND parse_error='' AND received_at>=now()-interval '24 hours' ORDER BY meter_id,received_at DESC LIMIT 200`, tenant, facility, source.ID, source.GatewaySerial)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	observed := []map[string]any{}
	for rows.Next() {
		var id string
		var at time.Time
		var payload []byte
		if err = rows.Scan(&id, &at, &payload); err != nil {
			return nil, err
		}
		fields := map[string]any{}
		if json.Unmarshal(payload, &fields) != nil {
			continue
		}
		observed = append(observed, map[string]any{"meter_id": id, "received_at": at, "fields": fields})
	}
	return map[string]any{"gateway_serial": source.GatewaySerial, "meters": observed, "limit": 200, "window_hours": 24}, rows.Err()
}
func (h *FacilityUtilityHandler) legacy(ctx context.Context, tenant, facility string) (any, error) {
	if h.Telemetry == nil || h.Consumption == nil {
		return nil, errors.New("telemetry unavailable")
	}
	source, err := h.Telemetry.Source(ctx, tenant, facility)
	if err != nil {
		return nil, err
	}
	// Explicit suggestions only; these are never consulted by the resolver.
	ids, err := h.Consumption.Meters(ctx, tenant, facility, source.GatewaySerial, time.Now().Add(-24*time.Hour), time.Now())
	if err != nil {
		return nil, err
	}
	suggestions := []map[string]any{}
	for _, id := range ids {
		if p, ok := consumption.DefaultProfiles().Lookup(source.GatewaySerial, id); ok {
			suggestions = append(suggestions, map[string]any{"meter_id": id, "profile": p})
		}
	}
	return map[string]any{"suggestions": suggestions, "note": "Review and save mappings explicitly. Nothing has been imported or activated."}, nil
}

func interpretTags(d utility.Definition, fields map[string]any) []map[string]any {
	out := []map[string]any{}
	online := fmt.Sprint(fields[d.CommField]) == d.OnlineValue
	for _, tag := range d.Tags {
		v := map[string]any{"metric": tag.Metric, "unit": tag.Unit, "field": tag.Field, "status": "missing or nonnumeric"}
		if !online {
			v["status"] = "offline or communication field missing"
		} else if raw, present := fields[tag.Field]; present {
			if n, err := strconv.ParseFloat(fmt.Sprint(raw), 64); err == nil && !math.IsNaN(n) && !math.IsInf(n, 0) {
				scaled := n*tag.Scale + tag.Offset
				if !math.IsNaN(scaled) && !math.IsInf(scaled, 0) {
					v["value"] = scaled
					v["status"] = "received"
				}
			}
		}
		out = append(out, v)
	}
	return out
}
