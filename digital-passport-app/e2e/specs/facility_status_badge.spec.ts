import { test, expect } from '@playwright/test';

const source = { device: 'SaurEdge/WG-05', host: 'broker.example.test', port: 1883, tls: false, username: 'edge',
  password_configured: true, topic: 'INSTRUTEL/MBIOT_ETH/09001/EMS', gateway_serial: '09001', qos: 0 };
const fac = (id: string, name: string, withSource = true) => ({ id, name, type: 'Production Facility', country: 'India',
  readiness: 'Awaiting Data', process_tree: [], ...(withSource ? { telemetry: source } : {}) });

const reading = (ageSeconds: number, extra: object = {}) => ({ id: 'r', source_id: 's', facility_id: 'f',
  received_at: new Date(Date.now() - ageSeconds * 1000).toISOString(), gateway_serial: '09001', meter_id: '0003',
  topic: 't', qos: 0, retained: false, duplicate: false, payload_base64: 'e30=', fields: { DEVID: '0003' }, ...extra });

// facility id -> API behaviour
const scenarios: Record<string, { status: number; body: object }> = {
  'fac-live': { status: 200, body: { status: 'received', stale_after_seconds: 120, readings: [reading(5)], subscription: { state: 'receiving' } } },
  'fac-stale': { status: 200, body: { status: 'stale', stale_after_seconds: 120, readings: [reading(900)], subscription: { state: 'subscribed' } } },
  'fac-wait': { status: 200, body: { status: 'waiting', stale_after_seconds: 120, readings: [], subscription: { state: 'subscribed' } } },
  'fac-connecting': { status: 200, body: { status: 'waiting', stale_after_seconds: 120, readings: [], subscription: { state: 'connecting' } } },
  'fac-badcred': { status: 200, body: { status: 'waiting', stale_after_seconds: 120, readings: [], subscription: { state: 'credential_error' } } },
  'fac-down': { status: 503, body: { error: 'telemetry database is not configured' } },
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('saurient_auth_token', 'status-test-session');
    localStorage.setItem('saurient_user_email', 'owner@example.test');
    localStorage.setItem('saurient_user_role', 'Organisation Owner');
    localStorage.setItem('saurient_tenant_id', 'status-test-org');
  });
  await page.route('**/api/v1/organisation/facilities', route => route.fulfill({ json: [
    fac('fac-live', 'Live plant'), fac('fac-stale', 'Stale plant'), fac('fac-wait', 'Waiting plant'),
    fac('fac-connecting', 'Connecting plant'), fac('fac-badcred', 'Bad credential plant'), fac('fac-down', 'Db down plant'),
    fac('fac-none', 'No source plant', false),
  ] }));
  await page.route('**/api/v1/telemetry/latest?**', route => {
    const id = new URL(route.request().url()).searchParams.get('facility_id')!;
    const s = scenarios[id];
    return route.fulfill({ status: s.status, json: s.body });
  });
});

const statusOf = (page: import('@playwright/test').Page, name: string) =>
  page.locator('div.group', { has: page.getByRole('heading', { name, exact: true }) }).getByTestId('facility-status');

test('badge reflects live telemetry state instead of the saved "Awaiting Data" label', async ({ page }) => {
  await page.goto('/organisation?tab=facilities');
  await expect(statusOf(page, 'Live plant')).toHaveAttribute('data-status', 'receiving');
  await expect(statusOf(page, 'Live plant')).toHaveText('Receiving');
  await expect(statusOf(page, 'Stale plant')).toHaveAttribute('data-status', 'stale');
  await expect(statusOf(page, 'Waiting plant')).toHaveAttribute('data-status', 'awaiting-first');
  await expect(statusOf(page, 'Connecting plant')).toHaveAttribute('data-status', 'connecting');
  await expect(statusOf(page, 'Bad credential plant')).toHaveAttribute('data-status', 'credential-error');
  await expect(statusOf(page, 'Db down plant')).toHaveAttribute('data-status', 'unavailable');
  await expect(statusOf(page, 'No source plant')).toHaveAttribute('data-status', 'no-source');
  // The static saved label is no longer shown anywhere.
  await expect(page.getByText('Awaiting Data', { exact: true })).toHaveCount(0);
});

test('only facilities with a source are polled, and the drawer explains the status', async ({ page }) => {
  const polled: string[] = [];
  page.on('request', r => { if (r.url().includes('/telemetry/latest')) polled.push(new URL(r.url()).searchParams.get('facility_id')!); });
  await page.goto('/organisation?tab=facilities');
  await expect(statusOf(page, 'Stale plant')).toHaveAttribute('data-status', 'stale');
  expect(polled).not.toContain('fac-none');
  expect(new Set(polled).size).toBe(6);

  await page.getByRole('heading', { name: 'Stale plant', exact: true }).click();
  await page.getByRole('tab', { name: 'Source' }).click();
  await expect(page.getByText(/Last reading 15 min ago \(server receipt time\)/)).toBeVisible();
});

test('invalid latest message is scoped to the delivery, not the whole facility', async ({ page }) => {
  await page.route('**/api/v1/telemetry/latest?**', route => route.fulfill({ json: {
    status: 'invalid', subscription: { state: 'receiving' }, readings: [reading(5, { parse_error: 'missing SNO' })],
  } }));
  await page.goto('/organisation?tab=facilities');
  await expect(statusOf(page, 'Live plant')).toHaveText('Latest message invalid');
  await expect(statusOf(page, 'Live plant')).toHaveAttribute('title', /missing SNO.*Other meter readings may still be available/);
});
