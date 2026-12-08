import { expect, test, type Page } from '@playwright/test';

const EMAIL = 'e2e-owner@shonchoy.test';

async function signIn(page: Page): Promise<void> {
  await page.goto('/');

  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: /sign in with google/i }).click();
  const popup = await popupPromise;
  await popup.waitForLoadState('domcontentloaded');

  const addAccount = popup.getByRole('button', { name: /add new account/i });
  if (await addAccount.isVisible().catch(() => false)) {
    await addAccount.click();
    await popup.locator('#email-input').fill(EMAIL);
    await popup.locator('#display-name-input').fill('E2E Owner');
    await popup.getByRole('button', { name: /sign in with google\.com/i }).click();
  } else {
    await popup.getByText(EMAIL, { exact: false }).click();
  }

  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible({ timeout: 30_000 });
}

test('google sign-in against the auth emulator reaches the shop shell', async ({ page }) => {
  await signIn(page);
  await expect(page.getByText(EMAIL).first()).toBeVisible();
});

test('the payments view loads server-computed totals and the day-end report', async ({ page }) => {
  await signIn(page);

  const skip = page.getByRole('button', { name: 'Skip for now' });
  if (await skip.isVisible().catch(() => false)) await skip.click();
  await expect(skip).toBeHidden();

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
