import { collected, due } from './invoiceBalance';
import type {
  CreditNote,
  Customer,
  InventoryItem,
  Invoice,
  Payment,
  UserBusinessProfile,
} from '../types';
import { assertWorkspaceTokenPresent } from './googleWorkspaceAuth';
import { buildBackupExport } from './backupExport';
import {
  createLedgerSpreadsheet,
  ensureShonchoyDriveFolder,
  getSpreadsheetMetadata,
  syncLedgerToSpreadsheet,
  uploadJsonBackupToDrive,
  type DriveFileItem,
  type SpreadsheetMetadata,
} from './workspaceApi';

export interface InvoiceBackupSyncResult {
  spreadsheet: SpreadsheetMetadata;
  driveBackupFile: DriveFileItem;
  driveFolderId: string;
  syncedAtIso: string;
  invoiceCount: number;
  paymentCount: number;
}

export interface InvoiceBackupSyncInput {
  profile: UserBusinessProfile | null;
  items: InventoryItem[];
  customers: Customer[];
  invoices: Invoice[];
  payments: Payment[];
  /** Carried by the v2 backup with cancelled/archived records (ledger PR B-2). */
  creditNotes?: CreditNote[];
  onUpdateProfile?: (
    updates: Partial<
      Omit<
        UserBusinessProfile,
        'uid' | 'email' | 'role' | 'createdAt' | 'updatedAt'
      >
    >
  ) => Promise<void>;
}

/**
 * Ensures the linked Google Sheet exists (or creates one inside the store's
 * Drive records folder) and syncs all ledger tabs with latest invoice data.
 */
export async function syncInvoiceBackupToSheets(
  token: string,
  input: InvoiceBackupSyncInput
): Promise<{
  spreadsheet: SpreadsheetMetadata;
  driveFolderId: string;
}> {
  const safeToken = assertWorkspaceTokenPresent(token, 'Google Sheets');
  const folder = await ensureShonchoyDriveFolder(
    safeToken,
    input.profile?.driveFolderId
  );

  let targetSpreadsheetId = input.profile?.linkedSpreadsheetId?.trim() || '';
  if (targetSpreadsheetId) {
    try {
      await getSpreadsheetMetadata(safeToken, targetSpreadsheetId);
    } catch {
      targetSpreadsheetId = '';
    }
  }

  if (!targetSpreadsheetId) {
    const title = `${
      input.profile?.businessName?.trim() || 'Shonchoy'
    } — Store Ledger (${new Date().getFullYear()})`;
    const created = await createLedgerSpreadsheet(
      safeToken,
      title,
      folder.id
    );
    targetSpreadsheetId = created.spreadsheetId;
  }

  if (
    input.onUpdateProfile &&
    (targetSpreadsheetId !== input.profile?.linkedSpreadsheetId ||
      folder.id !== input.profile?.driveFolderId)
  ) {
    await input.onUpdateProfile({
      linkedSpreadsheetId: targetSpreadsheetId,
      driveFolderId: folder.id,
    });
  }

  const spreadsheet = await syncLedgerToSpreadsheet(
    safeToken,
    targetSpreadsheetId,
    {
      profile: input.profile,
      invoices: input.invoices,
      items: input.items,
      customers: input.customers,
      payments: input.payments,
    }
  );

  return { spreadsheet, driveFolderId: folder.id };
}

/**
 * Backs up invoice & payment records as a timestamped JSON snapshot inside
 * the "Shonchoy Business Records" Google Drive folder.
 */
export async function backupInvoicesToDrive(
  token: string,
  input: InvoiceBackupSyncInput
): Promise<{ driveBackupFile: DriveFileItem; driveFolderId: string }> {
  const safeToken = assertWorkspaceTokenPresent(token, 'Google Drive');
  const folder = await ensureShonchoyDriveFolder(
    safeToken,
    input.profile?.driveFolderId
  );

  if (input.onUpdateProfile && folder.id !== input.profile?.driveFolderId) {
    await input.onUpdateProfile({ driveFolderId: folder.id });
  }

  const dateStamp = new Date().toISOString().slice(0, 10);
  const fileName = `shonchoy-invoices-backup-${dateStamp}.json`;

  const live = input.invoices.filter((inv) => !inv.cancelled);
  const paidTotal = live.reduce((sum, inv) => sum + collected(inv), 0);
  const unpaidTotal = live.reduce((sum, inv) => sum + due(inv), 0);

  const driveBackupFile = await uploadJsonBackupToDrive(
    safeToken,
    folder.id,
    fileName,
    {
      backupType: 'shonchoy-invoice-backup',
      ...buildBackupExport({
        profile: input.profile,
        items: input.items,
        customers: input.customers,
        invoices: input.invoices,
        payments: input.payments,
        creditNotes: input.creditNotes ?? [],
      }),
      totals: {
        invoicesCount: input.invoices.length,
        paymentsCount: input.payments.length,
        itemsCount: input.items.length,
        customersCount: input.customers.length,
        paidRevenueBDT: Math.round(paidTotal * 100) / 100,
        unpaidReceivablesBDT: Math.round(unpaidTotal * 100) / 100,
      },
    },
    { upsert: true }
  );

  return { driveBackupFile, driveFolderId: folder.id };
}

export interface ParsedDriveBackupSnapshot {
  exportedAt: string;
  backupType: string;
  businessName: string;
  invoicesCount: number;
  paymentsCount: number;
  itemsCount: number;
  customersCount: number;
  paidRevenueBDT: number | null;
  unpaidReceivablesBDT: number | null;
  items: Array<{
    name: string;
    sku: string;
    category: string;
    quantity: number;
    price: number;
    lowStockThreshold: number;
  }>;
  customers: Array<{
    name: string;
    phone: string;
    email?: string;
    currentAddress: string;
  }>;
}

export function parseDriveBackupSnapshot(
  raw: unknown
): ParsedDriveBackupSnapshot {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Selected Drive file is not a valid JSON backup.');
  }
  const obj = raw as Record<string, unknown>;
  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const rawCustomers = Array.isArray(obj.customers) ? obj.customers : [];
  const rawInvoices = Array.isArray(obj.invoices) ? obj.invoices : [];
  const rawPayments = Array.isArray(obj.payments) ? obj.payments : [];
  const totals =
    obj.totals && typeof obj.totals === 'object'
      ? (obj.totals as Record<string, unknown>)
      : {};
  const profile =
    obj.businessProfile && typeof obj.businessProfile === 'object'
      ? (obj.businessProfile as Record<string, unknown>)
      : {};

  const items = rawItems
    .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
    .map((it) => ({
      name: String(it.name || '').trim().slice(0, 160),
      sku: String(it.sku || '').trim().toUpperCase().slice(0, 64),
      category: String(it.category || 'General').trim().slice(0, 80) || 'General',
      quantity: Math.max(0, Math.trunc(Number(it.quantity || 0)) || 0),
      price: Math.max(0.01, Number(it.price || 1) || 1),
      lowStockThreshold: Math.max(1, Math.trunc(Number(it.lowStockThreshold || 10)) || 10),
    }))
    .filter((it) => it.name && it.sku);

  const customers = rawCustomers
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .map((c) => ({
      name: String(c.name || '').trim().slice(0, 160),
      phone: String(c.phone || '').trim().slice(0, 40),
      email: typeof c.email === 'string' && c.email.trim() ? c.email.trim().slice(0, 254) : undefined,
      currentAddress: String(c.currentAddress || '').trim().slice(0, 300),
    }))
    .filter((c) => c.name);

  return {
    exportedAt: String(obj.exportedAt || ''),
    backupType: String(obj.backupType || 'shonchoy-backup'),
    businessName: String(profile.businessName || ''),
    invoicesCount: Number(totals.invoicesCount ?? rawInvoices.length) || rawInvoices.length,
    paymentsCount: Number(totals.paymentsCount ?? rawPayments.length) || rawPayments.length,
    itemsCount: items.length,
    customersCount: customers.length,
    paidRevenueBDT:
      typeof totals.paidRevenueBDT === 'number' ? totals.paidRevenueBDT : null,
    unpaidReceivablesBDT:
      typeof totals.unpaidReceivablesBDT === 'number'
        ? totals.unpaidReceivablesBDT
        : null,
    items,
    customers,
  };
}

/**
 * Runs a unified backup of invoice data across both Google Sheets (5 ledger tabs)
 * and Google Drive (same-day upserted invoice JSON archive).
 */
export async function syncInvoiceBackupBundle(
  token: string,
  input: InvoiceBackupSyncInput
): Promise<InvoiceBackupSyncResult> {
  const sheetsRes = await syncInvoiceBackupToSheets(token, input);
  const nextProfile = input.profile
    ? {
        ...input.profile,
        driveFolderId: sheetsRes.driveFolderId,
        linkedSpreadsheetId: sheetsRes.spreadsheet.spreadsheetId,
      }
    : null;

  const driveRes = await backupInvoicesToDrive(token, {
    ...input,
    profile: nextProfile,
    // Already persisted above if changed
    onUpdateProfile: undefined,
  });

  return {
    spreadsheet: sheetsRes.spreadsheet,
    driveBackupFile: driveRes.driveBackupFile,
    driveFolderId: driveRes.driveFolderId,
    syncedAtIso: new Date().toISOString(),
    invoiceCount: input.invoices.length,
    paymentCount: input.payments.length,
  };
}
