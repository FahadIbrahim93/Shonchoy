import { expect, test } from '@playwright/test';

const EMAIL = 'e2e-owner@shonchoy.test';

test('google sign-in against the auth emulator reaches the shop shell', async ({ page }) => {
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
  await expect(page.getByText(EMAIL).first()).toBeVisible();
});
