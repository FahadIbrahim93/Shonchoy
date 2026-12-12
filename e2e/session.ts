import { expect, type Page } from '@playwright/test';

export const EMAIL = 'e2e-owner@shonchoy.test';

export async function signIn(
  page: Page,
  options: { email?: string; acceptTerms?: boolean } = {}
): Promise<void> {
  const email = options.email ?? EMAIL;
  await page.goto('/');

  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: /sign in with google/i }).click();
  const popup = await popupPromise;
  await popup.waitForLoadState('domcontentloaded');

  const addAccount = popup.getByRole('button', { name: /add new account/i });
  if (await addAccount.isVisible().catch(() => false)) {
    await addAccount.click();
    await popup.locator('#email-input').fill(email);
    await popup.locator('#display-name-input').fill('E2E Owner');
    await popup.getByRole('button', { name: /sign in with google\.com/i }).click();
  } else {
    await popup.getByText(email, { exact: false }).click();
  }

  if (options.acceptTerms === false) return;
  await acceptTerms(page);
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible({ timeout: 30_000 });
}

/** First sign-in shows the terms screen; later sign-ins of the same owner skip it. */
export async function acceptTerms(page: Page): Promise<void> {
  const agree = page.getByRole('checkbox', { name: /I have read and agree/i });
  const shell = page.getByRole('button', { name: 'Payments', exact: true });
  await expect(agree.or(shell)).toBeVisible({ timeout: 30_000 });
  if (await agree.isVisible().catch(() => false)) {
    await agree.check();
    await page.getByRole('button', { name: 'Agree and continue' }).click();
    await expect(agree).toBeHidden({ timeout: 15_000 });
  }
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
