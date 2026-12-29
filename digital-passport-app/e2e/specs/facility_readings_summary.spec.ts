import { test, expect } from '@playwright/test';

const facility = { id: 'fac-readings', name: 'Instrumented plant', type: 'Production Facility', country: 'India',
  emissions: '99999 tCO₂e', data_completeness: 98, processes_count: 0,
  telemetry: { device: 'SaurEdge/WG-05', gateway_serial: '00101' } };
const water = { meter_id: '0027', kind: 'water_flow', unit: 'm3', valid_quantity: 2, interval_counts: { ok: 21 },
  assumptions: ['FT units and pipe mapping need confirmation.'] };
const electricity = { meter_id: '0001', kind: 'electricity', unit: 'kWh', valid_quantity: 27.24, interval_counts: { ok: 28 },
  emissions: { kg_co2: 18.387, gas_coverage: 'CO2', complete: false, warnings: ['CO2 only, not a CO2e total.'] } };
const response = { facility_id: facility.id, from: '2026-12-28T12:00:00Z', to: '2026-12-29T12:00:00Z', meters: [electricity, water] };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('saurient_auth_token', 'readings-session');
    localStorage.setItem('saurient_user_email', 'owner@example.test');
    localStorage.setItem('saurient_user_role', 'Organisation Owner');
    localStorage.setItem('saurient_tenant_id', 'readings-org');
  });
  await page.route('**/api/v1/**', route => route.fulfill({ status: 503, json: { error: 'Unstubbed test endpoint' } }));
  await page.route('**/api/v1/telemetry/history?**', route => route.fulfill({ json: { readings: [] } }));
  await page.route('**/api/v1/organisation/facilities', route => route.fulfill({ json: [facility, { id: 'fac-offline', name: 'No gateway plant', emissions: '555 tCO₂e', data_completeness: 100 }] }));
  await page.route('**/api/v1/telemetry/latest?**', route => route.fulfill({ json: { status: 'received', stale_after_seconds: 120,
    subscription: { state: 'receiving' }, readings: [{ received_at: new Date().toISOString() }] } }));
  await page.route('**/api/v1/telemetry/consumption?**', route => {
    expect(new URL(route.request().url()).searchParams.get('facility_id')).toBe(facility.id);
    expect(route.request().headers().authorization).toBe('Bearer readings-session');
    return route.fulfill({ json: response });
  });
});

test('raw flow and boiler values remain visible independently of consumption', async ({ page }) => {
  await page.route('**/api/v1/telemetry/history?**', route => route.fulfill({ json: { readings: [
    { id: 'diagnostic', meter_id: '', parse_error: 'missing SNO', received_at: new Date().toISOString() },
    { id: 'flow', meter_id: '0027', received_at: new Date().toISOString(), fields: { FR: '0.00', FT: '421' } },
    { id: 'boiler', meter_id: '0020', received_at: new Date().toISOString(), fields: { fwft: '-00000000.02', msft: '000006837.23' } },
  ] } }));
  await page.route('**/api/v1/telemetry/consumption?**', route => route.fulfill({ json: { ...response, meters: [
    { ...water, valid_quantity: 0 }, { meter_id: '0020', ignored: true, ignore_reason: 'Fuel is not measured.' },
  ] } }));
  await page.goto('/organisation?tab=facilities');
  await expect(page.getByTestId('facility-raw-0027')).toContainText('421');
  await expect(page.getByTestId('facility-raw-0020')).toContainText('-00000000.02');
  await expect(page.getByTestId('facility-raw-0020').getByRole('link')).toHaveAttribute('href', /fac-readings.*meter=0020/);
  await expect(page.getByText('1 diagnostic or invalid deliveries', { exact: false })).toBeVisible();
  await expect(page.getByTestId('facility-meter-0027')).toContainText('0 m3');
  await expect(page.getByTestId('facility-meter-0020')).toContainText('Excluded from consumption');
  await page.getByRole('button', { name: 'Table view' }).click();
  await expect(page.getByTestId('facility-raw-0020')).toContainText('000006837.23');
});

test('cards and table show API measurements instead of stored profile totals', async ({ page }) => {
  await page.goto('/organisation?tab=facilities');
  await expect(page.getByTestId('facility-meter-0001')).toContainText('27.24 kWh');
  await expect(page.getByTestId('facility-meter-0001')).toContainText('18.387 kg CO₂ · CO2 only · Partial period');
  await expect(page.getByTestId('facility-meter-0027')).toContainText('2 m3');
  await page.getByTestId('facility-meter-0027').getByText('Quality & mapping notes').click();
  await expect(page.getByText('FT units and pipe mapping need confirmation.')).toBeVisible();
  await expect(page.getByText('99999 tCO₂e')).toHaveCount(0);
  await expect(page.getByText('555 tCO₂e')).toHaveCount(0);
  await expect(page.getByText('98%')).toHaveCount(0);
  await expect(page.getByText('EMERGENT COMPLIANCE SAMPLE')).toHaveCount(0);
  await expect(page.getByText('0 mapped processes · 1 configured gateway')).toBeVisible();
  await expect(page.getByTestId('facility-status').first()).toHaveAttribute('data-status', 'receiving');
  await page.screenshot({ path: test.info().outputPath('facilities-readings.png'), fullPage: true });
  await page.getByRole('button', { name: 'Table view' }).click();
  await expect(page.getByRole('columnheader', { name: 'Metered utilities' })).toBeVisible();
  await expect(page.getByTestId('facility-meter-0001')).toContainText('27.24 kWh');
});

test('polling refreshes measurements and a failed refresh removes old results', async ({ page }) => {
  await page.clock.install();
  await page.goto('/organisation?tab=facilities');
  await expect(page.getByText('27.24 kWh')).toBeVisible();
  await page.route('**/api/v1/telemetry/consumption?**', route => route.fulfill({ json: { ...response, meters: [{ ...electricity, valid_quantity: 30 }] } }));
  await page.clock.runFor(60_001);
  await expect(page.getByText('30 kWh')).toBeVisible();
  await expect(page.getByText('27.24 kWh')).toHaveCount(0);
  await page.route('**/api/v1/telemetry/consumption?**', route => route.fulfill({ status: 503, json: { error: 'Storage unavailable' } }));
  await page.getByRole('button', { name: 'Refresh metered consumption' }).click();
  await expect(page.getByRole('alert')).toHaveText('Readings unavailable: Storage unavailable');
  await expect(page.getByText('30 kWh')).toHaveCount(0);
});

test('no valid intervals stay unavailable and measured zero is preserved', async ({ page }) => {
  await page.route('**/api/v1/telemetry/consumption?**', route => route.fulfill({ json: { ...response, meters: [
    { ...electricity, valid_quantity: 0, interval_counts: { gap: 3 } }, { ...water, valid_quantity: 0 },
    { meter_id: '0020', ignored: true, ignore_reason: 'Fuel is not measured.', valid_quantity: 0 },
    { meter_id: '0077', error: 'No meter profile.', valid_quantity: 0 },
  ] } }));
  await page.goto('/organisation?tab=facilities');
  await expect(page.getByTestId('facility-meter-0001')).toContainText('Unavailable');
  await expect(page.getByText('0 kWh')).toHaveCount(0);
  await expect(page.getByText('0 m3')).toBeVisible();
  await expect(page.getByText('Fuel is not measured.')).toBeVisible();
  await expect(page.getByText('No meter profile.')).toBeVisible();
});

test('empty readings and no source never use profile fallback data', async ({ page }) => {
  let requested = 0;
  await page.route('**/api/v1/telemetry/consumption?**', route => {
    expect(new URL(route.request().url()).searchParams.get('facility_id')).toBe(facility.id);
    requested++;
    return route.fulfill({ json: { ...response, meters: [] } });
  });
  await page.goto('/organisation?tab=facilities');
  await expect(page.getByText('No stored meter readings in this period.')).toBeVisible();
  await expect(page.getByText('No telemetry source configured.')).toBeVisible();
  await expect(page.getByText('99999 tCO₂e')).toHaveCount(0);
  expect(requested).toBeGreaterThan(0);
});

test('mapped demonstration meters display consumption and source provenance', async ({ page }) => {
  await page.route('**/api/v1/telemetry/consumption?**', route => route.fulfill({ json: { ...response, meters: [
    { ...electricity, simulated: true, description: 'A-Block electricity submeter' },
  ] } }));
  await page.goto('/organisation?tab=facilities');
  const meter = page.getByTestId('facility-meter-0001');
  await expect(meter).toContainText('27.24 kWh');
  await expect(meter).toContainText('A-Block electricity submeter');
  await expect(meter).toContainText('Simulated source · demonstration calculation');
  await expect(meter).not.toContainText('Unavailable for consumption');
});
