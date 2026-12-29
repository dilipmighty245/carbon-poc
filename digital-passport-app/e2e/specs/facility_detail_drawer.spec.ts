import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('saurient_auth_token', 'drawer-test-session');
    localStorage.setItem('saurient_user_email', 'owner@example.test');
    localStorage.setItem('saurient_user_role', 'Organisation Owner');
    localStorage.setItem('saurient_tenant_id', 'drawer-test-org');
  });
  await page.route('**/api/v1/organisation/facilities', route => route.fulfill({ json: [
    { id: 'fac-with-source', name: 'Connected plant', type: 'Production Facility', country: 'India',
      emissions: '0 tCO₂e', data_completeness: 40, process_tree: [],
      telemetry: { device: 'SaurEdge/WG-05', host: 'broker.example.test', port: 8883, tls: true, username: 'edge',
        password_configured: true, topic: 'INSTRUTEL/MBIOT_ETH/09001/EMS', gateway_serial: '09001', qos: 0 } },
    { id: 'fac-no-source', name: 'Unconnected plant', type: 'Production Facility', country: 'Ghana',
      emissions: '0 tCO₂e', data_completeness: 0, process_tree: [] },
  ] }));
});

test('unknown values are not shown as zero', async ({ page }) => {
  await page.goto('/organisation?tab=facilities');
  await expect(page.getByRole('heading', { name: 'Connected plant', exact: true })).toBeVisible();
  await expect(page.getByText('0 tCO₂e')).toHaveCount(0);
  // Saved profile percentages are not a measurement of telemetry coverage.
  await expect(page.getByText('40%')).toHaveCount(0);
  await expect(page.getByText('No telemetry source configured.')).toBeVisible();
  await expect(page.getByText('0 mapped processes · 1 configured gateway')).toBeVisible();
});

test('drawer shows source configuration without exposing the password', async ({ page }) => {
  await page.goto('/organisation?tab=facilities');
  await page.getByRole('heading', { name: 'Connected plant', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Overview', selected: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Source' }).click();
  await expect(page.getByText('broker.example.test:8883')).toBeVisible();
  await expect(page.getByText('Configured (not shown)')).toBeVisible();
  await expect(page.getByText('Raw · receipt time')).toBeVisible();
  await page.getByRole('tab', { name: 'Hierarchy' }).click();
  await expect(page.getByText('No processes, lines or meters are mapped')).toBeVisible();
  await page.getByRole('button', { name: 'Close facility details' }).click();

  await page.getByRole('heading', { name: 'Unconnected plant', exact: true }).click();
  await page.getByRole('tab', { name: 'Source' }).click();
  await expect(page.getByText('No gateway is configured for this facility')).toBeVisible();
});
