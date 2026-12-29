import { test, expect } from '@playwright/test';

const facility = {
  id: 'fac-energy', name: 'Metered plant', type: 'Production Facility', country: 'India', country_code: 'IN',
  emissions: '0 tCO₂e', data_completeness: 40, process_tree: [],
  telemetry: { device: 'SaurEdge/WG-05', host: 'broker.example.test', port: 1883, tls: false, username: 'edge',
    password_configured: true, topic: 'SIAS/MBIOT_ETH/00101/UTILITY', gateway_serial: '00101', qos: 0 },
};

const consumption = {
  facility_id: 'fac-energy', gateway_serial: '00101', country: 'IN',
  from: '2026-12-23T00:00:00Z', to: '2026-12-24T00:00:00Z', note: 'Per-meter figures are not summed: main and sub-meters can overlap.',
  meters: [
    { meter_id: '0001', kind: 'electricity', description: 'LG6400N electricity meter on gateway 00101', valid_quantity: 7.92, unit: 'kWh',
      covered_from: '2026-12-23T09:21:04Z', covered_to: '2026-12-23T09:53:00Z',
      excluded_intervals: [{ start: '2026-12-23T09:22:05Z', end: '2026-12-23T09:44:43Z', status: 'gap', reason: 'span 22m37s exceeds 5m0s' }],
      emissions: { country: 'IN', kg_co2: 5.346, gas_coverage: 'CO2', counted_kwh: 7.92, complete: false,
        factors_used: [{ FactorID: 'IN-CEA-V22-FY2025-26', KgPerKWh: 0.675, GasCoverage: 'CO2', Status: 'published', Extrapolated: true, KWh: 7.92, KgCO2: 5.346 }],
        warnings: ['factor covers CO2 only: CH4 and N2O are not included, so this is not a CO2e total'] } },
    { meter_id: '0020', kind: 'boiler_process', ignored: true, ignore_reason: 'process signals only; fuel quantity is not measured', valid_quantity: 0 },
    { meter_id: '0077', error: 'no meter profile: readings are stored but not interpreted', valid_quantity: 0 },
  ],
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('saurient_auth_token', 'energy-test-session');
    localStorage.setItem('saurient_user_email', 'owner@example.test');
    localStorage.setItem('saurient_user_role', 'Organisation Owner');
    localStorage.setItem('saurient_tenant_id', 'energy-test-org');
  });
  await page.route('**/api/v1/organisation/facilities', route => route.fulfill({ json: [facility] }));
});

async function openEnergyTab(page: import('@playwright/test').Page) {
  await page.goto('/organisation?tab=facilities');
  await page.getByRole('heading', { name: 'Metered plant', exact: true }).click();
  await page.getByRole('tab', { name: 'Energy & Emissions' }).click();
  return page.getByRole('dialog', { name: 'Facility details' });
}

test('shows real metered consumption, emissions, factor and exclusions', async ({ page }) => {
  let requested = '';
  await page.route('**/api/v1/telemetry/consumption**', route => { requested = route.request().url(); return route.fulfill({ json: consumption }); });
  const panel = await openEnergyTab(page);
  await expect(panel.getByText('DEVID 0001')).toBeVisible();
  await expect(panel.getByText('7.92 kWh')).toBeVisible();
  await expect(panel.getByText('5.346 kg CO₂')).toBeVisible();
  await expect(panel.getByText('Emissions (CO2 only)')).toBeVisible();
  await expect(panel.getByText('Partial', { exact: true })).toBeVisible(); // an interval was excluded
  await expect(panel.getByText('0.675 kg/kWh · IN-CEA-V22-FY2025-26 · published · latest available')).toBeVisible();
  await panel.getByText('1 interval(s) excluded').click();
  await expect(panel.getByText('span 22m37s exceeds 5m0s')).toBeVisible();
  await expect(panel.getByText('no meter profile: readings are stored but not interpreted')).toBeVisible();
  await expect(panel.getByText('Not used: 0020')).toBeVisible();
  expect(requested).toContain('facility_id=fac-energy');
});

test('no readings shows an explanation, never zero', async ({ page }) => {
  await page.route('**/api/v1/telemetry/consumption**', route => route.fulfill({ json: { ...consumption, meters: [] } }));
  const panel = await openEnergyTab(page);
  await expect(panel.getByText('No meter readings were stored in this period')).toBeVisible();
  await expect(panel.getByText('0 kg CO₂')).toHaveCount(0);
});

test('API errors are shown, not hidden', async ({ page }) => {
  await page.route('**/api/v1/telemetry/consumption**', route => route.fulfill({ status: 503, json: { error: 'telemetry storage unavailable' } }));
  const panel = await openEnergyTab(page);
  await expect(panel.getByRole('alert')).toHaveText('telemetry storage unavailable');
});

test('saving a calculation posts the meter and period', async ({ page }) => {
  await page.route('**/api/v1/telemetry/consumption**', route => route.fulfill({ json: consumption }));
  let body: any;
  await page.route('**/api/v1/telemetry/emissions/calculate', route => {
    body = route.request().postDataJSON();
    return route.fulfill({ json: { ...consumption.meters[0], calculation_id: 'calc-1' } });
  });
  const panel = await openEnergyTab(page);
  await panel.getByRole('button', { name: 'Save calculation record' }).click();
  await expect(panel.getByRole('button', { name: 'Calculation saved' })).toBeDisabled();
  expect(body.facility_id).toBe('fac-energy');
  expect(body.meter_id).toBe('0001');
  expect(body.from).toBe(consumption.from);
  expect(body.to).toBe(consumption.to);
});

test('a facility without a gateway has no energy figures', async ({ page }) => {
  await page.route('**/api/v1/organisation/facilities', route => route.fulfill({ json: [{ ...facility, telemetry: undefined }] }));
  let called = false;
  await page.route('**/api/v1/telemetry/consumption**', route => { called = true; return route.fulfill({ json: consumption }); });
  const panel = await openEnergyTab(page);
  await expect(panel.getByText('No gateway is configured for this facility, so there is no metered consumption')).toBeVisible();
  expect(called).toBe(false);
});

test('custom local times are used exactly for calculation, refresh and save', async ({ page }) => {
  let selected: { from: string; to: string };
  await page.route('**/api/v1/telemetry/consumption**', route => {
    const q = new URL(route.request().url()).searchParams;
    selected = { from: q.get('from')!, to: q.get('to')! };
    return route.fulfill({ json: { ...consumption, ...selected } });
  });
  let saved: any;
  await page.route('**/api/v1/telemetry/emissions/calculate', route => {
    saved = route.request().postDataJSON();
    return route.fulfill({ json: { ...consumption.meters[0], calculation_id: 'custom-calc' } });
  });
  const panel = await openEnergyTab(page);
  await expect(panel.getByText('7.92 kWh')).toBeVisible();
  await panel.getByLabel('Start time', { exact: true }).fill('2026-12-23T09:00');
  await panel.getByLabel('End time', { exact: true }).fill('2026-12-23T12:30');
  await expect(panel.getByRole('button', { name: 'Save calculation record' })).toHaveCount(0);
  const expected = await page.evaluate(() => ({ from: new Date('2026-12-23T09:00').toISOString(), to: new Date('2026-12-23T12:30').toISOString() }));
  await panel.getByRole('button', { name: 'Calculate selected period' }).click();
  await expect(panel.getByText('7.92 kWh')).toBeVisible();
  expect(selected!).toEqual(expected);
  await panel.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(panel.getByText('7.92 kWh')).toBeVisible();
  expect(selected!).toEqual(expected);
  await panel.getByRole('button', { name: 'Save calculation record' }).click();
  await expect(panel.getByRole('button', { name: 'Calculation saved' })).toBeVisible();
  expect(saved).toMatchObject(expected);
  await panel.getByRole('button', { name: '1 h', exact: true }).click();
  await expect(panel.getByRole('button', { name: '1 h', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('button', { name: 'Save calculation record' })).toBeVisible();
});

test('custom period validation prevents invalid calculations', async ({ page }) => {
  await page.route('**/api/v1/telemetry/consumption**', route => route.fulfill({ json: consumption }));
  const panel = await openEnergyTab(page);
  const start = panel.getByLabel('Start time', { exact: true }), end = panel.getByLabel('End time', { exact: true });
  const calculate = panel.getByRole('button', { name: 'Calculate selected period' });
  await start.fill(''); await calculate.click();
  await expect(panel.getByRole('alert')).toHaveText('Choose both start and end times.');
  await start.fill('2026-12-24T12:00'); await end.fill('2026-12-23T12:00'); await calculate.click();
  await expect(panel.getByRole('alert')).toHaveText('Start time must be before end time.');
  await start.fill('2026-11-01T12:00'); await calculate.click();
  await expect(panel.getByRole('alert')).toHaveText('Choose a period of 31 days or less.');
  await start.fill('2099-01-01T12:00'); await end.fill('2099-01-02T12:00'); await calculate.click();
  await expect(panel.getByRole('alert')).toHaveText('End time cannot be in the future.');
  await expect(panel.getByRole('button', { name: 'Save calculation record' })).toHaveCount(0);
});
