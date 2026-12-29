import { test, expect, type Page } from '@playwright/test';

const base = '/organisation/facilities/fac-utilities/utility-intelligence';
const facility = {
  id: 'fac-utilities', name: 'Utility test plant', type: 'Production Facility', country: 'India',
  process_tree: [], emissions: '', data_completeness: 40,
  telemetry: { device: 'SaurEdge/WG-05', gateway_serial: '00101', topic: 'test/UTILITY', host: 'broker.example.test', port: 8883, tls: true },
};
const readings = ['0001', '0021'].flatMap(meter => [0, 1, 2].map(i => ({
  id: `${meter}-${i}`, facility_id: facility.id, source_id: 'test', gateway_serial: '00101', meter_id: meter,
  received_at: new Date(Date.now() - i * 20000).toISOString(), fields: { SNO: '00101', DEVID: meter, WhRec: 10000 - i, FT: 100 - i },
  topic: 'test/UTILITY', qos: 0, retained: false, duplicate: false, payload_base64: 'e30=',
})));
const consumption = {
  facility_id: facility.id, gateway_serial: '00101', country: 'IN',
  from: '2026-12-28T00:00:00Z', to: '2026-12-29T00:00:00Z', note: 'Per-meter figures are not summed.',
  meters: [
    { meter_id: '0001', kind: 'electricity', profile_version: 'test.1', description: 'Import meter', unit: 'kWh', valid_quantity: 7.92,
      interval_counts: { ok: 2, gap: 1 }, covered_from: '2026-12-28T01:00:00Z', covered_to: '2026-12-28T01:03:00Z',
      assumptions: ['Confirm the meter boundary before aggregating.'],
      excluded_intervals: [{ start: '2026-12-28T01:03:00Z', end: '2026-12-28T02:00:00Z', status: 'gap', reason: 'Gap exceeds profile limit' }],
      emissions: { country: 'IN', kg_co2: 5.346, gas_coverage: 'CO2', complete: false, counted_kwh: 7.92,
        factors_used: [{ FactorID: 'test-factor', KgPerKWh: 0.675, GasCoverage: 'CO2', Status: 'published', Extrapolated: false, KWh: 7.92, KgCO2: 5.346 }], warnings: [] } },
    { meter_id: '0021', kind: 'water_flow', profile_version: 'test.1', description: 'Water flow meter', unit: 'm3', valid_quantity: 3.25,
      interval_counts: { ok: 2 }, assumptions: ['FT units and pipe mapping need confirmation.'] },
    { meter_id: '0020', kind: 'boiler_process', ignored: true, ignore_reason: 'process signals only; fuel quantity is not measured', valid_quantity: 0 },
    { meter_id: '0077', error: 'no meter profile: readings are stored but not interpreted', valid_quantity: 0 },
  ],
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('saurient_auth_token', 'utility-test-token');
    localStorage.setItem('saurient_user_email', 'owner@example.test');
    localStorage.setItem('saurient_user_role', 'Organisation Owner');
    localStorage.setItem('saurient_tenant_id', 'utility-test-org');
  });
  await page.route('**/api/v1/**', route => route.fulfill({ status: 503, json: { error: 'Unstubbed test endpoint' } }));
  await page.route('**/api/v1/organisation/facilities', route => route.fulfill({ json: [facility, { id: 'fac-empty', name: 'Unconnected site' }] }));
  await page.route('**/api/v1/telemetry/latest?**', route => route.fulfill({ json: {
    status: 'received', timestamp_basis: 'server_received_at', stale_after_seconds: 120, readings: [readings[0]], subscription: { state: 'receiving' },
  } }));
  await page.route('**/api/v1/telemetry/consumption?**', route => {
    expect(new URL(route.request().url()).searchParams.get('facility_id')).toBe(facility.id);
    expect(route.request().headers().authorization).toBe('Bearer utility-test-token');
    return route.fulfill({ json: consumption });
  });
  await page.route('**/api/v1/telemetry/history?**', route => {
    const query = new URL(route.request().url()).searchParams;
    expect(query.get('facility_id')).toBe(facility.id);
    return route.fulfill({ json: { status: 'received', timestamp_basis: 'server_received_at', stale_after_seconds: 120,
      readings: readings.filter(row => !query.get('meter_id') || row.meter_id === query.get('meter_id')) } });
  });
});

const meter = (page: Page, id: string) => page.getByRole('article', { name: `Meter ${id}`, exact: true });

test('opens from Facilities, shows per-meter results and preserves navigation', async ({ page }) => {
  await page.goto('/organisation?tab=facilities');
  await page.getByRole('heading', { name: facility.name, exact: true }).click();
  await page.getByRole('link', { name: 'Open Utility Intelligence', exact: true }).last().click();
  await expect(page).toHaveURL(new RegExp(`${base}$`));
  await expect(page.getByRole('heading', { name: facility.name, exact: true })).toBeVisible();
  await expect(meter(page, '0001').getByText('7.92 kWh')).toBeVisible();
  await expect(meter(page, '0021').getByText('3.25 m3')).toBeVisible();
  await expect(page.getByText('FT units and pipe mapping need confirmation.')).toBeVisible();
  await expect(meter(page, '0020').getByText('process signals only; fuel quantity is not measured')).toBeVisible();
  await expect(meter(page, '0077').getByText('Unavailable', { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('utility-overview.png'), fullPage: true });
  await meter(page, '0001').getByText('1 excluded interval(s)').click();
  await expect(meter(page, '0001').getByText(/Gap exceeds profile limit/)).toBeVisible();
  await page.getByRole('link', { name: 'Utility explorer', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Solvent tanks', exact: true })).toBeVisible();
  await expect(page.getByText('No mapped readings in this period.', { exact: false }).first()).toBeVisible();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Utility explorer', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.getByRole('link', { name: 'Back to Facilities' }).click();
  await expect(page).toHaveURL(/organisation\?tab=facilities$/);
  await expect(page.getByRole('button', { name: 'Add Facility', exact: true })).toBeVisible();
});

test('meter deep links show that meter and allow selecting another', async ({ page }) => {
  await page.goto(`${base}/telemetry?meter=0021`);
  await expect(page.getByLabel('Meter', { exact: true })).toHaveValue('0021');
  await expect(page.getByRole('figure', { name: 'Flow totalizer (FT) trend for meter 0021' })).toBeVisible();
  await page.getByLabel('Meter', { exact: true }).selectOption('0001');
  await expect(page.getByRole('figure', { name: 'Active energy received (WhRec) trend for meter 0001' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('no source and unknown facilities never request consumption', async ({ page }) => {
  let requests = 0;
  await page.route('**/api/v1/telemetry/consumption?**', route => { requests++; return route.fulfill({ json: consumption }); });
  await page.goto('/organisation/facilities/fac-empty/utility-intelligence');
  await expect(page.getByRole('heading', { name: 'Telemetry source needed' })).toBeVisible();
  await page.goto('/organisation/facilities/fac-not-in-tenant/utility-intelligence');
  await expect(page.getByRole('heading', { name: 'Facility unavailable' })).toBeVisible();
  expect(requests).toBe(0);
});

test('empty data is unavailable and access failures can be retried', async ({ page }) => {
  await page.route('**/api/v1/telemetry/consumption?**', route => route.fulfill({ status: 403, json: { error: 'Access denied' } }));
  await page.goto(base);
  await expect(page.getByRole('alert')).toContainText('Access denied');
  await expect(page.getByRole('heading', { name: 'Meters observed' })).toHaveCount(0);
  await page.route('**/api/v1/telemetry/consumption?**', route => route.fulfill({ json: { ...consumption, meters: [] } }));
  await page.getByRole('button', { name: 'Refresh utility readings' }).click();
  await expect(page.getByRole('heading', { name: 'No readings in this period' })).toBeVisible();
  await expect(page.getByText('0 kWh', { exact: true })).toHaveCount(0);
});

test('changing period clears old quantities until the new window arrives', async ({ page }) => {
  await page.goto(base);
  await expect(meter(page, '0001').getByText('7.92 kWh')).toBeVisible();
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/v1/telemetry/consumption?**', async route => {
    const query = new URL(route.request().url()).searchParams;
    expect(Date.parse(query.get('to')!) - Date.parse(query.get('from')!)).toBe(3600000);
    await gate;
    await route.fulfill({ json: { ...consumption, meters: [] } });
  });
  await page.getByLabel('Consumption period').selectOption('1');
  await expect(page.getByRole('status')).toHaveText('Loading utility readings…');
  await expect(page.getByText('7.92 kWh')).toHaveCount(0);
  release();
  await expect(page.getByRole('heading', { name: 'No readings in this period' })).toBeVisible();
});

test('zero valid intervals are unavailable, while measured zero remains valid', async ({ page }) => {
  const invalid = { ...consumption.meters[0], valid_quantity: 0, interval_counts: { gap: 2 }, emissions: { ...consumption.meters[0].emissions, kg_co2: 0 } };
  await page.route('**/api/v1/telemetry/consumption?**', route => route.fulfill({ json: { ...consumption, meters: [invalid,
    { ...consumption.meters[1], valid_quantity: 0 }] } }));
  await page.goto(base);
  await expect(meter(page, '0001').getByText('No usable consumption intervals in this period.')).toBeVisible();
  await expect(meter(page, '0001').getByText('0 kWh')).toHaveCount(0);
  await expect(meter(page, '0021').getByText('0 m3')).toBeVisible();
  await page.getByRole('link', { name: 'Energy & Emissions', exact: true }).click();
  await expect(page.getByText('No usable consumption intervals in this period. Consumption and emissions are unavailable.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save calculation record' })).toHaveCount(0);
});

test('facility fetch failure is distinct from a missing facility', async ({ page }) => {
  await page.route('**/api/v1/organisation/facilities', route => route.fulfill({ status: 503, json: { error: 'Unavailable' } }));
  await page.goto(base);
  await expect(page.getByRole('alert')).toContainText('Unable to load facility');
  await expect(page.getByRole('heading', { name: 'Facility unavailable' })).toHaveCount(0);
  await page.route('**/api/v1/organisation/facilities', route => route.fulfill({ json: [facility] }));
  await page.getByRole('button', { name: 'Retry facility' }).click();
  await expect(page.getByRole('heading', { name: facility.name, exact: true })).toBeVisible();
});

test('workspace remains readable on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base);
  await expect(meter(page, '0001')).toBeVisible();
  const bounds = await page.getByTestId('utility-workspace').evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth }));
  expect(bounds.scroll).toBeLessThanOrEqual(bounds.width + 1);
  await page.screenshot({ path: test.info().outputPath('utility-mobile.png'), fullPage: true });
  for (const section of ['Utility explorer', 'Energy & Emissions', 'Telemetry']) {
    await page.getByRole('link', { name: section, exact: true }).click();
    await expect(page.getByRole('heading', { name: section === 'Telemetry' ? 'Telemetry monitor' : section, exact: true })).toBeVisible();
    if (section === 'Telemetry') await expect(page.getByLabel('Meter', { exact: true })).toHaveValue('0001');
    else await expect(page.getByText('7.92 kWh')).toBeVisible();
    const size = await page.getByTestId('utility-workspace').evaluate(element => ({ width: element.clientWidth, scroll: element.scrollWidth }));
    expect(size.scroll, `${section} must fit the workspace`).toBeLessThanOrEqual(size.width + 1);
  }
});
