import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { signIn, skipOnboarding } from './session';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function scan(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  return results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    targets: v.nodes.flatMap((n) => n.target),
  }));
}

test('the sign-in gate has no WCAG A/AA violations', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: /sign in with google/i })).toBeVisible();
  expect(await scan(page)).toEqual([]);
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
