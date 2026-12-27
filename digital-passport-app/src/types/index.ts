export interface RuleDefinition {
  id: string;
  name?: string;
  scope: 'scope1' | 'scope2' | 'scope3' | 'intermediate';
  mode?: 'pcf' | 'ghg' | 'cbam' | 'all';
  outputType?: 'none' | 'total_footprint' | 'intensity';
  formula: string;
  description?: string;
}

export interface RulebookItem {
  id: string;
  name: string;
  label: string;
  commodity_type: string;
  version?: string;
  accounting_mode?: string;
  standard?: string;
  functional_unit?: string;
  batch_quantity?: number;
  rules?: RuleDefinition[];
}

export interface RulebookCreateRequest {
  tenant_id?: string;
  name: string;
  namespace?: string;
  commodity_type: string;
  version?: string;
  accounting_mode?: string;
  functional_unit?: string;
  batch_quantity?: number;
  scope_1_formula?: string;
  scope_2_formula?: string;
  scope_3_formula?: string;
  rules?: RuleDefinition[];
}

export interface ProductCreateRequest {
  tenant_id: string;
  facility_id: string;
  batch_id: string;
  product_name: string;
  commodity_type: string;
  rulebook_ref?: {
    name: string;
    namespace: string;
  };
  batch_data?: {
    product_name: string;
    producer_organization?: string;
    commodity: string;
    batch_id: string;
    facility_name: string;
    facility_location: string;
    batch_size_quantity: number;
    unit_of_measure: string;
    export_market: string;
  };
  activity_data?: Record<string, any>;
  /** from/to (RFC3339) take Scope 2 from the facility's meter readings. */
  telemetry_context?: { from: string; to: string; meter_id?: string };
}

export interface ProductCreateResponse {
  name: string;
  namespace: string;
  tenant_id: string;
  facility_id: string;
  batch_id: string;
  product_name: string;
  commodity_type: string;
  status: string;
  created_at: string;
  passport_id?: string;
}

export type PassportLifecycleStatus =
  | 'Draft'
  | 'DataCompleted'
  | 'Submitted'
  | 'UnderVerification'
  | 'CorrectionsRequired'
  | 'Verified'
  | 'Issued'
  | 'SubmittedToAgency';

export interface RichDigitalPassport {
  passport_metadata: {
    tenant_id?: string;
    passport_id: string;
    unique_qr_code: string;
    cryptographic_hash: string;
    issuance_date: string;
    status: string;
  };
  product_summary: {
    tenant_id?: string;
    commodity: string;
    product_name: string;
    batch_number: string;
    producer_organization: string;
    facility: {
      name: string;
      location: string;
      country_of_origin: string;
    };
    production_date: string;
    batch_size: {
      quantity: number;
      unit: string;
    };
  };
  carbon_footprint: {
    scope_2_method?: Scope2Method;
    data_period?: { start: string; end: string; duration_hours: number; source?: string };
    total_batch_footprint_kg_co2e: number;
    intensity_per_unit: {
      value: number;
      unit: string;
    };
    scope_breakdown: {
      scope_1_direct: { value_kg_co2e: number; percentage: number };
      scope_2_indirect_energy: { value_kg_co2e: number; percentage: number };
      scope_3_value_chain: { value_kg_co2e: number; percentage: number };
    };
    source_breakdown: {
      raw_materials: { value_kg_co2e: number; percentage: number };
      electricity: { value_kg_co2e: number; percentage: number };
      logistics_transport: { value_kg_co2e: number; percentage: number };
      on_site_fuel: { value_kg_co2e: number; percentage: number };
      packaging: { value_kg_co2e: number; percentage: number };
    };
  };
  methodology_and_audit: {
    calculation_rulebook: string;
    accounting_standard: string;
    verification_body: string;
    assurance_level: string;
    verification_id: string;
  };
}

export interface Scope2Method {
  method: string;
  formula: string;
  meter: { gateway_serial: string; device_id: string; description?: string; profile_version: string; register: string; source_unit: string; base_unit: string; multiplier: number };
  requested_period: { start: string; end: string };
  country: string;
  counted_kwh: number;
  kg_co2: number;
  gas_coverage: string;
  effective_factor_kg_per_kwh: number;
  factors: { factor_id: string; kg_per_kwh: number; gas_coverage: string; status: string; extrapolated: boolean; kwh: number; kg_co2: number }[];
  intervals: { total: number; by_status: Record<string, number> };
  complete: boolean;
  warnings: string[];
  assumptions?: string[];
}
