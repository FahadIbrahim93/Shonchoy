import { expect, test } from '@playwright/test';
import { signIn, skipOnboarding } from './session';

// A2: cancelling an invoice opens a confirmation dialog. Nothing is cancelled
// until the owner types a reason, chooses the refund method and confirms.
test('cancelling an invoice asks for confirmation, a reason and the refund method', async ({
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
  const cancelButton = row.getByRole('button', { name: /^Cancel invoice INV-/ });
  const dialog = page.getByTestId('cancel-invoice-dialog');

  // The click only opens the dialog; the invoice is still active.
  await cancelButton.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: /^Cancel invoice INV-/ })).toBeVisible();
  await expect(dialog.getByRole('radio')).toHaveCount(3);
  for (const radio of await dialog.getByRole('radio').all()) {
    await expect(radio).not.toBeChecked();
  }

  // "Keep invoice" closes the dialog without cancelling.
  await dialog.locator('button:not([aria-label])', { hasText: 'Keep invoice' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(cancelButton).toHaveCount(1);

  // Confirm without a reason or refund method is blocked inside the dialog.
  await cancelButton.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel invoice', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('at least 3 characters');
  await dialog.getByLabel('Reason (at least 3 characters)').fill('Customer returned the goods');
  await dialog.getByRole('button', { name: 'Cancel invoice', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('refund method');
  await expect(dialog).toBeVisible();

  // Only the explicit confirm, with reason and chosen refund method, cancels.
  await dialog.getByRole('radio', { name: 'Cash' }).check();
  await dialog.getByRole('button', { name: 'Cancel invoice', exact: true }).click();
  await expect(dialog).toHaveCount(0, { timeout: 15_000 });

  // The row moves to the cancelled status and the action disappears.
  await expect(cancelButton).toHaveCount(0, { timeout: 15_000 });
  await expect(row.getByText('Cancel', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // The cash collected at sale time is refunded, so net collections return to zero.
  await page.getByRole('button', { name: 'Payments', exact: true }).click();
  const collections = page.locator('section[aria-label="All-time collections (after refunds)"]');
  await expect(collections).toContainText('৳0', { timeout: 15_000 });
  await expect(collections).toContainText('−৳321');
});
