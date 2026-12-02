import type {
  Customer,
  InventoryItem,
  Invoice,
  Payment,
  UserBusinessProfile,
} from '../types';
import { assertWorkspaceTokenPresent } from './googleWorkspaceAuth';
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

  const paidTotal = input.invoices
    .filter((inv) => inv.paid)
    .reduce((sum, inv) => sum + inv.total, 0);
  const unpaidTotal = input.invoices
    .filter((inv) => !inv.paid)
    .reduce((sum, inv) => sum + inv.total, 0);

  const driveBackupFile = await uploadJsonBackupToDrive(
    safeToken,
    folder.id,
    fileName,
    {
      backupType: 'shonchoy-invoice-backup',
      exportedAt: new Date().toISOString(),
      businessProfile: input.profile,
      totals: {
        invoicesCount: input.invoices.length,
        paymentsCount: input.payments.length,
        paidRevenueBDT: Math.round(paidTotal * 100) / 100,
        unpaidReceivablesBDT: Math.round(unpaidTotal * 100) / 100,
      },
      invoices: input.invoices,
      payments: input.payments,
    }
  );

  return { driveBackupFile, driveFolderId: folder.id };
}

/**
 * Runs a unified backup of invoice data across both Google Sheets (4 ledger tabs)
 * and Google Drive (timestamped invoice JSON archive).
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
