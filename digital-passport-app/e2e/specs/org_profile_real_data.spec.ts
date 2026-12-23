import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('saurient_auth_token', 'profile-test-session');
    localStorage.setItem('saurient_user_email', 'owner@example.test');
    localStorage.setItem('saurient_user_role', 'Organisation Owner');
    localStorage.setItem('saurient_tenant_id', 'profile-test-org');
  });
});

test('shows only what the organisation provided; the rest is marked not provided', async ({ page }) => {
  await page.route('**/api/v1/organisation/profile', route => route.fulfill({ json: {
    legalName: 'Kumasi Cocoa Ltd', tradingName: '', organisationId: 'org_kumasi', registrationNumber: 'CS-12345',
    countryOfIncorporation: 'Ghana', status: 'Pending Verification',
    primaryContact: { name: 'Ama Boateng', title: '', email: 'ama@example.test', phone: '' },
    boundary: { baseYear: '2025' }, verification: {},
  } }));
  await page.goto('/organisation?tab=profile');
  await expect(page.getByRole('heading', { name: 'Kumasi Cocoa Ltd' })).toBeVisible();
  await expect(page.getByText('Pending Verification').first()).toBeVisible();
  await expect(page.getByText('CS-12345')).toBeVisible();
  await expect(page.getByText('ama@example.test')).toBeVisible();
  await expect(page.getByText('Not provided').first()).toBeVisible();
  await expect(page.getByText('Not verified')).toBeVisible();
  // Nothing invented: no sample company, certificate, accreditation or audit rows.
  for (const invented of ['Saurient Carbon Processing', 'Bureau Veritas', 'Meridian Assurance', '0x8f3a', 'AUD-2026', 'Lena Hoffmann', 'UKAS 0009']) {
    await expect(page.getByText(invented)).toHaveCount(0);
  }
  await expect(page.getByText('No audit records are available')).toBeVisible();
  await expect(page.getByText('Operational Control')).toHaveCount(0); // boundary default is not displayed unless saved
});

test('an organisation with no saved profile gets an empty profile and a prompt', async ({ page }) => {
  await page.route('**/api/v1/organisation/profile', route => route.fulfill({ status: 404, json: { error: 'profile not found' } }));
  await page.goto('/organisation?tab=profile');
  await expect(page.getByText('No organisation profile has been saved yet')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Organisation name not set' })).toBeVisible();
  await expect(page.getByText('Not set up').first()).toBeVisible();
  await expect(page.getByText('Saurient Carbon Processing')).toHaveCount(0);
});

test('a server failure is reported instead of falling back to sample data', async ({ page }) => {
  await page.route('**/api/v1/organisation/profile', route => route.fulfill({ status: 503, json: { error: 'down' } }));
  await page.goto('/organisation?tab=profile');
  await expect(page.getByRole('alert').filter({ hasText: 'could not be loaded from the server' })).toBeVisible();
  await expect(page.getByText('Saurient Carbon Processing')).toHaveCount(0);
});

test('facilities: a failed load is an error, not "No Operating Facilities Registered"', async ({ page }) => {
  await page.route('**/api/v1/organisation/facilities', route => route.fulfill({ status: 503, json: { error: 'down' } }));
  await page.goto('/organisation?tab=facilities');
  await expect(page.getByRole('alert').filter({ hasText: 'could not be loaded from the server' })).toBeVisible();
  await expect(page.getByText('Facilities unavailable')).toBeVisible();
  await expect(page.getByText('No Operating Facilities Registered')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add First Facility' })).toHaveCount(0);
});

test('facilities: a real empty organisation still offers to add the first facility', async ({ page }) => {
  await page.route('**/api/v1/organisation/facilities', route => route.fulfill({ json: [] }));
  await page.goto('/organisation?tab=facilities');
  await expect(page.getByText('No Operating Facilities Registered')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add First Facility' })).toBeVisible();
});
