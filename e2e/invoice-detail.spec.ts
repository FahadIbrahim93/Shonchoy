import { expect, test } from '@playwright/test';
import { signIn, skipOnboarding } from './session';
import { scan } from './axe';

test('a quick sale created through the UI shows a WCAG-clean invoice sheet', async ({ page }) => {
  await signIn(page);
  await skipOnboarding(page);

  await page.getByRole('button', { name: 'Inventory', exact: true }).click();
  await page.getByRole('button', { name: 'Add Item' }).click();
  await page.getByPlaceholder('e.g. Kalijira Aromatic Rice (25kg)').fill('Property widget');
  await page.getByPlaceholder('SHN-RICE-025').fill('PROP-1');
  expect(await scan(page), 'item form').toEqual([]);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Property widget').first()).toBeVisible({ timeout: 15_000 });

  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await page.getByRole('button', { name: 'Quick sale' }).click();
  await page.getByLabel('Find a product').fill('Property widget');
  await page.getByRole('button', { name: 'Add Property widget' }).click();
  await page
    .getByRole('checkbox', { name: 'Cash amount confirmed at the counter' })
    .check();
  expect(await scan(page), 'quick sale').toEqual([]);
  await page.getByRole('button', { name: 'Save cash sale' }).click();

  await expect(page.getByRole('heading', { name: /^INV-2026-\d+$/ })).toBeVisible({
    timeout: 15_000,
  });
  expect(await scan(page), 'invoice sheet').toEqual([]);

  // Receipts: an 80 mm roll prints only the receipt; WhatsApp opens with it typed in.
  await page.evaluate(() => {
    const w = window as unknown as { __opened: string[] };
    w.__opened = [];
    window.print = () => undefined;
    window.open = ((url: string) => {
      w.__opened.push(String(url));
      return null;
    }) as typeof window.open;
  });
  await page.getByLabel('Paper size').selectOption('80');
  await page.getByRole('button', { name: 'Print', exact: true }).click();
  await expect(page.locator('html')).toHaveClass(/printing-receipt/);
  await page.emulateMedia({ media: 'print' });
  const receipt = page.locator('.receipt-print-root');
  await expect(receipt).toBeVisible();
  await expect(receipt).toContainText('Property widget');
  await expect(receipt).toContainText('Thank you for shopping with us.');
  await expect(page.getByRole('heading', { name: /^INV-2026-\\d+$/ })).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await expect(page.locator('html')).not.toHaveClass(/printing-receipt/);
  await expect(receipt).toBeHidden();
  await page.getByRole('button', { name: 'WhatsApp', exact: true }).click();
  const opened = await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
  expect(opened).toHaveLength(1);
  expect(opened[0]).toMatch(/^https:\\/\\/wa\\.me\\/\\?text=/);
  expect(decodeURIComponent(opened[0].split('?text=')[1])).toContain('Property widget');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('heading', { name: /^INV-2026-\d+$/ })).toBeHidden();

  for (const view of ['Invoices', 'Inventory']) {
    await page.getByRole('button', { name: view, exact: true }).click();
    expect(await scan(page), `${view} populated`).toEqual([]);
  }

  await page.getByRole('button', { name: 'Payments', exact: true }).click();
  await expect(
    page.locator('section[aria-label="All-time collections (after refunds)"]')
  ).toContainText('৳500', { timeout: 15_000 });
  expect(await scan(page), 'Payments populated').toEqual([]);

  await page.getByRole('button', { name: 'Analytics & AI', exact: true }).click();
  expect(await scan(page), 'Analytics populated').toEqual([]);

  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  expect(await scan(page), 'Overview populated').toEqual([]);

  await page.getByRole('button', { name: 'Customers', exact: true }).click();
  await page.getByRole('button', { name: 'Add Customer' }).click();
  await page.getByPlaceholder('e.g. Rahman General Store').fill('Property buyer');
  await page.getByPlaceholder('+880 17XX-XXXXXX').fill('+880 1700-000000');
  expect(await scan(page), 'customer form').toEqual([]);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Property buyer')).toBeVisible({ timeout: 15_000 });
  expect(await scan(page), 'Customers populated').toEqual([]);
});