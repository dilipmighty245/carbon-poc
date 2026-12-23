import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('saurient_auth_token', 'loc-test-session');
    localStorage.setItem('saurient_user_email', 'owner@example.test');
    localStorage.setItem('saurient_user_role', 'Organisation Owner');
    localStorage.setItem('saurient_tenant_id', 'loc-test-org');
  });
  await page.route('**/api/v1/organisation/facilities', route => route.fulfill({ json: [
    { id: 'f1', name: 'Plant A', country: 'India', process_tree: [] },
    { id: 'f2', name: 'Plant B', country: 'India', process_tree: [] },
    { id: 'f3', name: 'Plant C', country: 'Ghana', process_tree: [] },
  ] }));
});

const INVENTED = ['West Africa Power Pool', 'DEFRA 2025', 'Ecoinvent', 'Annex I Declarant', 'Active Operating HQ', 'Primary CBAM Market', 'Netherlands', 'GHS (₵) / EUR (€)'];

test('unconfigured organisation sees an empty state, not invented settings', async ({ page }) => {
  await page.route('**/api/v1/organisation/localisation', route => route.fulfill({ status: 404, json: { error: 'localisation has not been configured for this organisation' } }));
  await page.goto('/organisation?tab=localisation');
  await expect(page.getByText('Localisation has not been configured')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Configure Localisation' })).toBeVisible();
  await expect(page.getByText('Regional Profile')).toHaveCount(0);
  for (const text of INVENTED) await expect(page.getByText(text)).toHaveCount(0);
  // Real jurisdictions come from the facilities the organisation registered.
  await expect(page.getByText('India', { exact: true })).toBeVisible();
  await expect(page.getByText('2 facilities')).toBeVisible();
  await expect(page.getByText('1 facility')).toBeVisible();
});

test('saved settings are shown as saved; unset fields say not provided', async ({ page }) => {
  await page.route('**/api/v1/organisation/localisation', route => route.fulfill({ json: {
    country: 'India (IN)', currency: 'INR (₹)', timezone: '', language: '', units: { energy: 'kWh' }, regulatory: {},
  } }));
  await page.goto('/organisation?tab=localisation');
  await expect(page.getByText('India (IN)')).toBeVisible();
  await expect(page.getByText('INR (₹)')).toBeVisible();
  await expect(page.getByText('Not provided').first()).toBeVisible();
  for (const text of INVENTED) await expect(page.getByText(text)).toHaveCount(0);
});

test('configuring sends exactly what was entered and shows it after saving', async ({ page }) => {
  await page.route('**/api/v1/organisation/localisation', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ status: 404, json: { error: 'not configured' } });
    const body = route.request().postDataJSON();
    return route.fulfill({ json: body });
  });
  let sent: any;
  await page.goto('/organisation?tab=localisation');
  page.on('request', r => { if (r.method() === 'PUT') sent = r.postDataJSON(); });
  await page.getByRole('button', { name: 'Configure Localisation' }).click();
  await expect(page.getByLabel('Primary Operating Country')).toHaveValue(''); // nothing pre-selected
  await page.getByRole('button', { name: 'India' }).click(); // template fills the form only
  await page.getByLabel('Reporting Currency').fill('INR (₹) test');
  await page.getByRole('button', { name: 'Save Settings' }).click();
  await expect(page.getByText('Localisation settings saved.')).toBeVisible();
  await expect(page.getByText('INR (₹) test')).toBeVisible();
  expect(sent.country).toBe('India (IN)');
  expect(sent.currency).toBe('INR (₹) test');
});

test('a failed save is reported and nothing is applied', async ({ page }) => {
  await page.route('**/api/v1/organisation/localisation', route => {
    if (route.request().method() === 'GET') return route.fulfill({ status: 404, json: { error: 'not configured' } });
    return route.fulfill({ status: 500, json: { error: 'boom' } });
  });
  await page.goto('/organisation?tab=localisation');
  await page.getByRole('button', { name: 'Configure Localisation' }).click();
  await page.getByLabel('Primary Operating Country').fill('Ghana');
  await page.getByRole('button', { name: 'Save Settings' }).click();
  await expect(page.getByRole('alert')).toContainText('could not be saved');
  await expect(page.getByText('Localisation settings saved.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('Localisation has not been configured')).toBeVisible(); // still unconfigured
});

test('country is required before saving', async ({ page }) => {
  await page.route('**/api/v1/organisation/localisation', route => route.fulfill({ status: 404, json: { error: 'not configured' } }));
  await page.goto('/organisation?tab=localisation');
  await page.getByRole('button', { name: 'Configure Localisation' }).click();
  await page.getByRole('button', { name: 'Save Settings' }).click();
  await expect(page.getByRole('alert')).toHaveText('Primary operating country is required.');
});

test('a server error is reported instead of showing guessed values', async ({ page }) => {
  await page.route('**/api/v1/organisation/localisation', route => route.fulfill({ status: 503, json: { error: 'down' } }));
  await page.goto('/organisation?tab=localisation');
  await expect(page.getByRole('alert').filter({ hasText: 'could not be loaded from the server' })).toBeVisible();
  await expect(page.getByText('Regional Profile')).toHaveCount(0);
});
