import { expect, test } from '@playwright/test';
import { signIn, skipOnboarding } from './session';

test('cancelling an invoice from the list reaches the cancelled state without an error', async ({
  page,
}) => {
  await signIn(page);
  await skipOnboarding(page);

  await page.getByRole('button', { name: 'Inventory', exact: true }).click();
  await page.getByRole('button', { name: 'Add Item' }).click();
  await page.getByPlaceholder('e.g. Kalijira Aromatic Rice (25kg)').fill('Cancel widget');
  await page.getByPlaceholder('SHN-RICE-025').fill('CANCEL-1');
  // A price no other spec uses keeps the invoice row identifiable.
  await page.locator('#item-price').fill('321');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Cancel widget').first()).toBeVisible({ timeout: 15_000 });

  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await page.getByRole('button', { name: 'Quick sale' }).click();
  await page.getByLabel('Find a product').fill('Cancel widget');
  await page.getByRole('button', { name: 'Add Cancel widget' }).click();
  await page
    .getByRole('checkbox', { name: 'Cash amount confirmed at the counter' })
    .check();
  await page.getByRole('button', { name: 'Save cash sale' }).click();
  await expect(page.getByRole('heading', { name: /^INV-2026-\d+$/ })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  await page.getByRole('button', { name: 'Invoices', exact: true }).click();
  const row = page.getByRole('row').filter({ hasText: '৳321' });
  await expect(row).toHaveCount(1);
  await row.getByTitle('Cancel').click();

  // The row moves to the cancelled status and the action disappears.
  await expect(row.getByTitle('Cancel')).toHaveCount(0, { timeout: 15_000 });
  await expect(row.getByText('Cancel', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // The cash collected at sale time is refunded, so net collections return to zero.
  await page.getByRole('button', { name: 'Payments', exact: true }).click();
  const collections = page.locator('section[aria-label="All-time collections (after refunds)"]');
  await expect(collections).toContainText('৳0', { timeout: 15_000 });
  await expect(collections).toContainText('−৳321');
});
