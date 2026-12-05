import { collected, due } from './invoiceBalance';
import type {
  Customer,
  InventoryItem,
  Invoice,
  Payment,
  ShonchoySummary,
  UserBusinessProfile,
} from '../types';
import { workspaceAuthorization, clearWorkspaceAccessToken } from './firebase';

export class WorkspaceApiError extends Error {
  status: number;
  authExpired: boolean;

  constructor(message: string, status: number, authExpired = false) {
    super(message);
    this.name = 'WorkspaceApiError';
    this.status = status;
    this.authExpired = authExpired;
  }
}

const VALID_GOOGLE_ID = /^[a-zA-Z0-9_-]{4,128}$/;

export function assertValidGoogleId(id: string, label: string): string {
  const cleaned = id.trim();
  if (!VALID_GOOGLE_ID.test(cleaned)) {
    throw new Error(`Invalid ${label} ID format.`);
  }
  return cleaned;
}

function safeSheetCell(val: string | number | boolean): string | number | boolean {
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  const str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function sanitizeEmailHeader(val: string): string {
  return val.replace(/[\r\n]+/g, ' ').trim();
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64UrlEncodeUtf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  return bytesToBase64(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function pilotAuthorization(url: string, key: string) {
  const target = new URL(url);
  const allowed = target.origin === 'https://sheets.googleapis.com' && target.pathname.startsWith('/v4/spreadsheets')
    || target.origin === 'https://www.googleapis.com' && /^\/(upload\/)?drive\/v3\/files(?:\/|$)/.test(target.pathname);
  if (!allowed) throw new Error('This Google integration is disabled for the pilot.');
  return workspaceAuthorization(key);
}

function ownerFileFilter(key: string) {
  const uid = escapeDriveQueryLiteral(workspaceAuthorization(key).uid);
  return `appProperties has { key='shonchoyOwner' and value='${uid}' }`;
}

export async function workspaceFetch<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<T> {
  if (!accessToken) {
    throw new WorkspaceApiError(
      'Google Workspace connection required. Please sign in with Google to continue.',
      401,
      true
    );
  }

  const headers = new Headers(init.headers);
  const { token, signal } = pilotAuthorization(url, accessToken);
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...init, headers, signal });
  workspaceAuthorization(accessToken);

  if (res.status === 401) {
    clearWorkspaceAccessToken();
    throw new WorkspaceApiError(
      'Your Google Workspace session expired. Please reconnect with Google.',
      401,
      true
    );
  }

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  workspaceAuthorization(accessToken);
  let json: Record<string, unknown> | undefined;
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // Non-JSON error response
    }
  }

  if (!res.ok) {
    const apiErr = json?.error as { message?: string } | undefined;
    const message =
      apiErr?.message || `Google Workspace request failed (${res.status}).`;
    const isInsufficientScope =
      res.status === 403 &&
      /insufficient|permission|scope/i.test(message);
    workspaceAuthorization(accessToken);
    if (isInsufficientScope) {
      clearWorkspaceAccessToken();
    }
    throw new WorkspaceApiError(message, res.status, isInsufficientScope);
  }

  return (json || {}) as T;
}

export async function workspaceFetchBinary(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<Uint8Array> {
  if (!accessToken) {
    throw new WorkspaceApiError(
      'Google Workspace connection required. Please sign in with Google to continue.',
      401,
      true
    );
  }

  const headers = new Headers(init.headers);
  const { token, signal } = pilotAuthorization(url, accessToken);
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(url, { ...init, headers, signal });
  workspaceAuthorization(accessToken);

  if (res.status === 401) {
    clearWorkspaceAccessToken();
    throw new WorkspaceApiError(
      'Your Google Workspace session expired. Please reconnect with Google.',
      401,
      true
    );
  }

  if (!res.ok) {
    let message = `Google Workspace binary request failed (${res.status}).`;
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      if (json?.error?.message) message = json.error.message;
    } catch {
      // Ignore parse failure on binary error response
    }
    const isInsufficientScope =
      res.status === 403 && /insufficient|permission|scope/i.test(message);
    workspaceAuthorization(accessToken);
    if (isInsufficientScope) {
      clearWorkspaceAccessToken();
    }
    throw new WorkspaceApiError(message, res.status, isInsufficientScope);
  }

  const buffer = await res.arrayBuffer();
  workspaceAuthorization(accessToken);
  return new Uint8Array(buffer);
}

// ---------- Google Drive ----------

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
  parents?: string[];
}

export async function ensureShonchoyDriveFolder(
  token: string,
  existingFolderId?: string
): Promise<DriveFileItem> {
  if (existingFolderId && VALID_GOOGLE_ID.test(existingFolderId.trim())) {
    try {
      const existing = await workspaceFetch<DriveFileItem & { trashed?: boolean }>(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
          existingFolderId.trim()
        )}?fields=id,name,mimeType,webViewLink,trashed`,
        token
      );
      if (
        existing.id &&
        !existing.trashed &&
        existing.mimeType === 'application/vnd.google-apps.folder'
      ) {
        return existing;
      }
    } catch {
      // Fall through to search/create if folder was deleted
    }
  }

  const q = encodeURIComponent(
    "name = 'Shonchoy Business Records' and mimeType = 'application/vnd.google-apps.folder' and trashed = false and " + ownerFileFilter(token)
  );
  const found = await workspaceFetch<{ files?: DriveFileItem[] }>(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,mimeType,webViewLink,modifiedTime)&pageSize=5`,
    token
  );
  if (found.files && found.files.length > 0) {
    return found.files[0];
  }

  return workspaceFetch<DriveFileItem>(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,webViewLink,modifiedTime',
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        name: 'Shonchoy Business Records',
        mimeType: 'application/vnd.google-apps.folder',
        appProperties: { shonchoyOwner: workspaceAuthorization(token).uid },
      }),
    }
  );
}

export async function listAppDriveFiles(token: string): Promise<DriveFileItem[]> {
  const q = encodeURIComponent('trashed = false and ' + ownerFileFilter(token));
  const data = await workspaceFetch<{ files?: DriveFileItem[] }>(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=30&fields=files(id,name,mimeType,modifiedTime,size,webViewLink,parents)`,
    token
  );
  return data.files || [];
}

function escapeDriveQueryLiteral(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export async function findDriveFileByNameInFolder(
  token: string,
  folderId: string | undefined,
  fileName: string
): Promise<DriveFileItem | null> {
  const nameClause = `name = '${escapeDriveQueryLiteral(fileName)}'`;
  const folderClause =
    folderId && VALID_GOOGLE_ID.test(folderId)
      ? ` and '${escapeDriveQueryLiteral(folderId)}' in parents`
      : '';
  const q = encodeURIComponent(`${nameClause}${folderClause} and trashed = false and ${ownerFileFilter(token)}`);
  const found = await workspaceFetch<{ files?: DriveFileItem[] }>(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=1&fields=files(id,name,mimeType,modifiedTime,size,webViewLink,parents)`,
    token
  );
  return found.files && found.files.length > 0 ? found.files[0] : null;
}

export async function uploadJsonBackupToDrive(
  token: string,
  folderId: string | undefined,
  fileName: string,
  payload: unknown,
  options?: { upsert?: boolean }
): Promise<DriveFileItem> {
  const existing = options?.upsert
    ? await findDriveFileByNameInFolder(token, folderId, fileName)
    : null;

  const boundary = `shonchoy_boundary_${crypto.randomUUID()}`;
  const metadata: Record<string, unknown> = {
    appProperties: { shonchoyOwner: workspaceAuthorization(token).uid },
    name: fileName,
    mimeType: 'application/json',
  };
  if (!existing && folderId && VALID_GOOGLE_ID.test(folderId)) {
    metadata.parents = [folderId];
  }

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(payload, null, 2)}\r\n` +
    `--${boundary}--`;

  const url = existing
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        existing.id
      )}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink';

  return workspaceFetch<DriveFileItem>(url, token, {
    method: existing ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
}

export async function uploadBinaryFileToDrive(
  token: string,
  params: {
    folderId?: string;
    fileName: string;
    mimeType: string;
    bytes: Uint8Array;
    upsert?: boolean;
  }
): Promise<DriveFileItem> {
  const existing = params.upsert
    ? await findDriveFileByNameInFolder(token, params.folderId, params.fileName)
    : null;

  const boundary = `shonchoy_bin_${crypto.randomUUID()}`;
  const metadata: Record<string, unknown> = {
    appProperties: { shonchoyOwner: workspaceAuthorization(token).uid },
    name: params.fileName,
    mimeType: params.mimeType,
  };
  if (!existing && params.folderId && VALID_GOOGLE_ID.test(params.folderId)) {
    metadata.parents = [params.folderId];
  }

  const head =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${params.mimeType}\r\n\r\n`;
  const tail = `\r\n--${boundary}--`;

  const copyBytes = new Uint8Array(params.bytes.byteLength);
  copyBytes.set(params.bytes);
  const body = new Blob([head, copyBytes.buffer, tail], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const url = existing
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(
        existing.id
      )}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink';

  return workspaceFetch<DriveFileItem>(url, token, {
    method: existing ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
}

export async function readDriveJsonFile<T = unknown>(
  token: string,
  fileId: string
): Promise<T> {
  const cleanId = assertValidGoogleId(fileId, 'Drive file');
  const bytes = await workspaceFetchBinary(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      cleanId
    )}?alt=media`,
    token
  );
  const text = new TextDecoder().decode(bytes);
  return JSON.parse(text) as T;
}

export async function exportGoogleDocAsPdf(
  token: string,
  documentId: string
): Promise<Uint8Array> {
  const cleanId = assertValidGoogleId(documentId, 'Google Doc');
  return workspaceFetchBinary(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      cleanId
    )}/export?mimeType=application/pdf`,
    token
  );
}

export async function moveDriveFileToFolder(
  token: string,
  fileId: string,
  folderId: string
): Promise<void> {
  const cleanFileId = assertValidGoogleId(fileId, 'Drive file');
  const cleanFolderId = assertValidGoogleId(folderId, 'Drive folder');
  const current = await workspaceFetch<{ parents?: string[] }>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      cleanFileId
    )}?fields=parents`,
    token
  );
  const previousParents = (current.parents || [])
    .filter((p) => p !== cleanFolderId)
    .join(',');
  const removeParam = previousParents
    ? `&removeParents=${encodeURIComponent(previousParents)}`
    : '';
  await workspaceFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      cleanFileId
    )}?addParents=${encodeURIComponent(cleanFolderId)}${removeParam}&fields=id,parents`,
    token,
    { method: 'PATCH', body: JSON.stringify({appProperties: {shonchoyOwner: workspaceAuthorization(token).uid}}) }
  );
}

export async function deleteDriveFile(
  token: string,
  fileId: string
): Promise<void> {
  const cleanId = assertValidGoogleId(fileId, 'Drive file');
  await workspaceFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}`,
    token,
    { method: 'DELETE' }
  );
}

// ---------- Google Sheets ----------

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheets: { sheetId: number; title: string }[];
}

const LEDGER_TABS = [
  'Summary',
  'Invoices',
  'Inventory',
  'Customers',
  'Payments',
] as const;

export async function getSpreadsheetMetadata(
  token: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadata> {
  const cleanId = assertValidGoogleId(spreadsheetId, 'Spreadsheet');
  const raw = await workspaceFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties?: { title?: string };
    sheets?: { properties?: { sheetId?: number; title?: string } }[];
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      cleanId
    )}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
    token
  );

  return {
    spreadsheetId: raw.spreadsheetId,
    title: raw.properties?.title || 'Shonchoy Ledger',
    spreadsheetUrl:
      raw.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${raw.spreadsheetId}`,
    sheets: (raw.sheets || []).map((s) => ({
      sheetId: Number(s.properties?.sheetId ?? 0),
      title: String(s.properties?.title ?? 'Sheet'),
    })),
  };
}

export async function createLedgerSpreadsheet(
  token: string,
  title: string,
  folderId?: string
): Promise<SpreadsheetMetadata> {
  const raw = await workspaceFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties?: { title?: string };
    sheets?: { properties?: { sheetId?: number; title?: string } }[];
  }>('https://sheets.googleapis.com/v4/spreadsheets', token, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title: title.trim() || 'Shonchoy Store Ledger' },
      sheets: LEDGER_TABS.map((tabTitle) => ({
        properties: { title: tabTitle },
      })),
    }),
  });

  if (folderId && VALID_GOOGLE_ID.test(folderId)) {
    await moveDriveFileToFolder(token, raw.spreadsheetId, folderId);
  }

  return {
    spreadsheetId: raw.spreadsheetId,
    title: raw.properties?.title || title,
    spreadsheetUrl:
      raw.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${raw.spreadsheetId}`,
    sheets: (raw.sheets || []).map((s) => ({
      sheetId: Number(s.properties?.sheetId ?? 0),
      title: String(s.properties?.title ?? ''),
    })),
  };
}

function sheetRange(tabTitle: string, cells = 'A1:Z'): string {
  const escaped = tabTitle.replace(/'/g, "''");
  return `'${escaped}'!${cells}`;
}

export async function syncLedgerToSpreadsheet(
  token: string,
  spreadsheetId: string,
  data: {
    profile: UserBusinessProfile | null;
    invoices: Invoice[];
    items: InventoryItem[];
    customers: Customer[];
    payments: Payment[];
  }
): Promise<SpreadsheetMetadata> {
  const meta = await getSpreadsheetMetadata(token, spreadsheetId);
  const existingTitles = new Set(meta.sheets.map((s) => s.title));
  const missingTabs = LEDGER_TABS.filter((tab) => !existingTitles.has(tab));

  if (missingTabs.length > 0) {
    await workspaceFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        meta.spreadsheetId
      )}:batchUpdate`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: missingTabs.map((tabTitle) => ({
            addSheet: { properties: { title: tabTitle } },
          })),
        }),
      }
    );
  }

  const taxLabel = data.profile?.taxLabel || 'VAT';
  const paidInvoices = data.invoices.filter((i) => i.paid);
  const unpaidInvoices = data.invoices.filter((i) => !i.paid);
  const collectedRevenue =
    Math.round(data.invoices.reduce((s, i) => s + collected(i), 0) * 100) / 100;
  const unpaidReceivables =
    Math.round(unpaidInvoices.reduce((s, i) => s + due(i), 0) * 100) / 100;
  const inventoryValue =
    Math.round(
      data.items.reduce((s, it) => s + it.quantity * it.price, 0) * 100
    ) / 100;
  const lowStockCount = data.items.filter(
    (it) => it.quantity <= it.lowStockThreshold
  ).length;

  const categoryMap = new Map<string, { skus: number; value: number }>();
  for (const it of data.items) {
    const cat = it.category.trim() || 'General';
    const cur = categoryMap.get(cat) || { skus: 0, value: 0 };
    cur.skus += 1;
    cur.value = Math.round((cur.value + it.quantity * it.price) * 100) / 100;
    categoryMap.set(cat, cur);
  }

  const summaryRows: (string | number | boolean)[][] = [
    ['Metric', 'Value', 'Notes'],
    [
      'Business Name',
      safeSheetCell(data.profile?.businessName?.trim() || 'Shonchoy Store'),
      safeSheetCell(data.profile?.businessType || 'Retail'),
    ],
    ['Last Synced (UTC)', new Date().toISOString().slice(0, 19).replace('T', ' '), 'Auto-synced ledger snapshot'],
    ['Total Invoices', data.invoices.length, `${paidInvoices.length} Paid / ${unpaidInvoices.length} Unpaid`],
    ['Collected Revenue (BDT)', collectedRevenue, 'Settled invoice total'],
    ['Unpaid Receivables (BDT)', unpaidReceivables, 'Outstanding dues'],
    ['Inventory SKUs', data.items.length, `${lowStockCount} low-stock alert(s)`],
    ['Inventory Valuation (BDT)', inventoryValue, 'Current stock valuation'],
    ['Customers Tracked', data.customers.length, `${data.customers.filter((c) => Boolean(c.email)).length} with email`],
    ['Payments Recorded', data.payments.length, 'bKash / Nagad / Cash'],
    ['', '', ''],
    ['Inventory Category', 'SKU Count', 'Stock Value (BDT)'],
    ...Array.from(categoryMap.entries())
      .sort((a, b) => b[1].value - a[1].value)
      .map(([cat, stat]) => [safeSheetCell(cat), stat.skus, stat.value]),
  ];

  const invoiceRows = [
    [
      'Invoice #',
      'Date',
      'Customer',
      'Phone',
      'Subtotal (BDT)',
      `${taxLabel} Rate (%)`,
      `${taxLabel} (BDT)`,
      'Total (BDT)',
      'Status',
      'Payment Method',
    ],
    ...data.invoices.map((inv) => [
      safeSheetCell(inv.invoiceNumber),
      safeSheetCell(inv.createdAt.slice(0, 10)),
      safeSheetCell(inv.customerName),
      safeSheetCell(inv.customerPhone || ''),
      inv.subtotal,
      inv.vatRate,
      inv.vat,
      inv.total,
      inv.paid ? 'Paid' : 'Unpaid',
      safeSheetCell(inv.paymentMethod ? inv.paymentMethod.toUpperCase() : ''),
    ]),
  ];

  const inventoryRows = [
    [
      'SKU',
      'Item Name',
      'Category',
      'Quantity',
      'Unit Price (BDT)',
      'Stock Value (BDT)',
      'Low Stock Alert',
      'Updated At',
    ],
    ...data.items.map((it) => [
      safeSheetCell(it.sku),
      safeSheetCell(it.name),
      safeSheetCell(it.category),
      it.quantity,
      it.price,
      Math.round(it.quantity * it.price * 100) / 100,
      it.lowStockThreshold,
      safeSheetCell(it.updatedAt.slice(0, 10)),
    ]),
  ];

  const customerRows = [
    [
      'Customer Name',
      'Phone',
      'Email',
      'Current Address',
      'Address Changes',
      'Updated At',
    ],
    ...data.customers.map((c) => [
      safeSheetCell(c.name),
      safeSheetCell(c.phone),
      safeSheetCell(c.email || ''),
      safeSheetCell(c.currentAddress),
      c.addressHistory.length,
      safeSheetCell(c.updatedAt.slice(0, 10)),
    ]),
  ];

  const paymentRows = [
    [
      'Transaction ID',
      'Invoice #',
      'Customer',
      'Method',
      'Amount (BDT)',
      'Status',
      'Date',
    ],
    ...data.payments.map((p) => [
      safeSheetCell(p.transactionId),
      safeSheetCell(p.invoiceNumber),
      safeSheetCell(p.customerName),
      safeSheetCell(p.needsReview ? 'UNKNOWN' : p.method.toUpperCase()),
      p.amount,
      safeSheetCell(p.needsReview ? 'NEEDS_REVIEW' : p.status),
      safeSheetCell(p.createdAt.slice(0, 10)),
    ]),
  ];

  await workspaceFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      meta.spreadsheetId
    )}/values:batchClear`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: LEDGER_TABS.map((tab) => sheetRange(tab, 'A1:Z5000')),
      }),
    }
  );

  await workspaceFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      meta.spreadsheetId
    )}/values:batchUpdate`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: sheetRange('Summary', 'A1'), values: summaryRows },
          { range: sheetRange('Invoices', 'A1'), values: invoiceRows },
          { range: sheetRange('Inventory', 'A1'), values: inventoryRows },
          { range: sheetRange('Customers', 'A1'), values: customerRows },
          { range: sheetRange('Payments', 'A1'), values: paymentRows },
        ],
      }),
    }
  );

  const refreshedMeta = await getSpreadsheetMetadata(token, meta.spreadsheetId);
  const ledgerSheetIds = refreshedMeta.sheets
    .filter((s) => (LEDGER_TABS as readonly string[]).includes(s.title))
    .map((s) => s.sheetId);

  if (ledgerSheetIds.length > 0) {
    const formatRequests = ledgerSheetIds.flatMap((sheetId) => [
      {
        updateSheetProperties: {
          properties: {
            sheetId,
            gridProperties: { frozenRowCount: 1 },
          },
          fields: 'gridProperties.frozenRowCount',
        },
      },
      {
        repeatCell: {
          range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 0.06, green: 0.09, blue: 0.16 },
              textFormat: {
                foregroundColor: { red: 1, green: 1, blue: 1 },
                bold: true,
              },
            },
          },
          fields: 'userEnteredFormat(backgroundColor,textFormat)',
        },
      },
      {
        autoResizeDimensions: {
          dimensions: {
            sheetId,
            dimension: 'COLUMNS',
            startIndex: 0,
            endIndex: 10,
          },
        },
      },
    ]);

    await workspaceFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        refreshedMeta.spreadsheetId
      )}:batchUpdate`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({ requests: formatRequests }),
      }
    ).catch(() => {});
  }

  return refreshedMeta;
}

export async function readSheetRows(
  token: string,
  spreadsheetId: string,
  sheetTitle: string
): Promise<string[][]> {
  const cleanId = assertValidGoogleId(spreadsheetId, 'Spreadsheet');
  const range = encodeURIComponent(sheetRange(sheetTitle, 'A1:H200'));
  const res = await workspaceFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      cleanId
    )}/values/${range}`,
    token
  );
  return res.values || [];
}

// ---------- Google Docs ----------

export interface CreatedGoogleDoc {
  documentId: string;
  title: string;
  documentUrl: string;
}

export async function createInvoiceGoogleDoc(
  token: string,
  invoice: Invoice,
  profile: UserBusinessProfile | null,
  folderId?: string
): Promise<CreatedGoogleDoc> {
  const docTitle = `${invoice.invoiceNumber} — ${invoice.customerName}`;
  const created = await workspaceFetch<{ documentId: string; title: string }>(
    'https://docs.googleapis.com/v1/documents',
    token,
    {
      method: 'POST',
      body: JSON.stringify({ title: docTitle }),
    }
  );

  const companyName = profile?.businessName?.trim() || 'Shonchoy Store';
  const taxLabel = profile?.taxLabel?.trim() || 'VAT';
  const termsDays = profile?.paymentTermsDays ?? 7;
  const issueDate = new Date(invoice.createdAt);
  const dueDate = new Date(issueDate.getTime() + termsDays * 86_400_000);

  const lines: string[] = [
    `${companyName}\n`,
    [
      profile?.businessAddress?.trim(),
      profile?.businessPhone?.trim(),
      profile?.businessEmail?.trim(),
      profile?.binOrTin?.trim() ? `BIN/TIN: ${profile.binOrTin.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' · ') + '\n\n',
    `INVOICE ${invoice.invoiceNumber}\n`,
    `Issue Date: ${issueDate.toLocaleDateString('en-GB')}   |   Due Date: ${dueDate.toLocaleDateString('en-GB')} (${termsDays} days)\n`,
    `Status: ${invoice.paid ? `PAID (${invoice.paymentMethod?.toUpperCase() || 'SETTLED'})` : 'UNPAID'}\n\n`,
    `BILL TO\n`,
    `${invoice.customerName}\n`,
    invoice.customerPhone ? `Phone: ${invoice.customerPhone}\n` : '',
    profile?.showCustomerAddressOnInvoice !== false && invoice.customerAddress
      ? `Address: ${invoice.customerAddress}\n`
      : '',
    `\nLINE ITEMS\n`,
    `------------------------------------------------------------------\n`,
    ...invoice.items.map(
      (item, idx) =>
        `${idx + 1}. ${item.name} (${item.sku})\n   Qty: ${item.quantity} × BDT ${item.price.toLocaleString('en-BD')} = BDT ${(item.quantity * item.price).toLocaleString('en-BD')}\n`
    ),
    `------------------------------------------------------------------\n`,
    `Subtotal: BDT ${invoice.subtotal.toLocaleString('en-BD')}\n`,
    `${taxLabel} (${invoice.vatRate}%): BDT ${invoice.vat.toLocaleString('en-BD')}\n`,
    `TOTAL: BDT ${invoice.total.toLocaleString('en-BD')}\n\n`,
    profile?.bkashNumber?.trim() || profile?.nagadNumber?.trim()
      ? `Payment Channels: ${[
          profile?.bkashNumber?.trim() ? `bKash: ${profile.bkashNumber.trim()}` : '',
          profile?.nagadNumber?.trim() ? `Nagad: ${profile.nagadNumber.trim()}` : '',
        ]
          .filter(Boolean)
          .join(' | ')}\n`
      : '',
    profile?.invoiceFooterNote?.trim()
      ? `\n${profile.invoiceFooterNote.trim()}\n`
      : '',
  ].filter(Boolean);

  const fullText = lines.join('');
  const companyEndIndex = 1 + `${companyName}\n`.length - 1;

  await workspaceFetch(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(
      created.documentId
    )}:batchUpdate`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            insertText: {
              location: { index: 1 },
              text: fullText,
            },
          },
          {
            updateParagraphStyle: {
              range: { startIndex: 1, endIndex: Math.max(2, companyEndIndex) },
              paragraphStyle: { namedStyleType: 'HEADING_1' },
              fields: 'namedStyleType',
            },
          },
        ],
      }),
    }
  );

  if (folderId && VALID_GOOGLE_ID.test(folderId)) {
    await moveDriveFileToFolder(token, created.documentId, folderId).catch(
      () => {}
    );
  }

  return {
    documentId: created.documentId,
    title: created.title || docTitle,
    documentUrl: `https://docs.google.com/document/d/${created.documentId}/edit`,
  };
}

export async function exportRichInvoicePdfViaDocs(
  token: string,
  invoice: Invoice,
  profile: UserBusinessProfile | null,
  folderId?: string,
  options?: { keepDoc?: boolean; savePdfToDrive?: boolean }
): Promise<{
  bytes: Uint8Array;
  filename: string;
  doc?: CreatedGoogleDoc;
  pdfDriveFile?: DriveFileItem;
}> {
  const safeNameBase =
    (invoice.invoiceNumber || 'invoice')
      .trim()
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .slice(0, 64) || 'invoice';
  const filename = `${safeNameBase}.pdf`;

  const createdDoc = await createInvoiceGoogleDoc(
    token,
    invoice,
    profile,
    options?.keepDoc ? folderId : undefined
  );

  let pdfBytes: Uint8Array;
  try {
    pdfBytes = await exportGoogleDocAsPdf(token, createdDoc.documentId);
  } finally {
    if (!options?.keepDoc) {
      await deleteDriveFile(token, createdDoc.documentId).catch(() => {});
    }
  }

  let pdfDriveFile: DriveFileItem | undefined;
  if (options?.savePdfToDrive) {
    pdfDriveFile = await uploadBinaryFileToDrive(token, {
      folderId,
      fileName: filename,
      mimeType: 'application/pdf',
      bytes: pdfBytes,
      upsert: true,
    });
  }

  return {
    bytes: pdfBytes,
    filename,
    doc: options?.keepDoc ? createdDoc : undefined,
    pdfDriveFile,
  };
}

export async function createBusinessReportDoc(
  token: string,
  params: {
    profile: UserBusinessProfile | null;
    summary: ShonchoySummary;
    invoices: Invoice[];
    items: InventoryItem[];
    customers: Customer[];
    payments: Payment[];
  },
  folderId?: string
): Promise<CreatedGoogleDoc> {
  const companyName = params.profile?.businessName?.trim() || 'Shonchoy Store';
  const dateLabel = new Date().toISOString().slice(0, 10);
  const title = `${companyName} — Store Performance Report (${dateLabel})`;

  const created = await workspaceFetch<{ documentId: string; title: string }>(
    'https://docs.googleapis.com/v1/documents',
    token,
    {
      method: 'POST',
      body: JSON.stringify({ title }),
    }
  );

  const unpaidInvoices = params.invoices.filter((i) => !i.paid);
  const lowStockItems = params.items.filter(
    (it) => it.quantity <= it.lowStockThreshold
  );

  const reportText = [
    `${companyName} — Business Summary Report\n`,
    `Generated: ${new Date().toLocaleString('en-GB')} · Total Customers: ${params.customers.length} · Payments Recorded: ${params.payments.length}\n\n`,
    `KEY PERFORMANCE INDICATORS\n`,
    `- Collected Revenue: BDT ${params.summary.totalRevenue.toLocaleString('en-BD')} (${params.summary.paidInvoicesCount} paid invoices)\n`,
    `- Unpaid Receivables: BDT ${params.summary.unpaidAmount.toLocaleString('en-BD')} (${params.summary.unpaidCount} unpaid invoices)\n`,
    `- Inventory Valuation: BDT ${params.summary.inventoryValue.toLocaleString('en-BD')} across ${params.summary.totalItems} SKUs\n`,
    `- Low Stock Watchlist: ${params.summary.lowStockCount} items at or below alert threshold\n\n`,
    `UNPAID INVOICES (${unpaidInvoices.length})\n`,
    ...(unpaidInvoices.length > 0
      ? unpaidInvoices.slice(0, 20).map(
          (inv) =>
            `- ${inv.invoiceNumber} | ${inv.customerName} | BDT ${due(inv).toLocaleString('en-BD')} | Issued ${inv.createdAt.slice(0, 10)}\n`
        )
      : ['- No unpaid invoices outstanding.\n']),
    `\nLOW STOCK REPLENISHMENT LIST (${lowStockItems.length})\n`,
    ...(lowStockItems.length > 0
      ? lowStockItems.map(
          (it) =>
            `- ${it.sku} | ${it.name} | On hand: ${it.quantity} (Threshold: ${it.lowStockThreshold})\n`
        )
      : ['- All inventory items are sufficiently stocked.\n']),
  ].join('');

  const headingEnd = 1 + `${companyName} — Business Summary Report`.length;
  await workspaceFetch(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(
      created.documentId
    )}:batchUpdate`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            insertText: {
              location: { index: 1 },
              text: reportText,
            },
          },
          {
            updateParagraphStyle: {
              range: { startIndex: 1, endIndex: headingEnd },
              paragraphStyle: { namedStyleType: 'HEADING_1' },
              fields: 'namedStyleType',
            },
          },
        ],
      }),
    }
  );

  if (folderId && VALID_GOOGLE_ID.test(folderId)) {
    await moveDriveFileToFolder(token, created.documentId, folderId).catch(
      () => {}
    );
  }

  return {
    documentId: created.documentId,
    title: created.title || title,
    documentUrl: `https://docs.google.com/document/d/${created.documentId}/edit`,
  };
}

// ---------- Gmail ----------

export async function sendCustomerEmail(
  token: string,
  params: { to: string; subject: string; body: string }
): Promise<{ id: string }> {
  const cleanTo = sanitizeEmailHeader(params.to);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanTo)) {
    throw new Error('Enter a valid recipient email address.');
  }
  const cleanSubject = sanitizeEmailHeader(params.subject) || 'Invoice Update';
  const cleanBody = params.body.trim();
  if (!cleanBody) {
    throw new Error('Email message body cannot be empty.');
  }

  const encodedSubject = `=?UTF-8?B?${bytesToBase64(
    new TextEncoder().encode(cleanSubject)
  )}?=`;

  const rawMessage = [
    `To: ${cleanTo}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    cleanBody,
  ].join('\r\n');

  return workspaceFetch<{ id: string }>(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    token,
    {
      method: 'POST',
      body: JSON.stringify({ raw: base64UrlEncodeUtf8(rawMessage) }),
    }
  );
}

// ---------- Google Calendar ----------

export interface WorkspaceCalendarEvent {
  id: string;
  summary: string;
  description?: string;
  htmlLink?: string;
  start: { date?: string; dateTime?: string };
  end: { date?: string; dateTime?: string };
}

export async function listUpcomingCalendarEvents(
  token: string
): Promise<WorkspaceCalendarEvent[]> {
  const timeMin = new Date(Date.now() - 86_400_000).toISOString();
  const data = await workspaceFetch<{ items?: WorkspaceCalendarEvent[] }>(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?timeMin=${encodeURIComponent(
      timeMin
    )}&singleEvents=true&orderBy=startTime&maxResults=15`,
    token
  );
  return data.items || [];
}

export async function createCalendarEvent(
  token: string,
  params: {
    summary: string;
    description?: string;
    dateStr: string;
    timeStr?: string;
  }
): Promise<WorkspaceCalendarEvent> {
  const cleanSummary = params.summary.trim().slice(0, 200);
  if (!cleanSummary) throw new Error('Event title is required.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.dateStr)) {
    throw new Error('Select a valid event date (YYYY-MM-DD).');
  }

  let start: { date?: string; dateTime?: string };
  let end: { date?: string; dateTime?: string };

  if (params.timeStr && /^\d{2}:\d{2}$/.test(params.timeStr)) {
    const startDt = new Date(`${params.dateStr}T${params.timeStr}:00`);
    const endDt = new Date(startDt.getTime() + 30 * 60_000);
    start = { dateTime: startDt.toISOString() };
    end = { dateTime: endDt.toISOString() };
  } else {
    const nextDay = new Date(`${params.dateStr}T00:00:00Z`);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    start = { date: params.dateStr };
    end = { date: nextDay.toISOString().slice(0, 10) };
  }

  return workspaceFetch<WorkspaceCalendarEvent>(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        summary: cleanSummary,
        description: params.description?.trim().slice(0, 1000) || undefined,
        start,
        end,
      }),
    }
  );
}

export async function deleteCalendarEvent(
  token: string,
  eventId: string
): Promise<void> {
  if (!eventId.trim()) throw new Error('Event ID is required.');
  await workspaceFetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(
      eventId.trim()
    )}`,
    token,
    { method: 'DELETE' }
  );
}

// ---------- Google Tasks ----------

export interface WorkspaceTaskList {
  id: string;
  title: string;
}

export interface WorkspaceTask {
  id: string;
  title: string;
  notes?: string;
  status: 'needsAction' | 'completed';
  due?: string;
}

export async function listTaskLists(token: string): Promise<WorkspaceTaskList[]> {
  const data = await workspaceFetch<{ items?: WorkspaceTaskList[] }>(
    'https://tasks.googleapis.com/tasks/v1/users/@me/lists',
    token
  );
  return data.items || [];
}

export async function listTasks(
  token: string,
  taskListId = '@default'
): Promise<WorkspaceTask[]> {
  const data = await workspaceFetch<{ items?: WorkspaceTask[] }>(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
      taskListId
    )}/tasks?showCompleted=true&maxResults=40`,
    token
  );
  return data.items || [];
}

export async function createTask(
  token: string,
  params: { title: string; notes?: string; dueDateStr?: string },
  taskListId = '@default'
): Promise<WorkspaceTask> {
  const cleanTitle = params.title.trim().slice(0, 200);
  if (!cleanTitle) throw new Error('Task title is required.');

  const payload: Record<string, string> = { title: cleanTitle };
  if (params.notes?.trim()) {
    payload.notes = params.notes.trim().slice(0, 1000);
  }
  if (params.dueDateStr && /^\d{4}-\d{2}-\d{2}$/.test(params.dueDateStr)) {
    payload.due = `${params.dueDateStr}T00:00:00.000Z`;
  }

  return workspaceFetch<WorkspaceTask>(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
      taskListId
    )}/tasks`,
    token,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function toggleTaskStatus(
  token: string,
  taskId: string,
  completed: boolean,
  taskListId = '@default'
): Promise<WorkspaceTask> {
  return workspaceFetch<WorkspaceTask>(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
      taskListId
    )}/tasks/${encodeURIComponent(taskId)}`,
    token,
    {
      method: 'PATCH',
      body: JSON.stringify({
        status: completed ? 'completed' : 'needsAction',
      }),
    }
  );
}

export async function deleteTask(
  token: string,
  taskId: string,
  taskListId = '@default'
): Promise<void> {
  await workspaceFetch(
    `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(
      taskListId
    )}/tasks/${encodeURIComponent(taskId)}`,
    token,
    { method: 'DELETE' }
  );
}
