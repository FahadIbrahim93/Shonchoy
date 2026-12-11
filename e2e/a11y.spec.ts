import { expect, test } from '@playwright/test';
import { signIn, skipOnboarding } from './session';
import { scan } from './axe';

test('the sign-in gate has no WCAG A/AA violations', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: /sign in with google/i })).toBeVisible();
  expect(await scan(page)).toEqual([]);
});

test('the terms screen has no WCAG A/AA violations and records acceptance', async ({ page }) => {
  // A fresh owner per run, so the screen is always shown.
  await signIn(page, { email: `e2e-terms-${Date.now()}@shonchoy.test`, acceptTerms: false });
  const agree = page.getByRole('checkbox', { name: /I have read and agree/i });
  await expect(agree).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Agree and continue' })).toBeDisabled();
  expect(await scan(page), 'terms en').toEqual([]);
  await page.getByRole('button', { name: 'বাংলা', exact: true }).click();
  expect(await scan(page), 'terms bn').toEqual([]);
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await agree.check();
  await page.getByRole('button', { name: 'Agree and continue' }).click();
  await expect(page.getByRole('button', { name: 'Payments', exact: true })).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(agree).toBeHidden();
  await expect(page.getByRole('button', { name: 'Payments', exact: true })).toBeVisible({ timeout: 15_000 });
});

test('the legal pages have no WCAG A/AA violations in either language', async ({ page }) => {
  for (const path of ['/privacy?lang=en', '/privacy?lang=bn', '/terms?lang=en', '/terms?lang=bn']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await scan(page), path).toEqual([]);
  }
});

test('the onboarding dialog has no WCAG A/AA violations', async ({ page }) => {
  await signIn(page);
  await expect(
    page.getByRole('dialog', { name: 'Set up your business profile' })
  ).toBeVisible({ timeout: 15_000 });
  expect(await scan(page)).toEqual([]);
  await skipOnboarding(page);
});

test('the signed-in shop shell has no WCAG A/AA violations', async ({ page }) => {
  await signIn(page);
  await skipOnboarding(page);
  expect(await scan(page)).toEqual([]);

  await page.getByRole('button', { name: 'Payments', exact: true }).click();
  await expect(
    page.locator('section[aria-label="Day-end report"]')
  ).toContainText('৳0', { timeout: 15_000 });
  expect(await scan(page)).toEqual([]);
});

test('the remaining views have no WCAG A/AA violations', async ({ page }) => {
  await signIn(page);
  await skipOnboarding(page);

  for (const view of ['Invoices', 'Customers', 'Inventory', 'Analytics & AI']) {
    await page.getByRole('button', { name: view, exact: true }).click();
    expect(await scan(page), view).toEqual([]);
  }
});

test('the Bengali locale keeps the signed-in shell WCAG clean', async ({ page }) => {
  await signIn(page);
  await skipOnboarding(page);
  await page.getByRole('button', { name: 'বাংলা', exact: true }).click();
  expect(await scan(page), 'bn overview').toEqual([]);

  for (const view of ['ইনভয়েস', 'গ্রাহক', 'ইনভেন্টরি', 'বিশ্লেষণ ও এআই']) {
    await page.getByRole('button', { name: view, exact: true }).click();
    expect(await scan(page), `bn ${view}`).toEqual([]);
  }
});

const ACCENTS = [
  { label: 'Emerald', navClass: /bg-emerald-700/ },
  { label: 'Ocean Blue', navClass: /bg-blue-600/ },
  { label: 'Indigo', navClass: /bg-indigo-600/ },
  { label: 'Charcoal Slate', navClass: /bg-slate-700/ },
  { label: 'Amber Gold', navClass: /bg-amber-700/ },
];

test('every brand accent keeps the signed-in shell WCAG A/AA clean', async ({ page }) => {
  await signIn(page);
  await skipOnboarding(page);
  await page.getByRole('button', { name: 'Business & Account', exact: true }).click();

  const customization = page
    .locator('form')
    .filter({ has: page.getByRole('button', { name: 'Emerald', exact: true }) });

  for (const accent of ACCENTS) {
    await customization.getByRole('button', { name: accent.label, exact: true }).click();
    await customization.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.locator('aside [aria-current="page"]')).toHaveClass(
      accent.navClass,
      { timeout: 15_000 }
    );
    expect(await scan(page), accent.label).toEqual([]);
  }

  // Leave the synthetic profile on the default accent for later specs.
  await customization.getByRole('button', { name: 'Emerald', exact: true }).click();
  await customization.getByRole('button', { name: 'Save Changes' }).click();
  await expect(page.locator('aside [aria-current="page"]')).toHaveClass(
    /bg-emerald-700/,
    { timeout: 15_000 }
  );
});
