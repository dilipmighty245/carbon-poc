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
}

test('shows real metered consumption, emissions, factor and exclusions', async ({ page }) => {
  let requested = '';
  await page.route('**/api/v1/telemetry/consumption**', route => { requested = route.request().url(); return route.fulfill({ json: consumption }); });
  await openEnergyTab(page);
  await expect(page.getByText('DEVID 0001')).toBeVisible();
  await expect(page.getByText('7.92 kWh')).toBeVisible();
  await expect(page.getByText('5.346 kg CO₂')).toBeVisible();
  await expect(page.getByText('Emissions (CO2 only)')).toBeVisible();
  await expect(page.getByText('Partial', { exact: true })).toBeVisible(); // an interval was excluded
  await expect(page.getByText('0.675 kg/kWh · IN-CEA-V22-FY2025-26 · published · latest available')).toBeVisible();
  await page.getByText('1 interval(s) excluded').click();
  await expect(page.getByText('span 22m37s exceeds 5m0s')).toBeVisible();
  await expect(page.getByText('no meter profile: readings are stored but not interpreted')).toBeVisible();
  await expect(page.getByText('Not used: 0020')).toBeVisible();
  expect(requested).toContain('facility_id=fac-energy');
});

test('no readings shows an explanation, never zero', async ({ page }) => {
  await page.route('**/api/v1/telemetry/consumption**', route => route.fulfill({ json: { ...consumption, meters: [] } }));
  await openEnergyTab(page);
  await expect(page.getByText('No meter readings were stored in this period')).toBeVisible();
  await expect(page.getByText('0 kg CO₂')).toHaveCount(0);
});

test('API errors are shown, not hidden', async ({ page }) => {
  await page.route('**/api/v1/telemetry/consumption**', route => route.fulfill({ status: 503, json: { error: 'telemetry storage unavailable' } }));
  await openEnergyTab(page);
  await expect(page.getByRole('alert')).toHaveText('telemetry storage unavailable');
});

test('saving a calculation posts the meter and period', async ({ page }) => {
  await page.route('**/api/v1/telemetry/consumption**', route => route.fulfill({ json: consumption }));
  let body: any;
  await page.route('**/api/v1/telemetry/emissions/calculate', route => {
    body = route.request().postDataJSON();
    return route.fulfill({ json: { ...consumption.meters[0], calculation_id: 'calc-1' } });
  });
  await openEnergyTab(page);
  await page.getByRole('button', { name: 'Save calculation record' }).click();
  await expect(page.getByRole('button', { name: 'Calculation saved' })).toBeDisabled();
  expect(body.facility_id).toBe('fac-energy');
  expect(body.meter_id).toBe('0001');
});

test('a facility without a gateway has no energy figures', async ({ page }) => {
  await page.route('**/api/v1/organisation/facilities', route => route.fulfill({ json: [{ ...facility, telemetry: undefined }] }));
  let called = false;
  await page.route('**/api/v1/telemetry/consumption**', route => { called = true; return route.fulfill({ json: consumption }); });
  await openEnergyTab(page);
  await expect(page.getByText('No gateway is configured for this facility, so there is no metered consumption')).toBeVisible();
  expect(called).toBe(false);
});
