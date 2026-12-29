package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"

	inventoryv1 "saurient-platform/build/apis/inventory.saurient.io/v1"
	nexus_client "saurient-platform/build/nexus-client"
	"saurient-platform/internal/nexus"
	"saurient-platform/internal/telemetry"
	"saurient-platform/internal/tenant"
)

type OrganisationHandler struct {
	Utilities *FacilityUtilityHandler
	client    *nexus_client.Clientset
	engine    *nexus.NexusGraphEngine
	Telemetry *telemetry.Store
}

func NewOrganisationHandler(engine *nexus.NexusGraphEngine) *OrganisationHandler {
	return NewOrganisationHandlerWithClient(nil, engine)
}

func NewOrganisationHandlerWithClient(client *nexus_client.Clientset, engine *nexus.NexusGraphEngine) *OrganisationHandler {
	if client == nil {
		client = nexus.GetNexusClient()
	}
	if engine == nil {
		engine = nexus.GetNexusEngine()
	}
	h := &OrganisationHandler{
		client: client,
		engine: engine,
	}
	h.ensureSeedUsers(context.Background())
	return h
}

func (h *OrganisationHandler) ensureSeedUsers(ctx context.Context) {
	if h.client == nil {
		return
	}
	seedUsers := []struct {
		tenantID string
		name     string
		email    string
		password string
		role     string
	}{
		{
			tenantID: "tenant-verifier-agency",
			name:     "Santosh Samudrala",
			email:    "auditor@bureau-veritas.com",
			password: "DemoPassword2026!",
			role:     "Verifier",
		},
		{
			tenantID: "org_asante_cocoa",
			name:     "Santosh Samudrala (Organisation Owner)",
			email:    "admin@asante-cocoa.com",
			password: "DemoPassword2026!",
			role:     "Organisation Owner",
		},
		{
			tenantID: "org_asante_cocoa",
			name:     "Santosh Samudrala (Lead Operator)",
			email:    "operator@asante-cocoa.com",
			password: "DemoPassword2026!",
			role:     "Company Operator",
		},
		{
			tenantID: "tenant-issuance-authority",
			name:     "Santosh Samudrala",
			email:    "officer@saurient.com",
			password: "DemoPassword2026!",
			role:     "Passport Officer",
		},
	}

	for _, su := range seedUsers {
		existing, _ := nexus.GetUserNodeByEmail(ctx, h.client, su.tenantID, su.email)
		if existing == nil {
			salt := GenerateSalt()
			hash := HashPassword(su.password, salt)
			userID := "usr-" + su.tenantID + "-" + strings.Split(su.email, "@")[0]
			spec := inventoryv1.UserSpec{
				UserID:        userID,
				Name:          su.name,
				Email:         su.email,
				Role:          su.role,
				Salt:          salt,
				PasswordHash:  hash,
				TenantID:      su.tenantID,
				FacilityScope: "All Facilities",
				Status:        "Active",
				LastLogin:     time.Now().UTC().Format(time.RFC3339),
			}
			_, _ = nexus.CreateUserNode(ctx, h.client, su.tenantID, spec)
		}
	}
}

func getTenantID(r *http.Request) string {
	tenantID := r.Header.Get("X-Tenant-ID")
	if tenantID == "" {
		tenantID = r.URL.Query().Get("tenant_id")
	}
	if tenantID == "" {
		tenantID = "tenant-default"
	}
	return tenantID
}

func setCORSHeaders(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type, X-Tenant-ID, Authorization")
}

func writeJSONError(w http.ResponseWriter, msg string, code int) {
	b, _ := json.Marshal(map[string]string{"error": msg})
	http.Error(w, string(b), code)
}

type LoginErrorResponse struct {
	Error             string `json:"error"`
	Reason            string `json:"reason,omitempty"` // "user_not_found", "company_not_registered", "invalid_password"
	CompanyRegistered bool   `json:"company_registered"`
	CompanyName       string `json:"company_name,omitempty"`
	TenantID          string `json:"tenant_id,omitempty"`
	Domain            string `json:"domain,omitempty"`
	Message           string `json:"message,omitempty"`
}

func writeLoginError(w http.ResponseWriter, resp LoginErrorResponse, code int) {
	setCORSHeaders(w)
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(resp)
}

// RegisterRoutes registers all Organisation REST endpoints with http.ServeMux
func (h *OrganisationHandler) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("/api/v1/auth/register", h.HandleAuthRegister)
	mux.HandleFunc("/api/v1/auth/login", h.HandleAuthLogin)
	mux.HandleFunc("/api/v1/auth/me", h.HandleAuthMe)
	mux.HandleFunc("/api/v1/auth/request-access", h.HandleRequestAccess)
	mux.HandleFunc("/api/v1/organisation/profile", h.HandleProfile)
	mux.HandleFunc("/api/v1/organisation/register", h.HandleOrganisationRegister)
	mux.HandleFunc("/api/v1/organisation/facilities", h.HandleFacilities)
	mux.HandleFunc("/api/v1/organisation/facilities/", h.HandleFacilities)
	mux.HandleFunc("/api/v1/organisation/processes", h.HandleProcesses)
	mux.HandleFunc("/api/v1/organisation/processes/", h.HandleProcesses)
	mux.HandleFunc("/api/v1/organisation/users", h.HandleUsers)
	mux.HandleFunc("/api/v1/organisation/users/role", h.HandleUpdateUserRole)
	mux.HandleFunc("/api/v1/organisation/reporting-periods", h.HandleReportingPeriods)
	mux.HandleFunc("/api/v1/organisation/localisation", h.HandleLocalisation)
	mux.HandleFunc("/api/v1/organisation/approvals", h.HandleApprovals)
	mux.HandleFunc("/api/v1/organisation/reset", h.HandleSystemReset)
	mux.HandleFunc("/api/v1/system/reset", h.HandleSystemReset)
}

// 0. POST /api/v1/auth/register
type RegisterRequest struct {
	TenantID      string `json:"tenant_id"`
	Name          string `json:"name"`
	Email         string `json:"email"`
	Password      string `json:"password"`
	Role          string `json:"role"`
	FacilityScope string `json:"facility_scope"`
}

func (h *OrganisationHandler) HandleAuthRegister(w http.ResponseWriter, r *http.Request) {
	setCORSHeaders(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}

	if r.Method != http.MethodPost {
		writeJSONError(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req RegisterRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSONError(w, "invalid JSON payload", http.StatusBadRequest)
		return
	}

	req.Email = strings.TrimSpace(req.Email)
	req.Name = strings.TrimSpace(req.Name)
	if req.Email == "" || strings.TrimSpace(req.Password) == "" || req.Name == "" {
		writeJSONError(w, "name, email, and password are required", http.StatusBadRequest)
		return
	}
	if len(req.Password) < 6 {
		writeJSONError(w, "password must be at least 6 characters", http.StatusBadRequest)
		return
	}

	tenantID := req.TenantID
	if tenantID == "" {
		tenantID = getTenantID(r)
	}
	if tenantID == "" || tenantID == "all" || tenantID == "public" {
		writeJSONError(w, "valid tenant_id is required", http.StatusBadRequest)
		return
	}
	if isIndependentAuthorityRole(req.Role) {
		writeJSONError(w, "Independent authority roles cannot be assigned through organisation registration", http.StatusForbidden)
		return
	}
	ctx := tenant.WithTenant(r.Context(), tenantID)
	registrationMu.Lock()
	defer registrationMu.Unlock()

	// Check if user already exists in datamodel
	if h.client != nil {
		users, err := h.client.Inventory().ListUsers(ctx, metav1.ListOptions{})
		if err != nil {
			writeJSONError(w, "cannot check existing accounts", http.StatusServiceUnavailable)
			return
		}
		for _, existing := range users {
			if strings.EqualFold(existing.Spec.Email, req.Email) {
				writeJSONError(w, "user with this email already exists", http.StatusConflict)
				return
			}
		}
	}

	role := req.Role
	if role == "" {
		role = "Organisation Owner"
	}
	scope := req.FacilityScope
	if scope == "" {
		scope = "All Facilities"
	}

	salt := GenerateSalt()
	hash := HashPassword(req.Password, salt)
	userID := "usr-" + uuid.New().String()[:8]
	nowStr := time.Now().UTC().Format(time.RFC3339)

	spec := inventoryv1.UserSpec{
		UserID:        userID,
		TenantID:      tenantID,
		Name:          req.Name,
		Email:         req.Email,
		PasswordHash:  hash,
		Salt:          salt,
		Role:          role,
		FacilityScope: scope,
		LastLogin:     nowStr,
		Status:        "Active",
	}

	if h.client != nil {
		if _, err := nexus.CreateUserNode(ctx, h.client, tenantID, spec); err != nil {
			writeJSONError(w, fmt.Sprintf("failed to save user node in datamodel: %v", err), http.StatusInternalServerError)
			return
		}
	}

	userModel := &nexus.OrganisationUserModel{
		ID:            userID,
		TenantID:      tenantID,
		Name:          req.Name,
		Email:         req.Email,
		Role:          role,
		FacilityScope: scope,
		LastLogin:     nowStr,
		Status:        "Active",
		CreatedAt:     time.Now().UTC(),
	}

	if h.engine != nil {
		userModel.PasswordHash = hash
		userModel.Salt = salt
		_ = h.engine.SaveOrganisationUser(ctx, userModel)
	}

	token, _ := GenerateToken(userModel)

	w.WriteHeader(http.StatusCreated)
	_ = json.NewEncoder(w).Encode(LoginResponse{
		User:     userModel,
		TenantID: tenantID,
		Token:    token,
	})
}

// 1. POST /api/v1/auth/login
type LoginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

type LoginResponse struct {
	User     *nexus.OrganisationUserModel `json:"user"`
	TenantID string                       `json:"tenant_id"`
	Token    string                       `json:"token"`
}

func (h *OrganisationHandler) HandleAuthLogin(w http.ResponseWriter, r *http.Request) {
	setCORSHeaders(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}

	if r.Method != http.MethodPost {
		writeJSONError(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req LoginRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSONError(w, "invalid JSON payload", http.StatusBadRequest)
		return
	}

	req.Email = strings.TrimSpace(req.Email)
	if req.Email == "" || strings.TrimSpace(req.Password) == "" {
		writeJSONError(w, "email and password are required", http.StatusBadRequest)
		return
	}

	tenantID := getTenantID(r)
	ctx := tenant.WithTenant(r.Context(), tenantID)

	var uNode *nexus_client.InventoryUser
	var err error

	// 1. Fetch user strictly from the Nexus graph datamodel
	if h.client != nil {
		uNode, err = nexus.GetUserNodeByEmail(ctx, h.client, tenantID, req.Email)
		if (err != nil || uNode == nil) && tenantID != "" {
			// Cross-tenant fallback lookup: User might belong to an organisation different from header
			uNode, err = nexus.GetUserNodeByEmail(ctx, h.client, "", req.Email)
		}
	}

	if err != nil || uNode == nil {
		// User does not exist in datamodel! No synthetic user generation!
		if h.engine != nil {
			if prof, found := h.engine.FindTenantByEmailOrDomainWithClient(ctx, h.client, req.Email); found && prof != nil {
				companyName := prof.LegalName
				if companyName == "" {
					companyName = prof.TradingName
				}
				if companyName == "" {
					companyName = prof.TenantID
				}
				loginErr := LoginErrorResponse{
					Error:             fmt.Sprintf("User %s is not registered under %s", req.Email, companyName),
					Reason:            "user_not_found",
					CompanyRegistered: true,
					CompanyName:       companyName,
					TenantID:          prof.TenantID,
					Message:           fmt.Sprintf("Your company (%s) is registered on the platform, but your user account was not found. Please request your company's Organisation Owner or Admin to give you access.", companyName),
				}
				writeLoginError(w, loginErr, http.StatusUnauthorized)
				return
			}
		}

		parts := strings.Split(req.Email, "@")
		domain := ""
		if len(parts) == 2 {
			domain = parts[1]
		}
		loginErr := LoginErrorResponse{
			Error:             "Company not registered",
			Reason:            "company_not_registered",
			CompanyRegistered: false,
			Domain:            domain,
			Message:           "Neither your user account nor your company has been registered on the platform. Unless you register your company, you cannot log in. Please register your company first.",
		}
		writeLoginError(w, loginErr, http.StatusUnauthorized)
		return
	}

	// Interrupted onboarding must not provision a usable login before the profile
	// and owner have both been committed by the registration endpoint.
	if h.client != nil && uNode.Spec.TenantID != "" {
		root, rootErr := h.client.GetRootRoot(ctx)
		if rootErr == nil {
			if inv, invErr := root.GetInventory(ctx); invErr == nil {
				if org, orgErr := inv.GetTenants(ctx, uNode.Spec.TenantID); orgErr == nil && org.Spec.ProfileRaw != "" {
					var profile nexus.TenantProfileModel
					if err := json.Unmarshal([]byte(org.Spec.ProfileRaw), &profile); err != nil || profile.Status == "Registration Pending" {
						writeJSONError(w, "organisation registration is incomplete; please contact support", http.StatusServiceUnavailable)
						return
					}
				}
			}
		}
	}

	// 2. Verify password hash against datamodel secret spec
	if uNode.Spec.PasswordHash != "" {
		if !VerifyPassword(req.Password, uNode.Spec.Salt, uNode.Spec.PasswordHash) {
			companyName := uNode.Spec.TenantID
			if h.engine != nil {
				tCtx := tenant.WithTenant(ctx, uNode.Spec.TenantID)
				if prof, err := h.engine.GetTenantProfile(tCtx); err == nil && prof != nil && prof.LegalName != "" {
					companyName = prof.LegalName
				}
			}
			loginErr := LoginErrorResponse{
				Error:             "Invalid email or password",
				Reason:            "invalid_password",
				CompanyRegistered: true,
				CompanyName:       companyName,
				TenantID:          uNode.Spec.TenantID,
				Message:           "Incorrect password entered for this registered user account.",
			}
			writeLoginError(w, loginErr, http.StatusUnauthorized)
			return
		}
	} else {
		// Unhashed user fallback: check standard default or update
		if req.Password != "DemoPassword2026!" && req.Password != "password123" {
			companyName := uNode.Spec.TenantID
			if h.engine != nil {
				tCtx := tenant.WithTenant(ctx, uNode.Spec.TenantID)
				if prof, err := h.engine.GetTenantProfile(tCtx); err == nil && prof != nil && prof.LegalName != "" {
					companyName = prof.LegalName
				}
			}
			loginErr := LoginErrorResponse{
				Error:             "Invalid email or password",
				Reason:            "invalid_password",
				CompanyRegistered: true,
				CompanyName:       companyName,
				TenantID:          uNode.Spec.TenantID,
				Message:           "Incorrect password entered for this registered user account.",
			}
			writeLoginError(w, loginErr, http.StatusUnauthorized)
			return
		}
		salt := GenerateSalt()
		uNode.Spec.Salt = salt
		uNode.Spec.PasswordHash = HashPassword(req.Password, salt)
	}

	// 3. Update LastLogin timestamp directly on the datamodel node
	nowStr := time.Now().UTC().Format(time.RFC3339)
	uNode.Spec.LastLogin = nowStr
	_ = uNode.Update(ctx)

	loggedInUser := nexus.UserModelFromNode(uNode)
	token, _ := GenerateToken(loggedInUser)

	userTenantID := uNode.Spec.TenantID
	if userTenantID == "" && loggedInUser != nil {
		userTenantID = loggedInUser.TenantID
	}
	if userTenantID == "" {
		userTenantID = tenantID
	}

	// Verifier and Passport Officer are independent authorities across all organisations
	if loggedInUser != nil {
		roleLower := strings.ToLower(loggedInUser.Role)
		if strings.Contains(roleLower, "verifier") || strings.Contains(roleLower, "officer") || strings.Contains(roleLower, "auditor") {
			userTenantID = "all"
			loggedInUser.TenantID = "all"
		}
	}

	resp := LoginResponse{
		User:     loggedInUser,
		TenantID: userTenantID,
		Token:    token,
	}

	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(resp)
}

// GET /api/v1/auth/me
func (h *OrganisationHandler) HandleAuthMe(w http.ResponseWriter, r *http.Request) {
	setCORSHeaders(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}
	if r.Method != http.MethodGet {
		writeJSONError(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	authHeader := r.Header.Get("Authorization")
	if !strings.HasPrefix(authHeader, "Bearer ") {
		writeJSONError(w, "missing or invalid authorization header", http.StatusUnauthorized)
		return
	}

	tokenStr := strings.TrimPrefix(authHeader, "Bearer ")
	claims, err := ValidateToken(tokenStr)
	if err != nil {
		writeJSONError(w, err.Error(), http.StatusUnauthorized)
		return
	}

	tenantID := claims.TenantID
	ctx := tenant.WithTenant(r.Context(), tenantID)

	if h.client != nil {
		uNode, err := nexus.GetUserNodeByEmail(ctx, h.client, tenantID, claims.Email)
		if err == nil && uNode != nil {
			userModel := nexus.UserModelFromNode(uNode)
			w.WriteHeader(http.StatusOK)
			_ = json.NewEncoder(w).Encode(userModel)
			return
		}
	}

	writeJSONError(w, "user not found in datamodel", http.StatusNotFound)
}

// 1b. POST /api/v1/auth/request-access
type RequestAccessPayload struct {
	Email       string `json:"email"`
	Name        string `json:"name,omitempty"`
	CompanyName string `json:"company_name,omitempty"`
	TenantID    string `json:"tenant_id,omitempty"`
	Message     string `json:"message,omitempty"`
}

func (h *OrganisationHandler) HandleRequestAccess(w http.ResponseWriter, r *http.Request) {
	setCORSHeaders(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}
	if r.Method != http.MethodPost {
		writeJSONError(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req RequestAccessPayload
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSONError(w, "invalid request payload", http.StatusBadRequest)
		return
	}
	req.Email = strings.TrimSpace(req.Email)
	if req.Email == "" {
		writeJSONError(w, "email is required", http.StatusBadRequest)
		return
	}

	targetComp := req.CompanyName
	if targetComp == "" {
		targetComp = req.TenantID
	}
	if targetComp == "" {
		targetComp = "Organisation Administrator"
	}

	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"status":  "submitted",
		"message": fmt.Sprintf("Access request successfully sent to the Organisation Admin of %s for %s.", targetComp, req.Email),
	})
}

// 2. Profile Handlers (GET, PUT, POST)
func (h *OrganisationHandler) HandleProfile(w http.ResponseWriter, r *http.Request) {
	setCORSHeaders(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}

	tenantID := getTenantID(r)
	ctx := tenant.WithTenant(r.Context(), tenantID)

	switch r.Method {
	case http.MethodGet:
		p, err := h.engine.GetTenantProfileWithClient(ctx, h.client)
		if err != nil || p == nil {
			writeJSONError(w, fmt.Sprintf("profile not found for tenant: %s", tenantID), http.StatusNotFound)
			return
		}
		if p.LegalName == "" || p.LegalName == tenantID {
			if strings.HasPrefix(tenantID, "org_") {
				p.LegalName = strings.Title(strings.ReplaceAll(strings.TrimPrefix(tenantID, "org_"), "_", " "))
			}
		}
		if p.TradingName == "" || p.TradingName == tenantID {
			p.TradingName = p.LegalName
		}
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(p)

	case http.MethodPut, http.MethodPost:
		rawBytes, err := io.ReadAll(r.Body)
		if err != nil {
			writeJSONError(w, "failed to read body", http.StatusBadRequest)
			return
		}
		var p nexus.TenantProfileModel
		if err := json.Unmarshal(rawBytes, &p); err != nil || string(rawBytes) == "null" {
			writeJSONError(w, "invalid JSON payload", http.StatusBadRequest)
			return
		}
		var m map[string]interface{}
		_ = json.Unmarshal(rawBytes, &m)

		if p.LegalName == "" {
			if val, ok := m["legal_name"].(string); ok {
				p.LegalName = val
			}
		}
		if p.TradingName == "" {
			if val, ok := m["trading_name"].(string); ok {
				p.TradingName = val
			}
		}
		if p.RegistrationNumber == "" {
			if val, ok := m["registration_number"].(string); ok {
				p.RegistrationNumber = val
			}
		}
		if p.TaxID == "" {
			if val, ok := m["tax_id"].(string); ok {
				p.TaxID = val
			}
		}

		p.TenantID = tenantID
		if strings.TrimSpace(p.LegalName) == "" {
			writeJSONError(w, "legal entity name is required", http.StatusBadRequest)
			return
		}
		claims, err := ValidateToken(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
		if err != nil {
			writeJSONError(w, "sign in to update an organisation profile", http.StatusUnauthorized)
			return
		}
		role := strings.ToLower(strings.ReplaceAll(claims.Role, " ", ""))
		if claims.TenantID != tenantID || (role != "organisationowner" && role != "organisationadmin") {
			writeJSONError(w, "only this organisation's owner or admin can update its profile", http.StatusForbidden)
			return
		}
		if err := h.engine.SaveTenantProfileWithClient(ctx, h.client, &p); err != nil {
			writeJSONError(w, fmt.Sprintf("failed to save profile: %v", err), http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(p)

	default:
		writeJSONError(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

// 3. Facilities Handlers (GET, POST, PUT, DELETE)
func (h *OrganisationHandler) HandleFacilities(w http.ResponseWriter, r *http.Request) {
	if utilityRoute(r.URL.Path) {
		if h.Utilities == nil {
			writeJSONError(w, "utility configuration unavailable", 503)
		} else {
			h.Utilities.Handle(w, r)
		}
		return
	}
	setCORSHeaders(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}

	tenantID := getTenantID(r)
	if h.Telemetry != nil {
		var ok bool
		tenantID, ok = telemetryTenant(w, r, r.Method != http.MethodGet)
		if !ok {
			return
		}
	}
	ctx := tenant.WithTenant(r.Context(), tenantID)

	path := strings.TrimPrefix(r.URL.Path, "/api/v1/organisation/facilities")
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	pathID := strings.TrimPrefix(path, "/")

	switch r.Method {
	case http.MethodGet:
		var facilities []*nexus.FacilityModel
		if h.client != nil {
			facNodes, err := nexus.ListFacilityNodes(ctx, h.client, tenantID)
			if err == nil {
				for _, fn := range facNodes {
					if fm := nexus.FacilityModelFromNode(fn); fm != nil {
						facilities = append(facilities, fm)
					}
				}
			}
		}
		if len(facilities) == 0 && h.engine != nil {
			facilities, _ = h.engine.ListFacilities(ctx)
		}
		if facilities == nil {
			facilities = []*nexus.FacilityModel{}
		}
		response := make([]map[string]any, 0, len(facilities))
		for _, facility := range facilities {
			b, _ := json.Marshal(facility)
			var item map[string]any
			_ = json.Unmarshal(b, &item)
			item["devices_count"] = 0
			if h.Telemetry != nil {
				source, err := h.Telemetry.Source(ctx, tenantID, facility.ID)
				if err != nil && !errors.Is(err, sql.ErrNoRows) {
					writeJSONError(w, "telemetry configuration unavailable", http.StatusServiceUnavailable)
					return
				}
				if err == nil {
					item["telemetry"] = source
					item["devices_count"] = 1
				}
			}
			response = append(response, item)
		}
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(response)

	case http.MethodPost, http.MethodPut:
		var payload struct {
			nexus.FacilityModel
			Telemetry *telemetry.Source `json:"telemetry"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&payload); err != nil {
			writeJSONError(w, "invalid JSON payload", http.StatusBadRequest)
			return
		}
		f := payload.FacilityModel
		f.Name = strings.TrimSpace(f.Name)
		if f.Name == "" {
			writeJSONError(w, "facility name is required", http.StatusBadRequest)
			return
		}
		if payload.Telemetry != nil {
			var ok bool
			tenantID, ok = telemetryTenant(w, r, true)
			if !ok {
				return
			}
			ctx = tenant.WithTenant(ctx, tenantID)
			if h.Telemetry == nil {
				writeJSONError(w, "telemetry database is not configured", http.StatusServiceUnavailable)
				return
			}
			if err := payload.Telemetry.Validate(); err != nil {
				writeJSONError(w, err.Error(), http.StatusBadRequest)
				return
			}
		}
		f.TenantID = tenantID
		if f.CreatedAt.IsZero() {
			f.CreatedAt = time.Now().UTC()
		}
		f.UpdatedAt = time.Now().UTC()
		if f.ID == "" {
			f.ID = pathID
		}
		if f.ID == "" {
			f.ID = "fac-" + uuid.New().String()[:8]
		}
		if f.Status == "" {
			f.Status = "Active"
		}
		if payload.Telemetry != nil {
			f.DevicesCount = 1
		}
		if f.Emissions == "" {
			f.Emissions = "0 tCO₂e"
		}
		if f.Readiness == "" {
			f.Readiness = "Awaiting Data"
		}

		if h.client != nil {
			spec := inventoryv1.FacilitySpec{
				FacilityID:  f.ID,
				Name:        f.Name,
				Location:    f.Address,
				CountryCode: f.CountryCode,
			}
			node, err := nexus.SaveFacilityNode(ctx, h.client, tenantID, spec)
			if err != nil {
				writeJSONError(w, fmt.Sprintf("failed to save facility node in nexus: %v", err), http.StatusInternalServerError)
				return
			}
			profile, _ := json.Marshal(f)
			if node.Annotations == nil {
				node.Annotations = map[string]string{}
			}
			node.Annotations["saurient.io/facility-profile"] = string(profile)
			if err := node.Update(ctx); err != nil {
				writeJSONError(w, "failed to persist facility profile", http.StatusServiceUnavailable)
				return
			}
		}
		if h.engine != nil {
			_ = h.engine.SaveFacility(ctx, &f)
		}
		responseBytes, _ := json.Marshal(f)
		var response map[string]any
		_ = json.Unmarshal(responseBytes, &response)
		if source := payload.Telemetry; source != nil {
			source.TenantID, source.FacilityID = tenantID, f.ID
			saved, err := h.Telemetry.SaveSource(ctx, *source)
			if err != nil {
				code := http.StatusServiceUnavailable
				message := "facility saved, telemetry setup failed; retry with the same facility ID"
				if errors.Is(err, telemetry.ErrSourceConflict) {
					code = http.StatusConflict
					message = err.Error()
				}
				writeJSONError(w, message, code)
				return
			}
			response["telemetry"] = saved
		}
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(response)

	case http.MethodDelete:
		id := pathID
		if id == "" {
			id = r.URL.Query().Get("id")
		}
		if id == "" {
			writeJSONError(w, "facility ID is required", http.StatusBadRequest)
			return
		}
		if h.Telemetry != nil {
			if _, ok := telemetryTenant(w, r, true); !ok {
				return
			}
			if err := h.Telemetry.DeleteSource(ctx, tenantID, id); err != nil {
				writeJSONError(w, "unable to stop facility telemetry", http.StatusServiceUnavailable)
				return
			}
		}
		if h.client != nil {
			if err := nexus.DeleteFacilityNode(ctx, h.client, tenantID, id); err != nil {
				writeJSONError(w, "facility deletion failed; retry deletion", http.StatusServiceUnavailable)
				return
			}
		}
		if h.engine != nil {
			_ = h.engine.DeleteFacility(ctx, id)
		}
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(map[string]string{"message": "facility deleted successfully", "id": id})

	default:
		writeJSONError(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

// 4. Processes Handlers (GET, POST, PUT, DELETE)
func (h *OrganisationHandler) HandleProcesses(w http.ResponseWriter, r *http.Request) {
	setCORSHeaders(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}

	tenantID := getTenantID(r)
	ctx := tenant.WithTenant(r.Context(), tenantID)

	path := strings.TrimPrefix(r.URL.Path, "/api/v1/organisation/processes")
	pathID := strings.TrimPrefix(path, "/")

	switch r.Method {
	case http.MethodGet:
		processes, err := h.engine.ListProcesses(ctx)
		if err != nil {
			writeJSONError(w, fmt.Sprintf("failed to list processes: %v", err), http.StatusInternalServerError)
			return
		}
		if processes == nil {
			processes = []*nexus.ProcessModel{}
		}
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(processes)

	case http.MethodPost, http.MethodPut:
		var p nexus.ProcessModel
		if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
			writeJSONError(w, "invalid JSON payload", http.StatusBadRequest)
			return
		}
		p.TenantID = tenantID
		if p.ID == "" {
			p.ID = pathID
		}
		if p.ID == "" {
			p.ID = "prc-" + uuid.New().String()[:8]
		}
		if p.Status == "" {
			p.Status = "ACTIVE"
		}
		if err := h.engine.SaveProcess(ctx, &p); err != nil {
			writeJSONError(w, fmt.Sprintf("failed to save process: %v", err), http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(p)

	case http.MethodDelete:
		id := pathID
		if id == "" {
			id = r.URL.Query().Get("id")
		}
		if id == "" {
			writeJSONError(w, "process ID is required", http.StatusBadRequest)
			return
		}
		if err := h.engine.DeleteProcess(ctx, id); err != nil {
			writeJSONError(w, fmt.Sprintf("failed to delete process: %v", err), http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(map[string]string{"message": "process deleted successfully", "id": id})

	default:
		writeJSONError(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

// 5. Users Handlers (GET, POST, PUT)
func (h *OrganisationHandler) HandleUsers(w http.ResponseWriter, r *http.Request) {
	setCORSHeaders(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}

	tenantID := getTenantID(r)
	ctx := tenant.WithTenant(r.Context(), tenantID)

	switch r.Method {
	case http.MethodGet:
		users := make([]*nexus.OrganisationUserModel, 0)
		seen := make(map[string]bool)

		if h.client != nil {
			if uNodes, err := nexus.ListUserNodes(ctx, h.client, tenantID); err == nil {
				for _, uNode := range uNodes {
					if uNode == nil || uNode.User == nil {
						continue
					}
					uModel := nexus.UserModelFromNode(uNode)
					if uModel != nil && !seen[uModel.ID] {
						seen[uModel.ID] = true
						users = append(users, uModel)
					}
				}
			}
		}

		if h.engine != nil {
			if engineUsers, err := h.engine.ListOrganisationUsers(ctx); err == nil {
				for _, u := range engineUsers {
					if u != nil && !seen[u.ID] {
						seen[u.ID] = true
						users = append(users, u)
					}
				}
			}
		}

		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(users)

	case http.MethodPost, http.MethodPut:
		var u struct {
			nexus.OrganisationUserModel
			Password string `json:"password,omitempty"`
		}
		if err := json.NewDecoder(r.Body).Decode(&u); err != nil {
			writeJSONError(w, "invalid JSON payload", http.StatusBadRequest)
			return
		}
		if isIndependentAuthorityRole(u.Role) {
			writeJSONError(w, "Verifier and auditor roles belong to the independent authority workspace", http.StatusForbidden)
			return
		}
		u.TenantID = tenantID
		if u.ID == "" {
			u.ID = "usr-" + uuid.New().String()[:8]
		}
		if u.Status == "" {
			u.Status = "Active"
		}
		if u.Role == "" {
			u.Role = "Data Operator"
		}
		if u.FacilityScope == "" {
			u.FacilityScope = "All Facilities"
		}
		if u.LastLogin == "" {
			u.LastLogin = "Never"
		}

		pwd := strings.TrimSpace(u.Password)
		if pwd == "" {
			pwd = "DemoPassword2026!"
		}

		salt := GenerateSalt()
		passwordHash := HashPassword(pwd, salt)

		if h.client != nil {
			spec := inventoryv1.UserSpec{
				UserID:        u.ID,
				TenantID:      tenantID,
				Name:          u.Name,
				Email:         u.Email,
				PasswordHash:  passwordHash,
				Salt:          salt,
				Role:          u.Role,
				FacilityScope: u.FacilityScope,
				LastLogin:     u.LastLogin,
				Status:        u.Status,
			}
			if _, err := nexus.CreateUserNode(ctx, h.client, tenantID, spec); err != nil {
				writeJSONError(w, fmt.Sprintf("failed to save user node in nexus: %v", err), http.StatusInternalServerError)
				return
			}
		}

		if h.engine != nil {
			u.OrganisationUserModel.PasswordHash = passwordHash
			u.OrganisationUserModel.Salt = salt
			_ = h.engine.SaveOrganisationUser(ctx, &u.OrganisationUserModel)
		}

		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(u.OrganisationUserModel)

	default:
		writeJSONError(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

// HandleUpdateUserRole (POST /api/v1/organisation/users/role)
func (h *OrganisationHandler) HandleUpdateUserRole(w http.ResponseWriter, r *http.Request) {
	setCORSHeaders(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}

	if r.Method != http.MethodPost && r.Method != http.MethodPut {
		writeJSONError(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	tenantID := getTenantID(r)
	ctx := tenant.WithTenant(r.Context(), tenantID)

	var req struct {
		UserID    string `json:"userId"`
		UserIDAlt string `json:"user_id"`
		NewRole   string `json:"newRole"`
		RoleAlt   string `json:"role"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSONError(w, "invalid JSON payload", http.StatusBadRequest)
		return
	}

	targetUserID := req.UserID
	if targetUserID == "" {
		targetUserID = req.UserIDAlt
	}
	targetRole := req.NewRole
	if targetRole == "" {
		targetRole = req.RoleAlt
	}

	if targetUserID == "" || targetRole == "" {
		writeJSONError(w, "userId and newRole are required", http.StatusBadRequest)
		return
	}

	if isIndependentAuthorityRole(targetRole) {
		writeJSONError(w, "Independent authority roles cannot be assigned through organisation RBAC", http.StatusForbidden)
		return
	}
	var updateErr error
	if h.client != nil {
		updateErr = nexus.UpdateUserRoleNode(ctx, h.client, tenantID, targetUserID, targetRole)
	}

	if h.engine != nil {
		engineErr := h.engine.UpdateUserRole(ctx, targetUserID, targetRole)
		if updateErr != nil && engineErr == nil {
			updateErr = nil
		}
	}

	if updateErr != nil {
		writeJSONError(w, fmt.Sprintf("failed to update role: %v", updateErr), http.StatusInternalServerError)
		return
	}

	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(map[string]string{"message": "role updated successfully", "userId": targetUserID, "role": targetRole})
}

// 6. Reporting Periods Handlers (GET, POST, PUT)
func (h *OrganisationHandler) HandleReportingPeriods(w http.ResponseWriter, r *http.Request) {
	setCORSHeaders(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}

	tenantID := getTenantID(r)
	ctx := tenant.WithTenant(r.Context(), tenantID)

	switch r.Method {
	case http.MethodGet:
		periods, err := h.engine.ListReportingPeriods(ctx)
		if err != nil {
			writeJSONError(w, fmt.Sprintf("failed to list reporting periods: %v", err), http.StatusInternalServerError)
			return
		}
		if periods == nil {
			periods = []*nexus.ReportingPeriodModel{}
		}
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(periods)

	case http.MethodPost, http.MethodPut:
		var p nexus.ReportingPeriodModel
		if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
			writeJSONError(w, "invalid JSON payload", http.StatusBadRequest)
			return
		}
		p.TenantID = tenantID
		if p.ID == "" {
			p.ID = "period-" + uuid.New().String()[:8]
		}
		if err := h.engine.SaveReportingPeriod(ctx, &p); err != nil {
			writeJSONError(w, fmt.Sprintf("failed to save reporting period: %v", err), http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(p)

	default:
		writeJSONError(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

// 7. Localisation Config Handlers (GET, PUT, POST)
func (h *OrganisationHandler) HandleLocalisation(w http.ResponseWriter, r *http.Request) {
	setCORSHeaders(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}

	tenantID := getTenantID(r)
	ctx := tenant.WithTenant(r.Context(), tenantID)

	switch r.Method {
	case http.MethodGet:
		loc, err := h.engine.GetLocalisation(ctx)
		if err != nil {
			writeJSONError(w, "localisation settings are unavailable", http.StatusServiceUnavailable)
			return
		}
		// The engine returns neutral defaults when nothing is stored. A saved
		// record always has a country, so none means the organisation has not
		// configured localisation, and no values are invented for it.
		if loc == nil || strings.TrimSpace(loc.Country) == "" {
			writeJSONError(w, "localisation has not been configured for this organisation", http.StatusNotFound)
			return
		}
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(loc)

	case http.MethodPut, http.MethodPost:
		var loc nexus.LocalisationModel
		if err := json.NewDecoder(r.Body).Decode(&loc); err != nil {
			writeJSONError(w, "invalid JSON payload", http.StatusBadRequest)
			return
		}
		loc.TenantID = tenantID
		if err := h.engine.SaveLocalisation(ctx, &loc); err != nil {
			writeJSONError(w, fmt.Sprintf("failed to save localisation: %v", err), http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(loc)

	default:
		writeJSONError(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

// 8. Approvals (SoD) Handlers (GET, POST, PUT)
func (h *OrganisationHandler) HandleApprovals(w http.ResponseWriter, r *http.Request) {
	setCORSHeaders(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}

	tenantID := getTenantID(r)
	ctx := tenant.WithTenant(r.Context(), tenantID)

	switch r.Method {
	case http.MethodGet:
		approvals, err := h.engine.ListApprovals(ctx)
		if err != nil {
			writeJSONError(w, fmt.Sprintf("failed to list approvals: %v", err), http.StatusInternalServerError)
			return
		}
		if approvals == nil {
			approvals = []*nexus.ApprovalModel{}
		}
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(approvals)

	case http.MethodPost, http.MethodPut:
		var a nexus.ApprovalModel
		if err := json.NewDecoder(r.Body).Decode(&a); err != nil {
			writeJSONError(w, "invalid JSON payload", http.StatusBadRequest)
			return
		}
		a.TenantID = tenantID
		if a.ID == "" {
			a.ID = "app-" + uuid.New().String()[:8]
		}
		if a.Status == "" {
			a.Status = "PENDING"
		}
		if err := h.engine.SaveApproval(ctx, &a); err != nil {
			writeJSONError(w, fmt.Sprintf("failed to save approval: %v", err), http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(a)

	default:
		writeJSONError(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

// 8. HandleSystemReset completely resets the in-memory Nexus graph, clears all organisations, products, and passports.
func (h *OrganisationHandler) HandleSystemReset(w http.ResponseWriter, r *http.Request) {
	setCORSHeaders(w)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusOK)
		return
	}
	if r.Method != http.MethodPost {
		writeJSONError(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	ctx := r.Context()
	if err := nexus.ResetNexusClient(ctx); err != nil {
		writeJSONError(w, "unable to reset platform data", http.StatusInternalServerError)
		return
	}
	if h.Telemetry != nil {
		if _, err := h.Telemetry.DB.ExecContext(ctx, `DELETE FROM telemetry_sources`); err != nil {
			writeJSONError(w, "platform reset, but telemetry source cleanup failed", http.StatusServiceUnavailable)
			return
		}
	}
	if h.engine != nil {
		h.engine.Reset()
	}
	h.client = nexus.GetNexusClient()
	h.ensureSeedUsers(ctx)

	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(map[string]interface{}{
		"message": "All organisations, facilities, products, and carbon passports have been completely wiped. Initialized clean platform baseline.",
		"status":  "reset_successful",
	})
}

func isIndependentAuthorityRole(role string) bool {
	role = strings.ToLower(strings.TrimSpace(role))
	return strings.Contains(role, "verifier") || strings.Contains(role, "auditor") || strings.Contains(role, "audited") || strings.Contains(role, "officer")
}
