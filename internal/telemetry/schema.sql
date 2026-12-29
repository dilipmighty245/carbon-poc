CREATE EXTENSION IF NOT EXISTS timescaledb;
CREATE TABLE IF NOT EXISTS telemetry_sources (
  id text NOT NULL UNIQUE,
  tenant_id text NOT NULL,
  facility_id text NOT NULL,
  device text NOT NULL,
  host text NOT NULL,
  port integer NOT NULL,
  tls boolean NOT NULL,
  username text NOT NULL,
  password bytea NOT NULL,
  topic text NOT NULL,
  gateway_serial text NOT NULL,
  qos smallint NOT NULL,
  revision bigint NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, facility_id),
  UNIQUE (host, port, topic, gateway_serial)
);
CREATE TABLE IF NOT EXISTS telemetry_messages (
  id text NOT NULL,
  source_id text NOT NULL,
  tenant_id text NOT NULL,
  facility_id text NOT NULL,
  received_at timestamptz NOT NULL,
  gateway_serial text NOT NULL,
  meter_id text NOT NULL,
  topic text NOT NULL,
  qos smallint NOT NULL,
  retained boolean NOT NULL,
  duplicate boolean NOT NULL,
  payload bytea NOT NULL,
  fields json,
  parse_error text NOT NULL,
  PRIMARY KEY (received_at, id)
);
SELECT create_hypertable('telemetry_messages', 'received_at', if_not_exists => TRUE);
CREATE INDEX IF NOT EXISTS telemetry_facility_time ON telemetry_messages
  (tenant_id, facility_id, received_at DESC);
CREATE INDEX IF NOT EXISTS telemetry_meter_time ON telemetry_messages
  (tenant_id, facility_id, meter_id, received_at DESC);

-- Consumption and emissions derived from telemetry_messages. Raw messages are
-- never modified; these rows can be recomputed under a new profile version.

-- Reference data shared by all tenants. Rows are immutable: a corrected factor
-- gets a new id, so earlier calculations stay explainable.
CREATE TABLE IF NOT EXISTS emission_factors (
  id text PRIMARY KEY,
  country text NOT NULL,
  quantity text NOT NULL,
  method text NOT NULL,
  kg_per_kwh double precision NOT NULL CHECK (kg_per_kwh > 0),
  gas_coverage text NOT NULL,
  source text NOT NULL,
  source_url text NOT NULL,
  source_ref text NOT NULL,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL CHECK (period_end > period_start),
  status text NOT NULL,
  notes text NOT NULL
);
CREATE INDEX IF NOT EXISTS emission_factors_lookup ON emission_factors (country, quantity, method, period_start);

CREATE TABLE IF NOT EXISTS consumption_intervals (
  tenant_id text NOT NULL,
  facility_id text NOT NULL,
  gateway_serial text NOT NULL,
  device_id text NOT NULL,
  profile_version text NOT NULL,
  kind text NOT NULL,
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  quantity double precision NOT NULL,
  unit text NOT NULL,
  export_quantity double precision NOT NULL DEFAULT 0,
  status text NOT NULL,
  reason text NOT NULL,
  start_message_id text NOT NULL,
  end_message_id text NOT NULL,
  computed_at timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, facility_id, gateway_serial, device_id, profile_version, start_at, end_at)
);
SELECT create_hypertable('consumption_intervals', 'start_at', if_not_exists => TRUE);
CREATE INDEX IF NOT EXISTS consumption_intervals_meter ON consumption_intervals
  (tenant_id, facility_id, gateway_serial, device_id, end_at DESC);

-- Append-only record of each emissions calculation, with its inputs' provenance.
CREATE TABLE IF NOT EXISTS emission_calculations (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  facility_id text NOT NULL,
  gateway_serial text NOT NULL,
  device_id text NOT NULL,
  country text NOT NULL,
  profile_version text NOT NULL,
  requested_from timestamptz NOT NULL,
  requested_to timestamptz NOT NULL,
  covered_from timestamptz,
  covered_to timestamptz,
  counted_kwh double precision NOT NULL,
  kg_co2 double precision NOT NULL,
  gas_coverage text NOT NULL,
  complete boolean NOT NULL,
  factors_used jsonb NOT NULL,
  excluded jsonb NOT NULL,
  warnings jsonb NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS emission_calculations_facility ON emission_calculations
  (tenant_id, facility_id, created_at DESC);

-- Preserve interpretation even if facility mappings are subsequently revised.
ALTER TABLE emission_calculations ADD COLUMN IF NOT EXISTS mapping_snapshots jsonb NOT NULL DEFAULT '[]'::jsonb;

-- Immutable derived electricity evidence. Business batch context remains in Nexus.
CREATE TABLE IF NOT EXISTS electricity_evidence (
 id text PRIMARY KEY,
 tenant_id text NOT NULL,
 facility_id text NOT NULL,
 batch_record_id text NOT NULL,
 content bytea NOT NULL,
 content_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS electricity_evidence_owner ON electricity_evidence(tenant_id,facility_id,batch_record_id);
CREATE OR REPLACE FUNCTION electricity_evidence_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'electricity evidence is append-only; create a successor batch'; END;
$$;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='electricity_evidence_immutable' AND tgrelid='electricity_evidence'::regclass) THEN
 CREATE TRIGGER electricity_evidence_immutable BEFORE UPDATE OR DELETE ON electricity_evidence FOR EACH ROW EXECUTE FUNCTION electricity_evidence_append_only();
 END IF;
END $$;
