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
