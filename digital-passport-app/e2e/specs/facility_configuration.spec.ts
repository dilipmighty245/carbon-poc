import { test, expect } from '@playwright/test';

const base = '/organisation/facilities/config-test/utility-intelligence';
// Isolated browser fixtures; the connected acceptance also uses real storage/MQTT.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('saurient_auth_token', 'fixture-token');
    localStorage.setItem('saurient_user_email', 'owner@example.test');
    localStorage.setItem('saurient_tenant_id', 'fixture-tenant');
    localStorage.setItem('saurient_user_role', 'Organisation Owner');
  });
  await page.route('**/api/v1/**', route => route.fulfill({ status: 503, json: { error: 'Unstubbed test endpoint' } }));
  await page.route('**/api/v1/organisation/facilities', route => route.fulfill({ json: [{ id: 'config-test', name: 'Configuration test', telemetry: { gateway_serial: 'UNLISTED-GATEWAY' } }] }));
  await page.route('**/api/v1/telemetry/latest?**', route => route.fulfill({ json: { status: 'no_data', readings: [] } }));
});

test('persists setup and assets across reload and shows conflict errors', async ({ page }) => {
  let setup = { id: 'config-test', revision: 0, industry: '', utilities: [] as string[] };
  let assets: Record<string, unknown>[] = [];
  await page.route('**/config-test/utility-configuration', async route => {
    if (route.request().method() === 'PUT') setup = { ...setup, ...route.request().postDataJSON(), revision: setup.revision + 1 };
    await route.fulfill({ json: setup });
  });
  await page.route('**/config-test/assets', async route => {
    if (route.request().method() === 'POST') {
      const asset = { ...route.request().postDataJSON(), id: 'asset-a', revision: 1 };
      assets.push(asset); await route.fulfill({ json: asset });
    } else await route.fulfill({ json: assets });
  });
  await page.route('**/config-test/meter-mappings', route => route.fulfill({ json: { bindings: [], revisions: [] } }));
  await page.goto(base + '/setup');
  await page.getByLabel('Industry', { exact: true }).fill('Pharmaceuticals');
  await page.getByLabel('Electrical energy', { exact: true }).check();
  await page.getByRole('button', { name: 'Save industry & utilities' }).click();
  await expect(page.getByText('Industry and utilities saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Industry', { exact: true })).toHaveValue('Pharmaceuticals');
  await page.getByRole('link', { name: 'Assets', exact: true }).click();
  await page.getByLabel('Asset name', { exact: true }).fill('Compressor');
  await page.getByLabel('Installation location', { exact: true }).fill('Room A');
  await page.getByLabel('Utility', { exact: true }).selectOption('electrical');
  await page.getByRole('button', { name: 'Save asset', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Compressor', exact: true })).toBeVisible();
  await page.route('**/config-test/assets/asset-a', route => route.fulfill({ status: 409, json: { error: 'configuration changed; reload before saving' } }));
  await page.getByRole('button', { name: 'Edit Compressor' }).click();
  await page.getByLabel('Asset name', { exact: true }).fill('Changed');
  await page.getByRole('button', { name: 'Save asset', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('configuration changed');
  await expect(page.getByLabel('Asset name', { exact: true })).toHaveValue('Changed');
});

test('previews manual mapping with units and preserves explicit activation', async ({ page }) => {
  await page.route('**/config-test/utility-configuration', route => route.fulfill({ json: { revision: 1, industry: 'Manufacturing', utilities: ['electrical'] } }));
  await page.route('**/config-test/assets', route => route.fulfill({ json: [{ id: 'asset-a', name: 'Pump', location: 'Room', utility: 'electrical', revision: 1, archived: false }] }));
  let mappingWrites = 0;
  await page.route('**/config-test/meter-mappings', route => {
    if (route.request().method() !== 'GET') mappingWrites++;
    return route.fulfill({ json: { bindings: [], revisions: [] } });
  });
  await page.route('**/config-test/meter-mappings/preview', route => {
    const body = route.request().postDataJSON();
    expect(body.definition.field).toBe('Counter');
    expect(body.definition.unit).toBe('Wh');
    expect(body.definition.multiplier).toBe(2);
    expect(body.definition.asset_id).toBe('asset-a');
    return route.fulfill({ json: { meter_id: '7', valid_quantity: 4, unit: 'kWh', interval_counts: { ok: 2 }, assumptions: [] } });
  });
  await page.goto(base + '/mappings');
  await page.getByLabel('Meter ID (DEVID)', { exact: true }).fill('7');
  await page.getByLabel('Measured asset', { exact: true }).selectOption('asset-a');
  await page.getByLabel('Cumulative register field', { exact: true }).fill('Counter');
  await page.getByLabel('Register unit', { exact: true }).selectOption('Wh');
  await page.getByLabel('Equipment multiplier (CT/PT)', { exact: true }).fill('2');
  await page.getByLabel('Maximum rate (kW)', { exact: true }).fill('100');
  await page.getByRole('button', { name: 'Preview mapping', exact: true }).click();
  await expect(page.getByText('4 kWh', { exact: false })).toBeVisible();
  expect(mappingWrites).toBe(0);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
});

test('read-only users can view saved records but cannot submit changes', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('saurient_user_role', 'Operator'));
  await page.route('**/config-test/utility-configuration', route => route.fulfill({ json: { revision: 1, industry: 'Manufacturing', utilities: ['electrical'] } }));
  await page.route('**/config-test/assets', route => route.fulfill({ json: [] }));
  await page.route('**/config-test/meter-mappings', route => route.fulfill({ json: { bindings: [], revisions: [] } }));
  await page.goto(base + '/setup');
  await expect(page.getByLabel('Industry', { exact: true })).toHaveValue('Manufacturing');
  await expect(page.getByRole('button', { name: 'Save industry & utilities' })).toBeDisabled();
});
