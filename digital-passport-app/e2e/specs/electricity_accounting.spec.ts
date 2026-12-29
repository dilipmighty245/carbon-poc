import { test, expect, type Page } from '@playwright/test';

const facility = { id: 'electricity-fixture', name: 'Electricity test facility', telemetry: { gateway_serial: 'FIXTURE' } };
const input = { batch_id: 'PRODUCTION-FIXTURE', product: 'Test product', meter_id: '7', from: '2026-01-02T10:00:00Z', to: '2026-01-02T10:01:00Z', time_zone: 'UTC', output_quantity: 100, output_unit: 'kg', production_evidence: 'test sheet', allocation: { mode: 'shared', numerator: 40, denominator: 100, basis: 'production mass', justification: 'software fixture only', approved_by: 'test engineer', evidence_ref: 'test allocation sheet' } };
const result = { boundary: 'Electricity contribution only', meter_kwh: 50, allocation_share: 0.4, allocated_kwh: 20, kg_co2: 12, intensity: 0.12, intensity_unit: 'kg CO2/kg', gas_coverage: 'CO2', complete_intervals: true, simulated: false, warnings: ['Operator-declared allocation evidence.'] };
const diagnostics = { candidate_count: 2, accepted_intervals: 1, skipped_offline: 0, skipped_missing: 0, exclusions: {}, timestamp_basis: 'server_received_at', time_zone: 'UTC' };
let requests: { method: string; path: string; body: unknown }[];
let records: any[];
test.beforeEach(async ({ page }) => {
  requests = []; records = [];
  await page.addInitScript(() => { localStorage.setItem('saurient_auth_token', 'electricity-fixture-token'); localStorage.setItem('saurient_user_email', 'owner@example.test'); localStorage.setItem('saurient_user_role', 'Organisation Owner'); localStorage.setItem('saurient_tenant_id', 'electricity-fixture-tenant'); });
  await page.route('**/api/v1/**', route => route.fulfill({ status: 503, json: { error: 'Unstubbed endpoint' } }));
  await page.route('**/api/v1/organisation/facilities', route => route.fulfill({ json: [facility] }));
  await page.route('**/api/v1/telemetry/consumption?**', route => route.fulfill({ json: { facility_id: facility.id, gateway_serial: 'FIXTURE', country: 'IN', from: input.from, to: input.to, meters: [{ meter_id: '7', description: 'Main meter', kind: 'electricity', source_mode: 'measured', meter_role: 'main', valid_quantity: 50, unit: 'kWh', interval_counts: { ok: 1 }, covered_from: input.from, covered_to: input.to, emissions: { kg_co2: 30, gas_coverage: 'CO2', complete: true, factors_used: [], warnings: [] } }, { meter_id: '8', error: 'mapping required: configure this meter', valid_quantity: 0 }] } }));
  await page.route('**/api/v1/electricity/**', async route => {
    const r = route.request(), path = new URL(r.url()).pathname.replace('/api/v1/electricity/', '');
    expect(new URL(r.url()).searchParams.get('facility_id')).toBe(facility.id);
    expect(r.headers().authorization).toBe('Bearer electricity-fixture-token');
    const body = r.method() === 'GET' ? undefined : r.postDataJSON();
    requests.push({ method: r.method(), path, body });
    if (path === 'batches' && r.method() === 'GET') return route.fulfill({ json: records });
    if (path === 'batches' && r.method() === 'POST') {
      const b = { id: `batch-${records.length + 1}`, facility_id: facility.id, revision: 1, input: body.input, previous_id: body.previous_id, state: 'draft', updated_at: new Date().toISOString() };
      records.push(b); return route.fulfill({ json: b });
    }
    if (path.endsWith('/preview')) return route.fulfill({ json: { result, diagnostics, intervals: [], mappings: [], factors: [] } });
    if (path.endsWith('/freeze')) {
      expect(body.acknowledge_limitations).toBe(true);
      const b = { ...records[0], state: 'frozen', revision: 2, evidence_id: 'evidence-fixture' }; records[0] = b;
      return route.fulfill({ json: b });
    }
    if (path.startsWith('evidence/')) return route.fulfill({ json: { id: 'evidence-fixture', content_hash: 'fixture-hash', reproduced: true, reproduced_result: result, manifest: { batch: records[0], frozen_at: input.to, readings: [{ id: 'reading-a', received_at: input.from, payload: { WhRec: 1200000 } }, { id: 'reading-b', received_at: input.to, payload: { WhRec: 1250000 } }], intervals: [], mappings: [], factors: [] } } });
    return route.fulfill({ status: 404, json: { error: 'Unknown fixture resource' } });
  });
});
const open = (page: Page, path = '/carbon-accounting') => page.goto(`${path}?facility=${facility.id}`);
async function fill(page: Page) {
  await page.getByLabel('Batch identifier (production sheet)', { exact: true }).fill(input.batch_id);
  await page.getByLabel('Product name', { exact: true }).fill(input.product);
  await page.getByLabel('Meter ID (DEVID)', { exact: true }).fill(input.meter_id);
  await page.getByLabel('Actual production start', { exact: true }).fill('2026-01-02T10:00');
  await page.getByLabel('Actual production end', { exact: true }).fill('2026-01-02T10:01');
  await page.getByLabel('Good output quantity', { exact: true }).fill('100');
  await page.getByLabel('Declared output unit', { exact: true }).fill('kg');
  await page.getByLabel('Production evidence reference', { exact: true }).fill(input.production_evidence);
  await page.getByLabel('Meter coverage / allocation', { exact: true }).selectOption('shared');
  await page.getByLabel('Allocation numerator', { exact: true }).fill('40');
  await page.getByLabel('Allocation denominator', { exact: true }).fill('100');
  await page.getByLabel('Allocation basis', { exact: true }).fill(input.allocation.basis);
  await page.getByLabel('Allocation approved by (declaration)', { exact: true }).fill(input.allocation.approved_by);
  await page.getByLabel('Allocation evidence reference', { exact: true }).fill(input.allocation.evidence_ref);
  await page.getByLabel('Allocation justification / exclusive load coverage', { exact: true }).fill(input.allocation.justification);
}
test('facility accounting uses received quantities and mapping-required states', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Load electricity', exact: true }).click();
  await expect(page.getByText('50 kWh', { exact: true })).toBeVisible();
  await expect(page.getByText('30 kg CO2 · covered intervals', { exact: true })).toBeVisible();
  await expect(page.getByText('mapping required: configure this meter', { exact: true })).toBeVisible();
  await expect(page.getByText('Per-meter results are not added together.', { exact: false })).toBeVisible();
  expect(requests.filter(r => r.method !== 'GET')).toHaveLength(0);
});
test('save, calculate, freeze, reopen and create a successor', async ({ page }) => {
  await open(page, '/pcf/electricity');
  await fill(page);
  await page.getByRole('button', { name: 'Save contribution draft', exact: true }).click();
  await expect(page.getByText('Electricity contribution draft saved.', { exact: true })).toBeVisible();
  const create = requests.find(r => r.method === 'POST' && r.path === 'batches')!.body as { input: typeof input };
  expect(create.input.output_quantity).toBe(100);
  expect(create.input.allocation.numerator / create.input.allocation.denominator).toBe(.4);
  await page.getByRole('button', { name: 'Calculate batch electricity', exact: true }).click();
  await expect(page.getByText('50 kWh at meter × 40% = 20 allocated kWh', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Freeze electricity evidence', exact: true })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'I acknowledge electricity-only scope', exact: false }).check();
  await page.getByRole('button', { name: 'Freeze electricity evidence', exact: true }).click();
  await expect(page.getByText('Reproduced from saved readings, mappings, allocation and factors: Passed', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save contribution draft', exact: true })).toBeDisabled();
  await page.reload();
  await page.getByRole('button', { name: 'Open and reproduce evidence', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Frozen electricity evidence' })).toContainText('2 raw readings');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download private evidence JSON', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('evidence-fixture.json');
  await page.getByRole('button', { name: 'Create successor', exact: true }).click();
  await page.getByLabel('Good output quantity', { exact: true }).fill('200');
  await page.getByRole('button', { name: 'Save contribution draft', exact: true }).click();
  await expect(page.getByText('Electricity contribution draft saved.', { exact: true })).toBeVisible();
  expect(records[0].input.output_quantity).toBe(100);
  expect(records[1].previous_id).toBe(records[0].id);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});
test('missing data gives candidate diagnostics and edited input needs saving', async ({ page }) => {
  await open(page, '/pcf/electricity'); await fill(page);
  await page.getByRole('button', { name: 'Save contribution draft', exact: true }).click();
  await expect(page.getByText('Electricity contribution draft saved.', { exact: true })).toBeVisible();
  await page.route('**/api/v1/electricity/batches/*/preview?**', route => route.fulfill({ status: 422, json: { error: 'mapping required for this production window', diagnostics: { ...diagnostics, candidate_count: 0, accepted_intervals: 0 } } }));
  await page.getByRole('button', { name: 'Calculate batch electricity', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('mapping required');
  await expect(page.getByRole('region', { name: 'Meter eligibility diagnostics' })).toContainText('0 candidate readings');
  await page.getByLabel('Good output quantity', { exact: true }).fill('200');
  await page.getByRole('button', { name: 'Calculate batch electricity', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Save your edited production');
});
test('read-only role cannot save or freeze', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('saurient_user_role', 'Operator'));
  await open(page, '/pcf/electricity');
  await expect(page.getByRole('button', { name: 'Save contribution draft', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Freeze electricity evidence', exact: true })).toBeDisabled();
});

test('old backend 404 explains upgrade, preserves facility readings and retries records', async ({ page }) => {
  let available = false;
  await page.route('**/api/v1/electricity/batches?**', route => available
    ? route.fulfill({ json: [] })
    : route.fulfill({ status: 404, contentType: 'text/plain', body: '404 page not found\n' }));
  await open(page);
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Saved batch contributions could not be loaded');
  await expect(alert).toContainText('running service does not support this feature yet');
  await expect(page.getByText('No batch contributions recorded for this facility.', { exact: true })).not.toBeVisible();
  await alert.getByText('Technical details for support', { exact: true }).click();
  await expect(alert).toContainText('GET /api/v1/electricity/batches · HTTP 404 · feature_unavailable');
  await page.getByRole('button', { name: 'Load electricity', exact: true }).click();
  await expect(page.getByText('50 kWh', { exact: true })).toBeVisible();
  available = true;
  await page.getByRole('button', { name: 'Retry loading records', exact: true }).click();
  await expect(page.getByRole('alert')).not.toBeVisible();
  await expect(page.getByText('No batch contributions recorded for this facility.', { exact: true })).toBeVisible();
});

test('permission and connection failures never show an empty saved-record list', async ({ page }) => {
  await page.route('**/api/v1/electricity/batches?**', route => route.fulfill({ status: 403, json: {} }));
  await open(page, '/pcf/electricity');
  await expect(page.getByRole('alert')).toContainText('do not have permission');
  await expect(page.getByRole('button', { name: 'Save contribution draft', exact: true })).toBeDisabled();
  await expect(page.getByText('No batch contributions recorded for this facility.', { exact: true })).not.toBeVisible();
  await page.route('**/api/v1/electricity/batches?**', route => route.abort('connectionfailed'));
  await page.getByRole('button', { name: 'Retry loading records', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Cannot connect to the service');
  await expect(page.getByText('No batch contributions recorded for this facility.', { exact: true })).not.toBeVisible();
});
