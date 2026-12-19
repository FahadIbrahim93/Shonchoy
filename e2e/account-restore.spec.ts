import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Account JSON restore while Workspace screens are off (A4).
// Each test signs in a fresh synthetic owner through the Auth emulator popup,
// so the destination shop starts empty. Firestore is the loopback emulator;
// records are written only through the emulator's admin REST with synthetic data.

const FIRESTORE = 'http://127.0.0.1:8080/v1/projects/demo-shonchoy/databases/(default)/documents';
const ADMIN = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

async function signInFreshOwner(page: Page, label: string): Promise<string> {
  const email = `restore-${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@shonchoy.test`;
  await page.goto('/');
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: /sign in with google/i }).click();
  const popup = await popupPromise;
  await popup.waitForLoadState('domcontentloaded');
  await popup.getByRole('button', { name: /add new account/i }).click();
  await popup.locator('#email-input').fill(email);
  await popup.locator('#display-name-input').fill('Restore Owner');
  await popup.getByRole('button', { name: /sign in with google\.com/i }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible({ timeout: 30_000 });
  const skip = page.getByRole('button', { name: 'Skip for now' });
  await skip.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
  if (await skip.isVisible().catch(() => false)) await skip.click();

  const accounts = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-shonchoy/accounts:query',
    { method: 'POST', headers: ADMIN, body: '{}' }
  ).then((r) => r.json());
  const found = (accounts.userInfo ?? []).find((u: { email: string }) => u.email === email);
  expect(found, 'fresh synthetic owner exists in the Auth emulator').toBeTruthy();
  return found.localId as string;
}

async function openAccount(page: Page) {
  await page.getByRole('button', { name: 'Business & Account', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Restore JSON backup' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Google Workspace', exact: true })).toHaveCount(0);
}

function backupFor(uid: string, tag: string) {
  const at = '2026-12-01T04:00:00.000Z';
  return {
    version: 2,
    exportedAt: at,
    businessProfile: { uid },
    items: [{ id: `itm-${tag}`, name: `Restored rice ${tag}`, sku: `RS-${tag}`, category: 'Synthetic', quantity: 8, price: 100, lowStockThreshold: 1, updatedAt: at }],
    customers: [{ id: `cus-${tag}`, name: `Restored Buyer ${tag}`, phone: '01700000000', currentAddress: 'Dhaka', addressHistory: [], createdAt: at, updatedAt: at }],
    invoices: [{
      id: `inv-${tag}`, invoiceNumber: 'INV-2026-1001', customerId: `cus-${tag}`, customerName: `Restored Buyer ${tag}`,
      items: [{ itemId: `itm-${tag}`, name: `Restored rice ${tag}`, sku: `RS-${tag}`, quantity: 2, price: 100 }],
      subtotal: 200, vatRate: 0, vat: 0, total: 200, paid: true, amountPaid: 200, paymentMethod: 'cash', createdAt: at,
    }],
    payments: [],
    creditNotes: [],
  };
}

const jsonFile = (name: string, text: string) => ({ name, mimeType: 'application/json', buffer: Buffer.from(text) });

async function chooseBackup(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  await page.getByTestId('account-restore-file').setInputFiles(file);
}

async function ownerCount(uid: string, collection: string): Promise<number> {
  const res = await fetch(`${FIRESTORE}:runQuery`, {
    method: 'POST',
    headers: ADMIN,
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collection }],
        where: { fieldFilter: { field: { fieldPath: 'ownerId' }, op: 'EQUAL', value: { stringValue: uid } } },
      },
    }),
  });
  const rows = (await res.json()) as Array<{ document?: unknown }>;
  return rows.filter((row) => row.document).length;
}

test('Account offers JSON restore while Workspace screens are off, and a restore refreshes the ledger', async ({ page }) => {
  const uid = await signInFreshOwner(page, 'ok');
  await openAccount(page);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Store Backup (JSON)' }).click();
  const exported = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
  expect(exported.businessProfile.uid).toBe(uid);

  const tag = uid.slice(0, 6);
  const backup = backupFor(uid, tag);
  let confirmText = '';
  page.once('dialog', async (dialog) => {
    confirmText = dialog.message();
    await dialog.accept();
  });
  const restoreResponse = page.waitForResponse((r) => r.url().includes('/api/v1/restore'));
  await chooseBackup(page, jsonFile('backup.json', JSON.stringify(backup)));
  expect((await restoreResponse).status()).toBe(200);
  expect(confirmText).toContain('1 items, 1 customers, 1 invoices');
  await expect(page.getByText('Ledger restored from backup.')).toBeVisible();

  // The live listeners refresh without a reload.
  await page.getByRole('button', { name: 'Inventory', exact: true }).click();
  await expect(page.getByText(`Restored rice ${tag}`).first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Invoices', exact: true }).click();
  await expect(page.getByText('INV-2026-1001').first()).toBeVisible({ timeout: 15_000 });

  // Duplicate / retried restore of the same file changes nothing.
  await openAccount(page);
  page.once('dialog', (dialog) => dialog.accept());
  const retry = page.waitForResponse((r) => r.url().includes('/api/v1/restore'));
  await chooseBackup(page, jsonFile('backup.json', JSON.stringify(backup)));
  expect(await (await retry).json()).toEqual({ restored: false });
  await expect(page.getByText('This backup was already restored.')).toBeVisible();
  expect(await ownerCount(uid, 'items')).toBe(1);
  expect(await ownerCount(uid, 'invoices')).toBe(1);
});

test('declining the confirmation sends no restore request', async ({ page }) => {
  const uid = await signInFreshOwner(page, 'decline');
  await openAccount(page);
  let requests = 0;
  page.on('request', (r) => { if (r.url().includes('/api/v1/restore')) requests += 1; });
  page.once('dialog', (dialog) => dialog.dismiss());
  await chooseBackup(page, jsonFile('backup.json', JSON.stringify(backupFor(uid, 'dec'))));
  await page.waitForTimeout(1000);
  expect(requests).toBe(0);
  expect(await ownerCount(uid, 'items')).toBe(0);
});

test('malformed JSON and an oversized file are refused before any request', async ({ page }) => {
  const uid = await signInFreshOwner(page, 'bad');
  await openAccount(page);
  let requests = 0;
  page.on('request', (r) => { if (r.url().includes('/api/v1/restore')) requests += 1; });

  await chooseBackup(page, jsonFile('broken.json', '{not json'));
  await expect(page.getByText('This file is not valid JSON. Choose a Shonchoy JSON backup.')).toBeVisible();

  await chooseBackup(page, jsonFile('huge.json', '{"padding":"' + 'a'.repeat(4 * 1024 * 1024) + '"}'));
  await expect(page.getByText('Backup file exceeds 4 MB. Choose a smaller JSON backup.')).toBeVisible();

  expect(requests).toBe(0);
  expect(await ownerCount(uid, 'items')).toBe(0);
});

test('another shop\'s backup is refused by the server and writes nothing', async ({ page }) => {
  const uid = await signInFreshOwner(page, 'owner');
  await openAccount(page);
  page.once('dialog', (dialog) => dialog.accept());
  const response = page.waitForResponse((r) => r.url().includes('/api/v1/restore'));
  await chooseBackup(page, jsonFile('other.json', JSON.stringify(backupFor('someone-else-shop', 'oth'))));
  expect((await response).status()).toBe(409);
  await expect(page.getByText('Choose a backup belonging to this shop.')).toBeVisible();
  expect(await ownerCount(uid, 'items')).toBe(0);
});

test('a backup that fails server validation writes nothing', async ({ page }) => {
  const uid = await signInFreshOwner(page, 'invalid');
  await openAccount(page);
  const backup = backupFor(uid, 'inv');
  backup.invoices[0].total = 999;
  page.once('dialog', (dialog) => dialog.accept());
  const response = page.waitForResponse((r) => r.url().includes('/api/v1/restore'));
  await chooseBackup(page, jsonFile('invalid.json', JSON.stringify(backup)));
  expect((await response).status()).toBe(409);
  await expect(page.getByText('This backup failed the server checks. No records were restored.')).toBeVisible();
  expect(await ownerCount(uid, 'items')).toBe(0);
  expect(await ownerCount(uid, 'invoices')).toBe(0);
});

test('restoring into a shop that already has records is refused and keeps them', async ({ page }) => {
  const uid = await signInFreshOwner(page, 'full');
  await page.getByRole('button', { name: 'Inventory', exact: true }).click();
  await page.getByRole('button', { name: 'Add Item' }).click();
  await page.getByPlaceholder('e.g. Kalijira Aromatic Rice (25kg)').fill('Existing item');
  await page.getByPlaceholder('SHN-RICE-025').fill('EXIST-1');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Existing item').first()).toBeVisible({ timeout: 15_000 });

  await openAccount(page);
  page.once('dialog', (dialog) => dialog.accept());
  const response = page.waitForResponse((r) => r.url().includes('/api/v1/restore'));
  await chooseBackup(page, jsonFile('backup.json', JSON.stringify(backupFor(uid, 'full'))));
  expect((await response).status()).toBe(409);
  await expect(page.getByText('Full restore requires an empty shop ledger.')).toBeVisible();
  expect(await ownerCount(uid, 'items')).toBe(1);
  expect(await ownerCount(uid, 'invoices')).toBe(0);
});

test('an expired session is refused and writes nothing', async ({ page }) => {
  const uid = await signInFreshOwner(page, 'expired');
  await openAccount(page);
  await page.route('**/api/v1/restore', (route) =>
    route.continue({ headers: { ...route.request().headers(), authorization: 'Bearer expired.or.forged.token' } })
  );
  page.once('dialog', (dialog) => dialog.accept());
  const response = page.waitForResponse((r) => r.url().includes('/api/v1/restore'));
  await chooseBackup(page, jsonFile('backup.json', JSON.stringify(backupFor(uid, 'exp'))));
  expect((await response).status()).toBe(401);
  await expect(page.getByText('Your session has expired. Please sign in again, then retry the restore.')).toBeVisible();
  expect(await ownerCount(uid, 'items')).toBe(0);
});
