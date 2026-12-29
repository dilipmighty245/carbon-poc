package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/google/uuid"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	"net/http"
	nexusclient "saurient-platform/build/nexus-client"
	"saurient-platform/internal/electricity"
	"saurient-platform/internal/nexus"
	"saurient-platform/internal/telemetry/consumption"
	"saurient-platform/internal/utility"
	"sort"
	"strings"
	"time"
)

type ElectricityHandler struct {
	Emissions *EmissionsHandler
	Client    *nexusclient.Clientset
	Repo      *nexus.ElectricityRepository
}

func (h *ElectricityHandler) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("/api/v1/electricity/batches", h.Handle)
	mux.HandleFunc("/api/v1/electricity/batches/", h.Handle)
	mux.HandleFunc("/api/v1/electricity/evidence/", h.Handle)
}
func (h *ElectricityHandler) Handle(w http.ResponseWriter, r *http.Request) {
	setCORSHeaders(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(204)
		return
	}
	write := r.Method != http.MethodGet
	tenant, ok := telemetryTenant(w, r, write)
	if !ok {
		return
	}
	if h.Client == nil || h.Repo == nil || h.Emissions == nil || h.Emissions.Telemetry == nil || h.Emissions.Consumption == nil {
		writeJSONError(w, "electricity storage unavailable", 503)
		return
	}
	facility := r.URL.Query().Get("facility_id")
	if facility == "" {
		writeJSONError(w, "facility_id is required", 400)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	node, err := nexus.GetFacilityNode(ctx, h.Client, tenant, facility)
	if apierrors.IsNotFound(err) || nexusclient.IsChildNotFound(err) {
		writeJSONError(w, "facility unavailable", 404)
		return
	}
	if err != nil {
		writeJSONError(w, "facility storage unavailable", 503)
		return
	}
	claims, err := ValidateToken(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
	if err != nil {
		writeJSONError(w, "sign in required", 401)
		return
	}
	if strings.EqualFold(strings.ReplaceAll(claims.Role, " ", ""), "facilitymanager") {
		user, e := nexus.GetUserNodeByEmail(ctx, h.Client, tenant, claims.Email)
		if e != nil || user == nil || (user.Spec.FacilityScope != "All Facilities" && user.Spec.FacilityScope != facility && user.Spec.FacilityScope != node.Spec.Name) {
			writeJSONError(w, "facility is outside your assignment", 403)
			return
		}
	}
	// The same cross-replica lock protects config writes and contribution freezes.
	var tx *sql.Tx
	if write {
		tx, err = h.Emissions.Telemetry.DB.BeginTx(ctx, nil)
		if err == nil {
			_, err = tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1,0))", "facility-utility:"+tenant+":"+facility)
		}
		if tx != nil {
			defer tx.Rollback()
		}
		if err != nil {
			writeJSONError(w, "electricity storage unavailable", 503)
			return
		}
	}
	batches, err := h.Repo.List(ctx, tenant, facility, write)
	if err != nil {
		writeJSONError(w, "electricity batch storage unavailable", 503)
		return
	}
	sort.Slice(batches, func(i, j int) bool { return batches[i].UpdatedAt.After(batches[j].UpdatedAt) })
	if strings.HasPrefix(r.URL.Path, "/api/v1/electricity/evidence/") {
		if r.Method != http.MethodGet {
			writeJSONError(w, "method not allowed", 405)
			return
		}
		id := strings.TrimPrefix(r.URL.Path, "/api/v1/electricity/evidence/")
		var owner *electricity.Batch
		for i := range batches {
			if batches[i].EvidenceID == id && batches[i].State == "frozen" {
				owner = &batches[i]
				break
			}
		}
		if owner == nil {
			writeJSONError(w, "evidence unavailable", 404)
			return
		}
		var raw []byte
		var hash string
		err = h.Emissions.Telemetry.DB.QueryRowContext(ctx, `SELECT content,content_hash FROM electricity_evidence WHERE id=$1 AND tenant_id=$2 AND facility_id=$3 AND batch_record_id=$4`, id, tenant, facility, owner.ID).Scan(&raw, &hash)
		if err != nil {
			writeJSONError(w, "evidence storage unavailable", 503)
			return
		}
		result, e := electricity.Reproduce(raw, hash)
		if e != nil {
			writeJSONError(w, "frozen evidence failed reproduction: "+e.Error(), 422)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		writeElectricity(w, map[string]any{"id": id, "content_hash": hash, "content_base64": raw, "manifest": json.RawMessage(raw), "reproduced": true, "reproduced_result": result})
		return
	}
	parts := strings.Split(strings.Trim(strings.TrimPrefix(r.URL.Path, "/api/v1/electricity/batches"), "/"), "/")
	id := parts[0]
	if len(parts) > 2 {
		writeJSONError(w, "unknown batch resource", 404)
		return
	}
	if id == "" && r.Method == http.MethodGet {
		writeElectricity(w, batches)
		return
	}
	var batch electricity.Batch
	found := false
	for _, b := range batches {
		if b.ID == id {
			batch = b
			found = true
			break
		}
	}
	if id != "" && !found {
		writeJSONError(w, "electricity batch unavailable", 404)
		return
	}
	if id != "" && len(parts) == 1 && r.Method == http.MethodGet {
		writeElectricity(w, batch)
		return
	}
	var result any
	switch {
	case len(parts) == 1 && (r.Method == http.MethodPost && id == "" || r.Method == http.MethodPut && id != ""):
		var input struct {
			Revision   int               `json:"revision"`
			Input      electricity.Input `json:"input"`
			PreviousID string            `json:"previous_id"`
		}
		if err = utilityBody(w, r, &input); err != nil {
			writeJSONError(w, err.Error(), 400)
			return
		}
		if input.Revision != batch.Revision {
			writeJSONError(w, utility.ErrConflict.Error(), 409)
			return
		}
		if batch.State == "frozen" {
			writeJSONError(w, "frozen contributions cannot be edited; create a successor", 409)
			return
		}
		if err = input.Input.Validate(time.Now().UTC()); err != nil {
			writeJSONError(w, err.Error(), 400)
			return
		}
		if id == "" {
			if input.PreviousID != "" {
				valid := false
				for _, previous := range batches {
					if previous.ID == input.PreviousID && previous.State == "frozen" && previous.Input.BatchID == input.Input.BatchID {
						valid = true
					}
				}
				if !valid {
					writeJSONError(w, "select a frozen predecessor for this batch in this facility", 400)
					return
				}
			}
			batch = electricity.Batch{ID: "eb-" + uuid.NewString(), TenantID: tenant, FacilityID: facility, PreviousID: input.PreviousID}
		} else if batch.PreviousID != "" && input.Input.BatchID != batch.Input.BatchID {
			writeJSONError(w, "a successor must retain its production batch identifier", 400)
			return
		} else if input.PreviousID != batch.PreviousID {
			writeJSONError(w, "predecessor cannot be changed", 400)
			return
		}
		batch.Input = input.Input
		batch.State = "draft"
		batch.Revision = input.Revision + 1
		batch.UpdatedBy = claims.UserID
		batch.UpdatedAt = time.Now().UTC()
		err = h.Repo.Save(ctx, batch, input.Revision)
		result = batch
	case id != "" && len(parts) == 2 && r.Method == http.MethodPost && (parts[1] == "preview" || parts[1] == "freeze"):
		if batch.State != "draft" {
			writeJSONError(w, "use the saved evidence for a frozen contribution or create a successor", 409)
			return
		}
		var input struct {
			Revision    int  `json:"revision"`
			Acknowledge bool `json:"acknowledge_limitations"`
		}
		if err = utilityBody(w, r, &input); err != nil {
			writeJSONError(w, err.Error(), 400)
			return
		}
		if input.Revision != batch.Revision {
			writeJSONError(w, utility.ErrConflict.Error(), 409)
			return
		}
		manifest, diagnostics, e := h.compute(ctx, batch)
		if e != nil {
			writeElectricityStatus(w, 422, map[string]any{"error": e.Error(), "diagnostics": diagnostics})
			return
		}
		if parts[1] == "preview" {
			result = map[string]any{"result": manifest.Result, "diagnostics": diagnostics, "intervals": manifest.Intervals, "factors": manifest.Calculation.FactorsUsed, "mappings": manifest.Mappings}
		} else {
			if !input.Acknowledge {
				writeJSONError(w, "acknowledge electricity-only scope, receipt-time data, factor limitations and any excluded intervals before freezing", 400)
				return
			}
			manifest.FrozenAt = time.Now().UTC()
			manifest.FrozenBy = claims.UserID
			raw, hash, e := electricity.EncodeManifest(*manifest)
			if e != nil {
				writeJSONError(w, e.Error(), 422)
				return
			}
			evidenceID := "ee-" + uuid.NewString()
			// Insert evidence before linking it from Nexus. A failed graph save leaves
			// an unreachable evidence object; it never makes an unfrozen record public.
			_, err = h.Emissions.Telemetry.DB.ExecContext(ctx, `INSERT INTO electricity_evidence(id,tenant_id,facility_id,batch_record_id,content,content_hash) VALUES($1,$2,$3,$4,$5,$6)`, evidenceID, tenant, facility, batch.ID, raw, hash)
			if err == nil {
				expected := batch.Revision
				batch.Revision++
				batch.State = "frozen"
				batch.EvidenceID = evidenceID
				batch.UpdatedAt = manifest.FrozenAt
				batch.UpdatedBy = claims.UserID
				err = h.Repo.Save(ctx, batch, expected)
			}
			result = batch
		}
	default:
		writeJSONError(w, "method or batch action not supported", 405)
		return
	}
	if errors.Is(err, utility.ErrConflict) {
		writeJSONError(w, err.Error(), 409)
		return
	}
	if err != nil {
		writeJSONError(w, "electricity save failed; reload before retrying", 503)
		return
	}
	if tx != nil {
		if err = tx.Commit(); err != nil {
			writeJSONError(w, "save outcome uncertain; reload before retrying", 503)
			return
		}
	}
	writeElectricity(w, result)
}
func writeElectricity(w http.ResponseWriter, v any) { writeElectricityStatus(w, 200, v) }
func writeElectricityStatus(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}
func (h *ElectricityHandler) compute(ctx context.Context, b electricity.Batch) (*electricity.Manifest, electricity.Diagnostics, error) {
	var diagnostics electricity.Diagnostics
	if err := b.Input.Validate(time.Now().UTC()); err != nil {
		return nil, diagnostics, err
	}
	source, err := h.Emissions.Telemetry.Source(ctx, b.TenantID, b.FacilityID)
	if err != nil {
		return nil, diagnostics, fmt.Errorf("facility telemetry source unavailable")
	}
	country, ok := h.Emissions.facilityCountry(ctx, b.TenantID, b.FacilityID, "")
	if !ok {
		return nil, diagnostics, errors.New("facility country has no electricity factor")
	}
	resolve, err := h.Emissions.Consumption.ResolverForFacility(ctx, b.TenantID, b.FacilityID)
	if err != nil {
		return nil, diagnostics, errors.New("meter configuration unavailable")
	}
	periods, err := resolve(ctx, consumption.Request{TenantID: b.TenantID, FacilityID: b.FacilityID, SourceID: source.ID, GatewaySerial: source.GatewaySerial, DeviceID: b.Input.MeterID, From: b.Input.From, To: b.Input.To})
	if err != nil {
		return nil, diagnostics, errors.New("meter configuration unavailable")
	}
	rows, err := h.Emissions.Telemetry.DB.QueryContext(ctx, `SELECT id,received_at,payload,duplicate,retained FROM telemetry_messages WHERE tenant_id=$1 AND facility_id=$2 AND source_id=$3 AND gateway_serial=$4 AND COALESCE(NULLIF(ltrim(meter_id,'0'),''),'0')=$5 AND parse_error='' AND received_at >= $6 AND received_at <= $7 ORDER BY received_at,id LIMIT 50001`, b.TenantID, b.FacilityID, source.ID, source.GatewaySerial, consumption.NormalizeDeviceID(b.Input.MeterID), b.Input.From, b.Input.To)
	if err != nil {
		return nil, diagnostics, errors.New("stored telemetry unavailable")
	}
	defer rows.Close()
	readings := []electricity.Reading{}
	for rows.Next() {
		var raw electricity.Reading
		if err := rows.Scan(&raw.ID, &raw.At, &raw.Payload, &raw.Duplicate, &raw.Retained); err != nil {
			return nil, diagnostics, err
		}
		readings = append(readings, raw)
	}
	if err := rows.Err(); err != nil {
		return nil, diagnostics, err
	}
	if len(readings) > 50000 {
		return nil, diagnostics, errors.New("more than 50,000 readings in this window; evidence export limit exceeded")
	}
	return electricity.Compute(b, source.ID, source.GatewaySerial, country, periods, readings, h.Emissions.Consumption.Factors)
}
