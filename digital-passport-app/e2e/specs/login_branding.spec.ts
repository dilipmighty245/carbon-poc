import { test, expect } from '@playwright/test';

test('login explains SaurGraph tenancy using the requested wording', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Powered by the SaurGraph Framework. Users, roles, and credential secrets are strictly partitioned under registered organisation tenants in the datamodel.', { exact: true })).toBeVisible();
});
