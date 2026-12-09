import { expect, type Page } from '@playwright/test';

export const EMAIL = 'e2e-owner@shonchoy.test';

export async function signIn(page: Page): Promise<void> {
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

export async function skipOnboarding(page: Page): Promise<void> {
  // The profile arrives asynchronously after sign-in, so the modal can appear
  // a moment later; wait briefly before deciding it is not coming.
  const skip = page.getByRole('button', { name: 'Skip for now' });
  await skip.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
  if (await skip.isVisible().catch(() => false)) {
    await skip.click();
    await expect(skip).toBeHidden();
  }
}
