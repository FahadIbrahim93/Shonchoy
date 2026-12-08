import { expect, test } from '@playwright/test';
import { EMAIL, signIn, skipOnboarding } from './session';

test('google sign-in against the auth emulator reaches the shop shell', async ({ page }) => {
  await signIn(page);
  await expect(page.getByText(EMAIL).first()).toBeVisible();
});

test('the payments view loads server-computed totals and the day-end report', async ({ page }) => {
  await signIn(page);
  await skipOnboarding(page);

  await page.getByRole('button', { name: 'Payments', exact: true }).click();

  const totals = page.locator('section[aria-label="All-time collections (after refunds)"]');
  await expect(totals).toBeVisible();
  // A fresh synthetic shop has no receipts; the number must come from the
  // server endpoint, not from an empty listener window.
  await expect(totals).toContainText('৳0', { timeout: 15_000 });
  await expect(page.getByRole('alert')).toHaveCount(0);

  await expect(page.locator('section[aria-label="Day-end report"]')).toContainText('৳0', {
    timeout: 15_000,
  });
});
