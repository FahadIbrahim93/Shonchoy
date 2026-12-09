import { expect, test } from '@playwright/test';
import { signIn, skipOnboarding } from './session';
import { scan } from './axe';

test('the Workspace screens are WCAG clean once the shop enables them', async ({ page }) => {
  await signIn(page);
  await skipOnboarding(page);

  await page.getByRole('button', { name: 'Business & Account', exact: true }).click();
  const launchForm = page
    .locator('form')
    .filter({ has: page.getByRole('checkbox', { name: /Enable Google Workspace screens/ }) });
  await launchForm.getByRole('checkbox').check();
  await launchForm.getByRole('button', { name: 'Save Changes' }).click();

  const nav = page.getByRole('button', { name: 'Google Workspace', exact: true });
  await expect(nav).toBeVisible({ timeout: 15_000 });
  await nav.click();
  await expect(
    page.getByRole('heading', { name: 'Google Workspace Ecosystem' })
  ).toBeVisible();
  expect(await scan(page), 'workspace sheets & drive').toEqual([]);

  await page.getByRole('button', { name: 'Docs & Reports' }).click();
  expect(await scan(page), 'workspace docs').toEqual([]);

  await page.getByRole('button', { name: 'Gmail, Calendar & Tasks' }).click();
  expect(await scan(page), 'workspace comms').toEqual([]);
});