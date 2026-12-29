import type { ProductCreateRequest, ProductCreateResponse, RichDigitalPassport, RulebookCreateRequest, RulebookItem } from '../types';

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');
export const DEFAULT_TENANT_ID = '';

export interface ApiFetchResult<T> {
  data: T;
  isLive: boolean;
  endpoint: string;
  status: number;
  responseTimeMs: number;
  error?: string;
}

export async function getAllRulesWithMeta(tenantId?: string): Promise<ApiFetchResult<RulebookItem[]>> {
  const tid = tenantId || getActiveTenantId();
  const endpoint = `${API_BASE_URL}/rules`;
  const startTime = performance.now();
  try {
    const res = await fetch(endpoint, {
      headers: {
        'X-Tenant-ID': tid,
      },
    });
    const responseTimeMs = Math.round(performance.now() - startTime);

    if (res.ok) {
      const data = await res.json();
      const rulesList = Array.isArray(data) ? data : [];
      return {
        data: rulesList,
        isLive: true,
        endpoint,
        status: res.status,
        responseTimeMs,
      };
    } else {
      return {
        data: [],
        isLive: false,
        endpoint,
        status: res.status,
        responseTimeMs,
        error: `HTTP ${res.status}`,
      };
    }
  } catch (err: any) {
    const responseTimeMs = Math.round(performance.now() - startTime);
    return {
      data: [],
      isLive: false,
      endpoint,
      status: 0,
      responseTimeMs,
      error: err.message || 'Network unreachable',
    };
  }
}

export async function getAllRules(tenantId?: string): Promise<RulebookItem[]> {
  const res = await getAllRulesWithMeta(tenantId);
  return res.data;
}

export async function createRulebook(req: RulebookCreateRequest, tenantId?: string): Promise<any> {
  const tid = tenantId || req.tenant_id || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/rules`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tid,
    },
    body: JSON.stringify(req),
  });
  if (!res.ok) {
    throw new Error(`HTTP error ${res.status}`);
  }
  return await res.json();
}

export async function createProduct(req: ProductCreateRequest): Promise<ProductCreateResponse> {
  let resp: ProductCreateResponse;
  const tid = req.tenant_id || getActiveTenantId();
  const enrichedReq = { ...req, tenant_id: tid };
  try {
    const res = await fetch(`${API_BASE_URL}/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Tenant-ID': tid,
      },
      body: JSON.stringify(enrichedReq),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || `HTTP error ${res.status}`);
    }
    resp = await res.json();
    return resp;
  } catch (err) {
    throw err;
  }
}

export async function getAllPassportsWithMeta(tenantId?: string): Promise<ApiFetchResult<RichDigitalPassport[]>> {
  const tid = tenantId || getActiveTenantId();
  const role = typeof window !== 'undefined' ? (localStorage.getItem('saurient_user_role') || localStorage.getItem('auth_role') || '') : '';
  const isVerifier = role.toLowerCase().includes('verifier');
  const effectiveTenant = (isVerifier || tid.includes('verifier') || tid === 'public') ? 'all' : tid;
  const endpoint = `${API_BASE_URL}/passports`;
  const startTime = performance.now();

  try {
    const res = await fetch(endpoint, {
      headers: {
        'X-Tenant-ID': effectiveTenant,
        'X-User-Role': role,
      },
    });
    const responseTimeMs = Math.round(performance.now() - startTime);

    if (res.ok) {
      const data = await res.json();
      const passportsList = Array.isArray(data) ? data : [];

      return {
        data: passportsList,
        isLive: true,
        endpoint,
        status: res.status,
        responseTimeMs,
      };
    } else {
      return {
        data: [],
        isLive: false,
        endpoint,
        status: res.status,
        responseTimeMs,
        error: `HTTP ${res.status}`,
      };
    }
  } catch (err: any) {
    const responseTimeMs = Math.round(performance.now() - startTime);
    return {
      data: [],
      isLive: false,
      endpoint,
      status: 0,
      responseTimeMs,
      error: err.message || 'Network unreachable',
    };
  }
}

export async function getAllPassports(tenantId?: string): Promise<RichDigitalPassport[]> {
  const tid = tenantId || getActiveTenantId();
  const res = await getAllPassportsWithMeta(tid);
  return res.data;
}

export async function getPassportWithMeta(passportId: string, tenantId?: string): Promise<ApiFetchResult<RichDigitalPassport | null>> {
  const tid = tenantId || getActiveTenantId();
  const role = typeof window !== 'undefined' ? (localStorage.getItem('saurient_user_role') || localStorage.getItem('auth_role') || '') : '';
  const isVerifier = role.toLowerCase().includes('verifier');
  const effectiveTenant = (isVerifier || tid.includes('verifier') || tid === 'public') ? 'all' : tid;
  const endpoint = `${API_BASE_URL}/passports/${passportId}`;
  const startTime = performance.now();
  try {
    const res = await fetch(endpoint, {
      headers: {
        'X-Tenant-ID': effectiveTenant,
        'X-User-Role': role,
      },
    });
    const responseTimeMs = Math.round(performance.now() - startTime);

    if (res.ok) {
      const data: RichDigitalPassport = await res.json();
      return {
        data,
        isLive: true,
        endpoint,
        status: res.status,
        responseTimeMs,
      };
    } else {
      const errText = await res.text();
      return {
        data: null,
        isLive: false,
        endpoint,
        status: res.status,
        responseTimeMs,
        error: `HTTP ${res.status}: ${errText}`,
      };
    }
  } catch (err: any) {
    const responseTimeMs = Math.round(performance.now() - startTime);
    return {
      data: null,
      isLive: false,
      endpoint,
      status: 0,
      responseTimeMs,
      error: err.message || 'Network unreachable',
    };
  }
}

export async function getPassport(passportId: string, tenantId?: string): Promise<RichDigitalPassport | null> {
  const tid = tenantId || getActiveTenantId();
  const result = await getPassportWithMeta(passportId, tid);
  return result.data;
}

export async function submitPassportForVerification(passportId: string, submittedBy = 'Company Operator', notes = '', tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/passports/${passportId}/submit`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tid,
      'X-User-Role': localStorage.getItem('saurient_user_role') || 'Company Operator',
      'X-User-Email': localStorage.getItem('saurient_user_email') || submittedBy,
    },
    body: JSON.stringify({ submitted_by: submittedBy, notes }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Failed to submit passport: ${res.status}`);
  }
  return await res.json();
}

export async function requestPassportCorrections(passportId: string, verifierName = 'Sarah Jenkins (Lead Verifier)', findingTitle = 'Material Finding', description = '', tenantId = 'all') {
  const res = await fetch(`${API_BASE_URL}/passports/${passportId}/request-corrections`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tenantId,
      'X-User-Role': localStorage.getItem('saurient_user_role') || 'Verifier',
      'X-User-Email': localStorage.getItem('saurient_user_email') || 'auditor@bureau-veritas.com',
    },
    body: JSON.stringify({
      verifier_name: verifierName,
      finding_title: findingTitle,
      finding_description: description,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Failed to request corrections: ${res.status}`);
  }
  return await res.json();
}

export async function verifyPassport(
  passportId: string,
  verifierNameOrOptions: string | { verifier_name?: string; verifierName?: string; agency_name?: string; agencyName?: string; opinion?: string; notes?: string; verifier_statement?: string; tenantId?: string; tenant_id?: string } = 'Sarah Jenkins (Lead Verifier)',
  agencyName = 'Bureau Veritas UK Ltd (Accreditation #NAB-8820)',
  opinion = 'Verified Without Qualification',
  tenantId = 'all'
) {
  let vName = 'Sarah Jenkins (Lead Verifier)';
  let aName = agencyName;
  let op = opinion;
  let tId = tenantId || 'all';

  if (typeof verifierNameOrOptions === 'object' && verifierNameOrOptions !== null) {
    vName = verifierNameOrOptions.verifierName || verifierNameOrOptions.verifier_name || vName;
    aName = verifierNameOrOptions.agencyName || verifierNameOrOptions.agency_name || aName;
    op = verifierNameOrOptions.opinion || verifierNameOrOptions.verifier_statement || op;
    tId = verifierNameOrOptions.tenantId || verifierNameOrOptions.tenant_id || tId;
  } else if (typeof verifierNameOrOptions === 'string' && verifierNameOrOptions.trim() !== '') {
    vName = verifierNameOrOptions;
  }

  const userRole = localStorage.getItem('saurient_user_role') || 'Verifier';
  const res = await fetch(`${API_BASE_URL}/passports/${passportId}/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tId,
      'X-User-Role': userRole,
      'X-User-Email': localStorage.getItem('saurient_user_email') || 'auditor@bureau-veritas.com',
    },
    body: JSON.stringify({
      verifier_name: vName,
      agency_name: aName,
      assurance_level: 'Reasonable Assurance',
      opinion: op,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Failed to verify passport: ${res.status}`);
  }
  return await res.json();
}

export async function deletePassport(passportId: string, tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/passports/${passportId}`, {
    method: 'DELETE',
    headers: {
      'X-Tenant-ID': tid,
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Failed to delete passport: ${res.status}`);
  }
  return await res.json();
}

export async function signAndIssuePassport(passportId: string, signerName = 'Santosh Samudrala', signerRole = 'Chief Sustainability Officer', keyId = '0xKEY-ORATOR-PROD-SECURE-ED25519-88492', tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/passports/${passportId}/sign`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tid,
      'X-User-Role': localStorage.getItem('saurient_user_role') || 'Passport Officer',
      'X-User-Email': localStorage.getItem('saurient_user_email') || 'officer@saurient.com',
    },
    body: JSON.stringify({
      signer_name: signerName,
      signer_role: signerRole,
      key_id: keyId,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Failed to sign passport: ${res.status}`);
  }
  return await res.json();
}

export async function submitPassportToAgency(passportId: string, agencyName = 'EU CBAM Transitional Registry & National Competent Authority', declarantId = 'DEC-EU-2026-901', tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/passports/${passportId}/submit-agency`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tid,
      'X-User-Role': localStorage.getItem('saurient_user_role') || 'Passport Officer',
      'X-User-Email': localStorage.getItem('saurient_user_email') || 'officer@saurient.com',
    },
    body: JSON.stringify({
      agency_name: agencyName,
      declarant_id: declarantId,
    }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Failed to submit to agency: ${res.status}`);
  }
  return await res.json();
}

export interface MrvSubmitPackagePayload {
  engagement_id?: string;
  passport_id?: string;
  batch_id?: string;
  facility?: string;
  submitted_by?: string;
  notes?: string;
  dataset_hash?: string;
  tenant_id?: string;
}

export async function submitMrvVerificationPackage(payload: MrvSubmitPackagePayload, tenantId?: string) {
  const userRole = localStorage.getItem('saurient_user_role') || 'Company Operator';
  const userEmail = localStorage.getItem('saurient_user_email') || payload.submitted_by || 'operator@company.com';
  const activeTid = getActiveTenantId();
  const tid = payload.tenant_id || tenantId || (activeTid !== 'all' ? activeTid : '');
  const res = await fetch(`${API_BASE_URL}/mrv/readiness/submit`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tid,
      'X-User-Role': userRole,
      'X-User-Email': userEmail,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Failed to submit verification package: ${res.status}`);
  }
  return await res.json();
}

export async function freezeMrvDataset(payload: { engagement_id?: string; passport_id?: string; batch_id?: string; reason?: string; frozen_by?: string; tenant_id?: string }, tenantId?: string) {
  const userRole = localStorage.getItem('saurient_user_role') || 'Company Operator';
  const userEmail = localStorage.getItem('saurient_user_email') || payload.frozen_by || 'operator@company.com';
  const activeTid = getActiveTenantId();
  const tid = payload.tenant_id || tenantId || (activeTid !== 'all' ? activeTid : '');
  const res = await fetch(`${API_BASE_URL}/mrv/freeze`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tid,
      'X-User-Role': userRole,
      'X-User-Email': userEmail,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `Failed to freeze dataset: ${res.status}`);
  }
  return await res.json();
}

export async function getProductStatus(productName: string, namespace = 'default') {
  const endpoint = `${API_BASE_URL}/products/${productName}?namespace=${namespace}`;
  try {
    const res = await fetch(endpoint);
    if (!res.ok) throw new Error(`HTTP error ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn(`Fetch product status for ${productName} failed:`, err);
    return null;
  }
}

export async function getNexusCarbonPassports() {
  const endpoint = `${API_BASE_URL}/nexus/carbon-passports`;
  try {
    const res = await fetch(endpoint);
    if (!res.ok) throw new Error(`HTTP error ${res.status}`);
    return await res.json();
  } catch (err) {
    console.warn(`Fetch nexus carbon passports failed:`, err);
    return null;
  }
}

// Authentication & Organisation REST API Client Functions

export interface AuthUser {
  id: string;
  tenant_id: string;
  name: string;
  email: string;
  role: string;
  facilityScope?: string;
  lastLogin?: string;
  status: string;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
  expires_in?: number;
}

export interface LoginErrorDetails {
  error: string;
  reason?: 'user_not_found' | 'company_not_registered' | 'invalid_password' | string;
  company_registered?: boolean;
  company_name?: string;
  tenant_id?: string;
  domain?: string;
  message?: string;
}

export class AuthError extends Error {
  status: number;
  reason?: string;
  companyRegistered?: boolean;
  companyName?: string;
  tenantId?: string;
  domain?: string;

  constructor(message: string, status: number, details?: Partial<LoginErrorDetails>) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.reason = details?.reason;
    this.companyRegistered = details?.company_registered;
    this.companyName = details?.company_name;
    this.tenantId = details?.tenant_id;
    this.domain = details?.domain;
  }
}

export async function loginUser(email: string, password: string, tenantId?: string): Promise<AuthResponse> {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tid,
    },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new AuthError(
      errorBody.message || errorBody.error || `Authentication failed (${res.status})`,
      res.status,
      errorBody
    );
  }
  return await res.json();
}

export async function registerUser(payload: {
  tenant_id?: string;
  name: string;
  email: string;
  password: string;
  role: string;
  facility_scope?: string;
}): Promise<AuthResponse> {
  const res = await fetch(`${API_BASE_URL}/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': payload.tenant_id || DEFAULT_TENANT_ID,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(errorBody.error || `Registration failed (${res.status})`);
  }
  return await res.json();
}

export interface OrganisationRegistrationResponse extends AuthResponse {
  tenant_id: string;
  profile: Record<string, unknown> & { tenant_id: string };
}

export async function registerOrganisation(payload: {
  profile: Record<string, unknown>;
  owner: { name: string; email: string; password: string };
  declarations: { organisationDetails: boolean; dataAccuracy: boolean };
}): Promise<OrganisationRegistrationResponse> {
  const res = await fetch(`${API_BASE_URL}/organisation/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(errorBody.error || `Registration failed (${res.status})`);
  }
  const response = await res.json();
  if (!response.token || !response.user || !response.tenant_id ||
      response.user.tenant_id !== response.tenant_id || response.profile?.tenant_id !== response.tenant_id ||
      response.user.role !== 'Organisation Owner' || response.user.email?.toLowerCase() !== payload.owner.email.toLowerCase() ||
      !response.user.id || response.profile.status !== 'Pending Verification') {
    throw new Error('Registration could not be confirmed. Please contact support before retrying.');
  }
  return response;
}

export async function getCurrentUser(): Promise<AuthUser> {
  const token = localStorage.getItem('saurient_auth_token');
  const res = await fetch(`${API_BASE_URL}/auth/me`, {
    headers: {
      'Authorization': token ? `Bearer ${token}` : '',
      'X-Tenant-ID': localStorage.getItem('saurient_tenant_id') || DEFAULT_TENANT_ID,
    },
  });
  if (!res.ok) {
    if (res.status === 401) {
      localStorage.removeItem('saurient_auth_token');
      localStorage.removeItem('saurient_user_role');
      localStorage.removeItem('auth_role');
      localStorage.removeItem('saurient_user_email');
      localStorage.removeItem('saurient_user_id');
      if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login') && !window.location.pathname.startsWith('/registration')) {
        window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search)}`;
      }
    }
    const errorBody = await res.json().catch(() => ({}));
    throw new Error(errorBody.error || `Failed to fetch current user (${res.status})`);
  }
  return await res.json();
}

export async function getOrgProfile(tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/organisation/profile`, {
    headers: { 'X-Tenant-ID': tid },
  });
  if (!res.ok) throw new Error(`HTTP error ${res.status}`);
  return await res.json();
}

export async function saveOrgProfile(profile: any, tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/organisation/profile`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tid,
      'Authorization': `Bearer ${localStorage.getItem('saurient_auth_token') || ''}`,
    },
    body: JSON.stringify(profile),
  });
  if (!res.ok) throw new Error(`HTTP error ${res.status}`);
  return await res.json();
}

export async function getOrgFacilities(tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/organisation/facilities`, {
    headers: { 'X-Tenant-ID': tid, Authorization: `Bearer ${localStorage.getItem('saurient_auth_token') || ''}` },
  });
  if (!res.ok) throw new Error(`HTTP error ${res.status}`);
  return (await res.json()).map(normalizeFacility);
}

function normalizeFacility(f: any) {
  return { ...f, countryCode: f.country_code, processesCount: f.processes_count,
    devicesCount: f.telemetry ? 1 : 0, dataCompleteness: f.data_completeness,
    productionCapacity: f.production_capacity, operatingHours: f.operating_hours,
    energySources: f.energy_sources, emissionSources: f.emission_sources, processTree: f.process_tree };
}

export async function saveOrgFacility(facility: any, tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/organisation/facilities`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tid,
      Authorization: `Bearer ${localStorage.getItem('saurient_auth_token') || ''}`,
    },
    body: JSON.stringify({ ...facility, country_code: facility.countryCode,
      processes_count: facility.processesCount, devices_count: facility.devicesCount,
      data_completeness: facility.dataCompleteness, process_tree: facility.processTree }),
  });
  if (!res.ok) { const error = await res.json().catch(() => ({})); throw new Error(error.error || `HTTP error ${res.status}`); }
  return normalizeFacility(await res.json());
}

export async function deleteOrgFacility(id: string, tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/organisation/facilities/${id}`, {
    method: 'DELETE',
    headers: { 'X-Tenant-ID': tid, Authorization: `Bearer ${localStorage.getItem('saurient_auth_token') || ''}` },
  });
  if (!res.ok) throw new Error(`HTTP error ${res.status}`);
  return await res.json();
}

export async function getOrgProcesses(tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/organisation/processes`, {
    headers: { 'X-Tenant-ID': tid },
  });
  if (!res.ok) throw new Error(`HTTP error ${res.status}`);
  return await res.json();
}

export async function saveOrgProcess(process: any, tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/organisation/processes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tid,
    },
    body: JSON.stringify(process),
  });
  if (!res.ok) throw new Error(`HTTP error ${res.status}`);
  return await res.json();
}

export async function deleteOrgProcess(id: string, tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/organisation/processes/${id}`, {
    method: 'DELETE',
    headers: { 'X-Tenant-ID': tid },
  });
  if (!res.ok) throw new Error(`HTTP error ${res.status}`);
  return await res.json();
}

export function getActiveTenantId(): string {
  if (typeof window !== 'undefined' && window.localStorage) {
    const role = (localStorage.getItem('saurient_user_role') || localStorage.getItem('auth_role') || '').toLowerCase();
    // Verifier and Passport Officer are independent authorities across all organisations
    if (role.includes('verifier') || role.includes('officer') || role.includes('auditor')) {
      return 'all';
    }
    const t = localStorage.getItem('saurient_tenant_id');
    if (t && t !== 'all' && t !== 'public' && t !== 'tenant-verifier-agency') {
      return t;
    }
    const regStr = localStorage.getItem('saurient_registered_company');
    if (regStr) {
      try {
        const parsed = JSON.parse(regStr);
        if (parsed.tenantId && parsed.tenantId !== 'all' && parsed.tenantId !== 'public' && parsed.tenantId !== 'tenant-verifier-agency') {
          return parsed.tenantId;
        }
      } catch (e) {}
    }
  }
  return '';
}

export async function getOrgUsers(tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/organisation/users`, {
    headers: { 'X-Tenant-ID': tid },
  });
  if (!res.ok) throw new Error(`HTTP error ${res.status}`);
  return await res.json();
}

export async function saveOrgUser(user: any, tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/organisation/users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tid,
    },
    body: JSON.stringify(user),
  });
  if (!res.ok) throw new Error(`HTTP error ${res.status}`);
  return await res.json();
}

export async function updateOrgUserRole(userId: string, role: string, tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/organisation/users/role`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tid,
    },
    body: JSON.stringify({ userId, newRole: role, user_id: userId, role }),
  });
  if (!res.ok) throw new Error(`HTTP error ${res.status}`);
  return await res.json();
}

export async function getOrgReportingPeriods(tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/organisation/reporting-periods`, {
    headers: { 'X-Tenant-ID': tid },
  });
  if (!res.ok) throw new Error(`HTTP error ${res.status}`);
  return await res.json();
}

export async function saveOrgReportingPeriod(period: any, tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/organisation/reporting-periods`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tid,
    },
    body: JSON.stringify(period),
  });
  if (!res.ok) throw new Error(`HTTP error ${res.status}`);
  return await res.json();
}

export async function getOrgLocalisation(tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/organisation/localisation`, {
    headers: { 'X-Tenant-ID': tid },
  });
  if (!res.ok) throw new Error(`HTTP error ${res.status}`);
  return await res.json();
}

export async function saveOrgLocalisation(loc: any, tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/organisation/localisation`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tid,
    },
    body: JSON.stringify(loc),
  });
  if (!res.ok) throw new Error(`HTTP error ${res.status}`);
  return await res.json();
}

export async function getOrgApprovals(tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/organisation/approvals`, {
    headers: { 'X-Tenant-ID': tid },
  });
  if (!res.ok) throw new Error(`HTTP error ${res.status}`);
  return await res.json();
}

export async function saveOrgApproval(approval: any, tenantId?: string) {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/organisation/approvals`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tid,
    },
    body: JSON.stringify(approval),
  });
  if (!res.ok) throw new Error(`HTTP error ${res.status}`);
  return await res.json();
}

export interface LineageNodeData {
  node_id: string;
  node_type: string;
  reference_id: string;
  label: string;
  properties: Record<string, any>;
  created_at?: string;
}

export interface LineageEdgeData {
  edge_id: string;
  parent_node_id: string;
  child_node_id: string;
  edge_type: string;
}

export interface LineageDAGData {
  passport_id: string;
  nodes: LineageNodeData[];
  edges: LineageEdgeData[];
}

export interface InputCorrectionReq {
  input_node_id: string;
  new_value: number;
  unit: string;
  reason: string;
  user_ref: string;
}

export interface InputCorrectionRes {
  correction_id: string;
  input_node_id: string;
  old_value: number;
  new_value: number;
  original_calc_version: string;
  original_intensity_kg_co2e: number;
  new_calc_version: string;
  new_intensity_kg_co2e: number;
  original_passport_id: string;
  original_passport_frozen: boolean;
  original_passport_hash: string;
  new_draft_passport_id: string;
  affected_nodes: LineageNodeData[];
  timestamp: string;
}

export async function getLineageDAG(passportId = 'PASS-2026-981-v1.0', tenantId?: string): Promise<LineageDAGData> {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/lineage/trace/${passportId}`, {
    headers: { 'X-Tenant-ID': tid },
  });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.error || `Passport not found for the ID: ${passportId}`);
  }
  return await res.json();
}

export async function correctSupplierInput(req: InputCorrectionReq, tenantId?: string): Promise<InputCorrectionRes> {
  const tid = tenantId || getActiveTenantId();
  const res = await fetch(`${API_BASE_URL}/lineage/correct-input`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Tenant-ID': tid,
    },
    body: JSON.stringify(req),
  });
  if (!res.ok) throw new Error(`HTTP error ${res.status}`);
  return await res.json();
}

export interface TelemetrySource {
  device: 'SaurEdge/WG-05'; host: string; port: number; tls: boolean;
  username: string; password?: string; password_configured?: boolean;
  topic: string; gateway_serial: string; qos: number;
}

export interface TelemetryMessage {
  id: string; source_id: string; facility_id: string; received_at: string;
  gateway_serial: string; meter_id: string; topic: string; qos: number;
  retained: boolean; duplicate: boolean; payload_base64: string;
  fields: Record<string, unknown> | null; parse_error?: string;
}

export interface TelemetryResponse {
  status: string; timestamp_basis: string; stale_after_seconds: number;
  readings: TelemetryMessage[];
  subscription?: { state: string; last_received?: string };
}

export async function getFacilityTelemetry(facilityId: string, signal?: AbortSignal, options?: { meterId?: string; windowMinutes?: number }): Promise<TelemetryResponse> {
  const from = new Date(Date.now() - (options?.windowMinutes || 60) * 60_000).toISOString();
  const query = new URLSearchParams({ facility_id: facilityId, limit: '1000', from });
  if (options?.meterId) query.set('meter_id', options.meterId);
  const response = await fetch(`${API_BASE_URL}/telemetry/history?${query}`, {
    signal,
    headers: { 'X-Tenant-ID': getActiveTenantId(), Authorization: `Bearer ${localStorage.getItem('saurient_auth_token') || ''}` },
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || `Telemetry request failed (${response.status})`);
  }
  return response.json();
}

/** Latest delivery plus subscription state; a lightweight per-facility health check. */
export async function getFacilityLatest(facilityId: string, signal?: AbortSignal): Promise<TelemetryResponse> {
  const response = await fetch(`${API_BASE_URL}/telemetry/latest?${new URLSearchParams({ facility_id: facilityId })}`, {
    signal,
    headers: { 'X-Tenant-ID': getActiveTenantId(), Authorization: `Bearer ${localStorage.getItem('saurient_auth_token') || ''}` },
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || `Telemetry request failed (${response.status})`);
  }
  return response.json();
}

export interface ConsumptionFactorUse {
  FactorID: string; KgPerKWh: number; GasCoverage: string; Status: string;
  Extrapolated: boolean; KWh: number; KgCO2: number;
}

export interface MeterEmissions {
  country: string; kg_co2: number; gas_coverage: string; counted_kwh: number; complete: boolean;
  factors_used: ConsumptionFactorUse[]; excluded_kwh?: Record<string, number>; warnings: string[];
}

export interface MeterConsumption {
  source_mode?: string; meter_role?: string; asset_id?: string;
  mapping_snapshots?: { From: string; To: string; BindingID: string; SourceID: string; Profile: { Version: string; Registers?: {Field:string;SourceUnit:string;Multiplier:number;EquipmentMultiplier?:number;UnitConversion?:number}[] } }[];
  simulated?: boolean;
  meter_id: string; kind?: string; description?: string; profile_version?: string;
  assumptions?: string[];
  ignored?: boolean; ignore_reason?: string; error?: string; unit?: string; valid_quantity: number;
  interval_counts?: Record<string, number>;
  excluded_intervals?: { start: string; end: string; status: string; reason: string }[];
  covered_from?: string; covered_to?: string; emissions?: MeterEmissions; calculation_id?: string;
}

export interface FacilityConsumption {
  facility_id: string; gateway_serial: string; country: string; from: string; to: string;
  meters: MeterConsumption[]; note: string;
}

export class ApiRequestError extends Error {
  status: number;
  method: string;
  path: string;
  code: string;
  diagnostics?: unknown;
  constructor(message: string, status: number, method: string, path: string, code: string, diagnostics?: unknown) {
    super(message); this.name = 'ApiRequestError'; this.status = status; this.method = method; this.path = path; this.code = code; this.diagnostics = diagnostics;
  }
}

async function consumptionFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const method = init?.method || 'GET';
  const requestPath = `${API_BASE_URL}${path}`.split('?')[0];
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', 'X-Tenant-ID': getActiveTenantId(), Authorization: `Bearer ${localStorage.getItem('saurient_auth_token') || ''}` },
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new ApiRequestError('Cannot connect to the service. Check your connection and try again.', 0, method, requestPath, 'connection_failed');
  }
  const text = await response.text();
  let payload: unknown;
  try { payload = JSON.parse(text); } catch { payload = null; }
  if (!response.ok) {
    const details = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
    const serverMessage = typeof details.error === 'string' ? details.error : '';
    const unavailableFeature = response.status === 404 && path.startsWith('/electricity/') && !serverMessage;
    const fallback: Record<number, string> = {
      401: 'Your session has expired. Sign in again to continue.',
      403: 'You do not have permission to access this facility or action. Contact your organisation administrator.',
      404: 'The requested record is unavailable. Refresh the records and check the selected facility.',
      409: 'This record changed since you opened it. Refresh before trying again.',
      503: 'The service is temporarily unavailable. Try again shortly.',
    };
    const message = unavailableFeature
      ? 'Batch contributions are unavailable because the running service does not support this feature yet. Ask your administrator to update the service, then retry.'
      : serverMessage || fallback[response.status] || 'The service could not complete this request. Try again; if the problem continues, share the technical details with support.';
    throw new ApiRequestError(message, response.status, method, requestPath, unavailableFeature ? 'feature_unavailable' : typeof details.code === 'string' ? details.code : `http_${response.status}`, details.diagnostics);
  }
  if (payload === null) throw new ApiRequestError('The service returned an unexpected response. Try again; if this continues, contact support.', response.status, method, requestPath, 'invalid_response');
  return payload as T;
}

/** Metered consumption and Scope 2 emissions derived from stored readings. Writes nothing. */
export function getFacilityConsumption(facilityId: string, period: number | { from: string; to: string }, signal?: AbortSignal): Promise<FacilityConsumption> {
  const to = new Date();
  const window = typeof period === 'number'
    ? { from: new Date(to.getTime() - period * 3_600_000).toISOString(), to: to.toISOString() }
    : period;
  const query = new URLSearchParams({ facility_id: facilityId, ...window });
  return consumptionFetch(`/telemetry/consumption?${query}`, { signal });
}

/** Stores a calculation record for one meter and period (facility manager or above). */
export function saveMeterCalculation(facilityId: string, meterId: string, period: number | { from: string; to: string }): Promise<MeterConsumption> {
  const now = new Date();
  const window = typeof period === 'number'
    ? { from: new Date(now.getTime() - period * 3_600_000).toISOString(), to: now.toISOString() }
    : period;
  return consumptionFetch('/telemetry/emissions/calculate', {
    method: 'POST',
    body: JSON.stringify({ facility_id: facilityId, meter_id: meterId, ...window }),
  });
}

/** Persisted facility configuration uses the same signed tenant/session headers. */
export function facilityUtilityRequest<T>(facilityId: string, path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  return consumptionFetch(`/organisation/facilities/${encodeURIComponent(facilityId)}/${path}`, {
    method, signal, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** Electricity-only pilot records and immutable, tenant-private evidence. */
export function electricityRequest<T>(facilityId: string, path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  return consumptionFetch(`/electricity/${path}?${new URLSearchParams({ facility_id: facilityId })}`, {
    method, signal, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
