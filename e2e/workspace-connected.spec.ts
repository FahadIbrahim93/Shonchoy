import { expect, test, type Page } from '@playwright/test';
import { EMAIL, signIn, skipOnboarding } from './session';
import { scan } from './axe';

const SHEET_ID = 'LEDGERSHEET01';
const BACKUP_FILE_ID = 'backupjson1';

const DRIVE_FILES = [
  {
    id: BACKUP_FILE_ID,
    name: 'shonchoy-backup-2026-12-09.json',
    mimeType: 'application/json',
    modifiedTime: '2026-12-09T01:00:00.000Z',
    size: '2048',
    webViewLink: `https://drive.google.com/file/d/${BACKUP_FILE_ID}/view`,
  },
  {
    id: SHEET_ID,
    name: 'Shonchoy Ledger',
    mimeType: 'application/vnd.google-apps.spreadsheet',
    modifiedTime: '2026-12-08T10:00:00.000Z',
    webViewLink: `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`,
  },
];

const BACKUP = {
  exportedAt: '2026-12-09T01:00:00.000Z',
  backupType: 'shonchoy-backup',
  businessProfile: { businessName: 'Synthetic Shop' },
  items: [{ name: 'Synthetic widget', sku: 'SYN-1', quantity: 7, price: 120 }],
  customers: [
    { name: 'Synthetic buyer', phone: '+880 1700-000001', currentAddress: 'Dhaka' },
  ],
  invoices: [{ id: 'inv-1', total: 120, paid: true }],
  payments: [{ id: 'pay-1', amount: 120, method: 'cash' }],
  totals: {
    invoicesCount: 1,
    paymentsCount: 1,
    paidRevenueBDT: 120,
    unpaidReceivablesBDT: 0,
  },
};

const CALENDAR_EVENTS = [
  {
    id: 'event-1',
    summary: 'Synthetic due reminder',
    start: { date: '2026-12-12' },
    end: { date: '2026-12-13' },
  },
];

const SHEET_META = {
  spreadsheetId: SHEET_ID,
  spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${SHEET_ID}`,
  properties: { title: 'Shonchoy Ledger' },
  sheets: [
    { properties: { sheetId: 0, title: 'Invoices' } },
    { properties: { sheetId: 1, title: 'Inventory' } },
  ],
};

const PREVIEW_ROWS = [
  ['SKU', 'Name', 'Category', 'Qty', 'Price'],
  ['SYN-2', 'Synthetic imported widget', 'Tools', '12', '250'],
];

function json(body: unknown) {
  return { contentType: 'application/json', body: JSON.stringify(body) };
}

async function mockGoogleApis(page: Page): Promise<void> {
  await page.route('https://www.googleapis.com/**', (route) => {
    const url = new URL(route.request().url());
    if (
      url.pathname === `/drive/v3/files/${BACKUP_FILE_ID}` &&
      url.searchParams.get('alt') === 'media'
    ) {
      return route.fulfill(json(BACKUP));
    }
    if (url.pathname === '/drive/v3/files') {
      return route.fulfill(json({ files: DRIVE_FILES }));
    }
    if (url.pathname === '/calendar/v3/calendars/primary/events') {
      return route.fulfill(json({ items: CALENDAR_EVENTS }));
    }
    return route.fulfill(json({}));
  });

  await page.route('https://sheets.googleapis.com/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === `/v4/spreadsheets/${SHEET_ID}`) {
      return route.fulfill(json(SHEET_META));
    }
    if (url.pathname.includes('/values/')) {
      return route.fulfill(json({ values: PREVIEW_ROWS }));
    }
    return route.fulfill(json({}));
  });

  await page.route('https://tasks.googleapis.com/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/tasks/v1/users/@me/lists') {
      return route.fulfill(json({ items: [{ id: 'list-1', title: 'Collections' }] }));
    }
    if (url.pathname.endsWith('/tasks')) {
      return route.fulfill(
        json({
          items: [
            {
              id: 'task-1',
              title: 'Follow up: Synthetic buyer',
              status: 'needsAction',
              due: '2026-12-12T00:00:00.000Z',
            },
          ],
        })
      );
    }
    return route.fulfill(json({}));
  });

  await page.route('https://docs.googleapis.com/**', (route) =>
    route.fulfill(json({}))
  );
  await page.route('https://gmail.googleapis.com/**', (route) =>
    route.fulfill(json({}))
  );
}

async function selectEmulatorAccount(page: Page, buttonName: RegExp | string): Promise<void> {
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: buttonName }).first().click();
  const popup = await popupPromise;
  await popup.waitForLoadState('domcontentloaded');
  const addAccount = popup.getByRole('button', { name: /add new account/i });
  if (await addAccount.isVisible().catch(() => false)) {
    await addAccount.click();
    await popup.locator('#email-input').fill(EMAIL);
    await popup.locator('#display-name-input').fill('E2E Owner');
    await popup.getByRole('button', { name: /sign in with google\.com/i }).click();
    return;
  }
  await popup.getByText(EMAIL, { exact: false }).click();
}

test('the connected Workspace panels and backup inspector are WCAG clean', async ({ page }) => {
  await mockGoogleApis(page);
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
  await expect(page.getByRole('heading', { name: 'Google Workspace Ecosystem' })).toBeVisible();

  await selectEmulatorAccount(page, 'Sign in with Google');
  await expect(page.getByText('Workspace session active')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('shonchoy-backup-2026-12-09.json')).toBeVisible({
    timeout: 15_000,
  });
  expect(await scan(page), 'connected sheets & drive').toEqual([]);

  await page.getByPlaceholder('Paste Spreadsheet ID').fill(SHEET_ID);
  await page.getByRole('button', { name: 'Link Sheet', exact: true }).click();
  await expect(page.getByText(/Linked spreadsheet "Shonchoy Ledger"/)).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole('button', { name: 'Preview Tab Rows' }).click();
  await expect(page.getByText('Synthetic imported widget')).toBeVisible({ timeout: 15_000 });
  expect(await scan(page), 'connected sheets with preview rows').toEqual([]);

  await page.getByRole('button', { name: 'Inspect / Restore' }).click();
  await expect(
    page.getByRole('heading', { name: 'Drive Backup Snapshot Inspector' })
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Exported: 2026-12-09 01:00:00')).toBeVisible();
  expect(await scan(page), 'backup inspector modal').toEqual([]);
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Drive Backup Snapshot Inspector' })
  ).toBeHidden();

  await page.getByRole('button', { name: 'Docs & Reports' }).click();
  await expect(
    page.getByRole('heading', { name: 'Business Summary Report (Docs)' })
  ).toBeVisible();
  expect(await scan(page), 'connected docs').toEqual([]);

  await page.getByRole('button', { name: 'Gmail, Calendar & Tasks' }).click();
  await expect(page.getByText('Synthetic due reminder')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Follow up: Synthetic buyer')).toBeVisible({ timeout: 15_000 });
  expect(await scan(page), 'connected comms').toEqual([]);
});
