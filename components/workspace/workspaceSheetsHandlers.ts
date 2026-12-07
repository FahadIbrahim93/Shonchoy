import type React from 'react';
import { auth } from '../../services/firebase';
import type {
  CreditNote,
  Customer,
  InventoryItem,
  Invoice,
  Locale,
  Payment,
  UserBusinessProfile,
} from '../../types';
import {
  assertValidGoogleId,
  createLedgerSpreadsheet,
  deleteDriveFile,
  ensureShonchoyDriveFolder,
  getSpreadsheetMetadata,
  listAppDriveFiles,
  readDriveJsonFile,
  readSheetRows,
  syncLedgerToSpreadsheet,
  uploadJsonBackupToDrive,
  type DriveFileItem,
  type SpreadsheetMetadata,
} from '../../services/workspaceApi';
import {
  parseDriveBackupSnapshot,
  syncInvoiceBackupBundle,
  type ParsedDriveBackupSnapshot,
} from '../../services/workspaceInvoiceSync';
import type { WorkspaceConfirmRequest } from '../WorkspaceConfirmModal';
import type {
  ParsedSheetCustomerRow,
  ParsedSheetItemRow,
  SheetImportTarget,
} from './WorkspaceContext';

export interface WorkspaceSheetsHandlerDeps {
  t: Record<string, string>;
  locale: Locale;
  profile: UserBusinessProfile | null;
  invoices: Invoice[];
  items: InventoryItem[];
  customers: Customer[];
  payments: Payment[];
  creditNotes: CreditNote[];
  onUpdateProfile: (
    updates: Partial<
      Omit<UserBusinessProfile, 'uid' | 'email' | 'role' | 'createdAt' | 'updatedAt'>
    >
  ) => Promise<void>;
  onImportInventoryRows: (
    rows: ParsedSheetItemRow[]
  ) => Promise<{ createdCount: number; skippedCount: number }>;
  onImportCustomerRows?: (
    rows: ParsedSheetCustomerRow[]
  ) => Promise<{ createdCount: number; skippedCount: number }>;
  runWithWorkspaceToken: (
    action: (token: string) => void | Promise<void>
  ) => Promise<void>;
  handleWorkspaceError: (err: unknown, fallback: string) => void;
  setConfirmRequest: React.Dispatch<
    React.SetStateAction<WorkspaceConfirmRequest | null>
  >;
  setFeedback: React.Dispatch<
    React.SetStateAction<{
      text: string;
      linkUrl?: string;
      linkLabel?: string;
    } | null>
  >;
  setError: React.Dispatch<React.SetStateAction<string>>;
  setDriveFiles: React.Dispatch<React.SetStateAction<DriveFileItem[]>>;
  sheetIdInput: string;
  setSheetIdInput: React.Dispatch<React.SetStateAction<string>>;
  sheetMeta: SpreadsheetMetadata | null;
  setSheetMeta: React.Dispatch<React.SetStateAction<SpreadsheetMetadata | null>>;
  selectedImportTab: string;
  setSelectedImportTab: React.Dispatch<React.SetStateAction<string>>;
  importTarget: SheetImportTarget;
  sheetPreviewRows: ParsedSheetItemRow[];
  setSheetPreviewRows: React.Dispatch<React.SetStateAction<ParsedSheetItemRow[]>>;
  sheetCustomerPreviewRows: ParsedSheetCustomerRow[];
  setSheetCustomerPreviewRows: React.Dispatch<
    React.SetStateAction<ParsedSheetCustomerRow[]>
  >;
  setInspectingFileId: React.Dispatch<React.SetStateAction<string | null>>;
  inspectedBackup: {
    fileName: string;
    snapshot: ParsedDriveBackupSnapshot;
    raw: unknown;
  } | null;
  setInspectedBackup: React.Dispatch<
    React.SetStateAction<{
      fileName: string;
      snapshot: ParsedDriveBackupSnapshot;
      raw: unknown;
    } | null>
  >;
}

export function createWorkspaceSheetsHandlers(deps: WorkspaceSheetsHandlerDeps) {
  const {
    t,
    locale,
    profile,
    invoices,
    items,
    customers,
    payments,
    creditNotes,
    onUpdateProfile,
    onImportInventoryRows,
    onImportCustomerRows,
    runWithWorkspaceToken,
    handleWorkspaceError,
    setConfirmRequest,
    setFeedback,
    setError,
    setDriveFiles,
    sheetIdInput,
    setSheetIdInput,
    sheetMeta,
    setSheetMeta,
    selectedImportTab,
    setSelectedImportTab,
    importTarget,
    sheetPreviewRows,
    setSheetPreviewRows,
    sheetCustomerPreviewRows,
    setSheetCustomerPreviewRows,
    setInspectingFileId,
    inspectedBackup,
    setInspectedBackup,
  } = deps;

  const handleEnsureFolder = () => {
    void runWithWorkspaceToken((token) => {
      setConfirmRequest({
        title: t.wsConfirmCreateFolderTitle,
        description: t.wsConfirmCreateFolderDesc,
        items: ['Folder: Shonchoy Business Records'],
        confirmLabel: t.confirm,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          const folder = await ensureShonchoyDriveFolder(
            token,
            profile?.driveFolderId
          );
          await onUpdateProfile({ driveFolderId: folder.id });
          const files = await listAppDriveFiles(token);
          setDriveFiles(files);
          setFeedback({
            text: `Drive folder "${folder.name}" is ready.`,
            linkUrl: folder.webViewLink,
            linkLabel: 'Open in Google Drive',
          });
        },
      });
    });
  };

  const handleUploadDriveBackup = () => {
    void runWithWorkspaceToken((token) => {
      const dateStamp = new Date().toISOString().slice(0, 10);
      const fileName = `shonchoy-backup-${dateStamp}.json`;
      setConfirmRequest({
        title: t.wsConfirmBackupTitle,
        description: t.wsConfirmBackupDesc,
        items: [
          `File: ${fileName} (upserted in folder)`,
          `Invoices: ${invoices.length} · Inventory SKUs: ${items.length}`,
          `Customers: ${customers.length} · Payments: ${payments.length}`,
          `Credit notes: ${creditNotes.length}`,
        ],
        confirmLabel: t.wsUploadBackup,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          const folder = await ensureShonchoyDriveFolder(
            token,
            profile?.driveFolderId
          );
          if (folder.id !== profile?.driveFolderId) {
            await onUpdateProfile({ driveFolderId: folder.id });
          }
          const uploaded = await uploadJsonBackupToDrive(
            token,
            folder.id,
            fileName,
            {
              version: 2,
              exportedAt: new Date().toISOString(),
              businessProfile: profile,
              items,
              customers,
              invoices,
              payments,
              creditNotes,
            },
            { upsert: true }
          );
          setDriveFiles(await listAppDriveFiles(token));
          setFeedback({
            text: `Backup "${uploaded.name}" saved to Google Drive.`,
            linkUrl: uploaded.webViewLink,
            linkLabel: 'Open in Google Drive',
          });
        },
      });
    });
  };

  const handleInspectDriveBackup = (file: DriveFileItem) => {
    void runWithWorkspaceToken(async (token) => {
      setInspectingFileId(file.id);
      try {
        const raw = await readDriveJsonFile<unknown>(token, file.id);
        const parsed = parseDriveBackupSnapshot(raw);
        if (!parsed) {
          setError(`"${file.name}" is not a recognized Shonchoy backup JSON.`);
          return;
        }
        setInspectedBackup({ fileName: file.name, snapshot: parsed, raw });
      } finally {
        setInspectingFileId(null);
      }
    });
  };

  const restoreFullLedger = () => {
    if (!inspectedBackup) return;
    const title = locale === 'bn' ? 'সম্পূর্ণ হিসাব ফেরান' : 'Restore full ledger';
    setConfirmRequest({
      title, confirmLabel: title, cancelLabel: t.cancel,
      description: locale === 'bn' ? 'এই দোকানের খালি খাতায় ব্যাকআপের সব হিসাব ফেরাবেন?' : 'Restore this backup to the empty ledger of its original shop?',
      items: [inspectedBackup.fileName],
      onConfirm: async () => {
        const user = auth.currentUser;
        if (!user) throw new Error('Please sign in again.');
        const response = await fetch('/api/v1/restore', {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await user.getIdToken() },
          body: JSON.stringify(inspectedBackup.raw),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Restore failed.');
        setInspectedBackup(null);
        setFeedback({ text: result.restored ? 'Ledger restored.' : 'This backup was already restored.' });
      },
    });
  };

  const handleRestoreCustomersFromBackup = () => {
    if (!inspectedBackup || !onImportCustomerRows) return;
    const rows = inspectedBackup.snapshot.customers;
    if (rows.length === 0) return;
    setConfirmRequest({
      title: t.wsRestoreCustomers,
      description: `Import non-duplicate customers from "${inspectedBackup.fileName}" into your live Shonchoy store? Existing customers matched by name, phone, or email will be skipped.`,
      items: [`Snapshot customers: ${rows.length}`],
      confirmLabel: t.wsRestoreCustomers,
      cancelLabel: t.cancel,
      onConfirm: async () => {
        const res = await onImportCustomerRows(rows);
        setFeedback({
          text: `Restored ${res.createdCount} customer(s) from "${inspectedBackup.fileName}" (${res.skippedCount} duplicate(s) skipped).`,
        });
      },
    });
  };

  const handleRestoreInventoryFromBackup = () => {
    if (!inspectedBackup) return;
    const rows = inspectedBackup.snapshot.items;
    if (rows.length === 0) return;
    setConfirmRequest({
      title: t.wsRestoreInventory,
      description: `Import non-duplicate SKUs from "${inspectedBackup.fileName}" into your live Shonchoy inventory? Existing SKUs will be skipped.`,
      items: [`Snapshot inventory SKUs: ${rows.length}`],
      confirmLabel: t.wsRestoreInventory,
      cancelLabel: t.cancel,
      onConfirm: async () => {
        const res = await onImportInventoryRows(rows);
        setFeedback({
          text: `Restored ${res.createdCount} inventory SKU(s) from "${inspectedBackup.fileName}" (${res.skippedCount} duplicate(s) skipped).`,
        });
      },
    });
  };

  const handleDeleteDriveFile = (file: DriveFileItem) => {
    void runWithWorkspaceToken((token) => {
      setConfirmRequest({
        title: t.wsConfirmDeleteFileTitle,
        description: t.wsConfirmDeleteFileDesc,
        items: [`${file.name} (${file.id})`],
        confirmLabel: t.delete,
        cancelLabel: t.cancel,
        destructive: true,
        onConfirm: async () => {
          await deleteDriveFile(token, file.id);
          if (file.id === profile?.linkedSpreadsheetId) {
            await onUpdateProfile({ linkedSpreadsheetId: '' });
            setSheetMeta(null);
          }
          if (file.id === profile?.driveFolderId) {
            await onUpdateProfile({ driveFolderId: '' });
          }
          setDriveFiles(await listAppDriveFiles(token));
          setFeedback({ text: `Deleted "${file.name}" from Google Drive.` });
        },
      });
    });
  };

  const handleCreateMasterSheet = () => {
    void runWithWorkspaceToken((token) => {
      const title = `${
        profile?.businessName?.trim() || 'Shonchoy'
      } — Store Ledger (${new Date().getFullYear()})`;
      setConfirmRequest({
        title: t.wsConfirmCreateSheetTitle,
        description: t.wsConfirmCreateSheetDesc,
        items: [
          `Spreadsheet: ${title}`,
          'Tabs: Summary, Invoices, Inventory, Customers, Payments',
        ],
        confirmLabel: t.wsCreateSheet,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          const folder = await ensureShonchoyDriveFolder(
            token,
            profile?.driveFolderId
          );
          const created = await createLedgerSpreadsheet(
            token,
            title,
            folder.id
          );
          await onUpdateProfile({
            linkedSpreadsheetId: created.spreadsheetId,
            driveFolderId: folder.id,
          });
          setSheetIdInput(created.spreadsheetId);
          const synced = await syncLedgerToSpreadsheet(
            token,
            created.spreadsheetId,
            { profile, invoices, items, customers, payments }
          );
          setSheetMeta(synced);
          if (synced.sheets[0]) setSelectedImportTab(synced.sheets[0].title);
          setDriveFiles(await listAppDriveFiles(token));
          setFeedback({
            text: `Created and synced "${synced.title}" (5 tabs) in Google Sheets.`,
            linkUrl: synced.spreadsheetUrl,
            linkLabel: 'Open Google Sheet',
          });
        },
      });
    });
  };

  const handleLinkExistingSheet = (e: React.FormEvent) => {
    e.preventDefault();
    void runWithWorkspaceToken(async (token) => {
      const cleanId = assertValidGoogleId(sheetIdInput, 'Spreadsheet');
      const meta = await getSpreadsheetMetadata(token, cleanId);
      await onUpdateProfile({ linkedSpreadsheetId: meta.spreadsheetId });
      setSheetMeta(meta);
      if (meta.sheets[0]) setSelectedImportTab(meta.sheets[0].title);
      setFeedback({
        text: `Linked spreadsheet "${meta.title}".`,
        linkUrl: meta.spreadsheetUrl,
        linkLabel: 'Open Google Sheet',
      });
    });
  };

  const handleSyncToSheet = () => {
    if (!sheetMeta) return;
    void runWithWorkspaceToken((token) => {
      setConfirmRequest({
        title: t.wsConfirmSyncSheetTitle,
        description: t.wsConfirmSyncSheetDesc,
        items: [
          `Target: ${sheetMeta.title}`,
          'Summary tab: Live KPIs & category totals',
          `Invoices tab: ${invoices.length} row(s)`,
          `Inventory tab: ${items.length} row(s)`,
          `Customers tab: ${customers.length} row(s)`,
          `Payments tab: ${payments.length} row(s)`,
        ],
        confirmLabel: t.wsSyncNow,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          const updatedMeta = await syncLedgerToSpreadsheet(
            token,
            sheetMeta.spreadsheetId,
            { profile, invoices, items, customers, payments }
          );
          setSheetMeta(updatedMeta);
          setFeedback({
            text: `Synced all 5 formatted tabs to "${updatedMeta.title}".`,
            linkUrl: updatedMeta.spreadsheetUrl,
            linkLabel: 'Open Google Sheet',
          });
        },
      });
    });
  };

  const handleUnifiedInvoiceBackup = () => {
    void runWithWorkspaceToken((token) => {
      setConfirmRequest({
        title: t.wsConfirmBackupAllTitle,
        description: t.wsConfirmBackupAllDesc,
        items: [
          sheetMeta
            ? `Google Sheet: ${sheetMeta.title}`
            : 'Google Sheet: Auto-create or sync Shonchoy Store Ledger',
          'Google Drive Folder: Shonchoy Business Records (same-day upsert)',
          `Invoices: ${invoices.length} | Customers: ${customers.length} | Payments: ${payments.length}`,
        ],
        confirmLabel: t.wsBackupAllInvoices,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          const result = await syncInvoiceBackupBundle(token, {
            profile,
            items,
            customers,
            invoices,
            payments,
            onUpdateProfile,
          });
          setSheetMeta(result.spreadsheet);
          setSheetIdInput(result.spreadsheet.spreadsheetId);
          if (result.spreadsheet.sheets[0]) {
            setSelectedImportTab(result.spreadsheet.sheets[0].title);
          }
          setDriveFiles(await listAppDriveFiles(token));
          setFeedback({
            text: `Backed up ${result.invoiceCount} invoice(s) to Google Sheets ("${result.spreadsheet.title}") and Google Drive ("${result.driveBackupFile.name}").`,
            linkUrl: result.spreadsheet.spreadsheetUrl,
            linkLabel: 'Open Google Sheet',
          });
        },
      });
    });
  };

  const handlePreviewSheetImport = () => {
    if (!sheetMeta || !selectedImportTab) return;
    void runWithWorkspaceToken(async (token) => {
      const rows = await readSheetRows(
        token,
        sheetMeta.spreadsheetId,
        selectedImportTab
      );
      if (rows.length < 2) {
        setSheetPreviewRows([]);
        setSheetCustomerPreviewRows([]);
        setFeedback({
          text: `Tab "${selectedImportTab}" has no data rows below headers.`,
        });
        return;
      }
      const headers = rows[0].map((h) => h.trim().toLowerCase());
      const findCol = (patterns: string[], fallbackIdx: number) => {
        const idx = headers.findIndex((h) =>
          patterns.some((p) => h.includes(p))
        );
        return idx >= 0 ? idx : fallbackIdx;
      };

      if (importTarget === 'customers') {
        const nameCol = findCol(['name', 'customer'], 1);
        const phoneCol = findCol(['phone', 'mobile', 'contact'], 2);
        const emailCol = findCol(['email', 'mail'], 3);
        const addrCol = findCol(['address', 'location'], 4);
        const parsedCustomers: ParsedSheetCustomerRow[] = [];
        for (const r of rows.slice(1)) {
          const rawName = String(r[nameCol] || '').trim();
          if (!rawName) continue;
          const rawEmail = String(r[emailCol] || '').trim();
          parsedCustomers.push({
            name: rawName.slice(0, 120),
            phone: String(r[phoneCol] || '').trim().slice(0, 32),
            email: rawEmail.slice(0, 254) || undefined,
            currentAddress: String(r[addrCol] || '').trim().slice(0, 300),
          });
        }
        setSheetPreviewRows([]);
        setSheetCustomerPreviewRows(parsedCustomers);
        setFeedback({
          text: `Loaded ${parsedCustomers.length} valid customer row(s) from "${selectedImportTab}".`,
        });
        return;
      }

      const skuCol = findCol(['sku', 'code'], 0);
      const nameCol = findCol(['name', 'item', 'product'], 1);
      const catCol = findCol(['category', 'group'], 2);
      const qtyCol = findCol(['qty', 'quantity', 'stock'], 3);
      const priceCol = findCol(['price', 'rate', 'unit'], 4);
      const alertCol = findCol(['alert', 'threshold', 'min'], 6);

      const parsed: ParsedSheetItemRow[] = [];
      for (const r of rows.slice(1)) {
        const rawSku = String(r[skuCol] || '').trim();
        const rawName = String(r[nameCol] || '').trim();
        if (!rawSku || !rawName) continue;
        parsed.push({
          sku: rawSku.toUpperCase().slice(0, 64),
          name: rawName.slice(0, 160),
          category:
            String(r[catCol] || 'General').trim().slice(0, 80) || 'General',
          quantity: Math.max(0, Math.trunc(Number(r[qtyCol] || 0)) || 0),
          price: Math.max(0.01, Number(r[priceCol] || 100) || 100),
          lowStockThreshold: Math.max(
            1,
            Math.trunc(Number(r[alertCol] || 10)) || 10
          ),
        });
      }
      setSheetCustomerPreviewRows([]);
      setSheetPreviewRows(parsed);
      setFeedback({
        text: `Loaded ${parsed.length} valid product row(s) from "${selectedImportTab}".`,
      });
    });
  };

  const handleImportPreviewedItems = async () => {
    if (sheetPreviewRows.length === 0) return;
    setError('');
    try {
      const result = await onImportInventoryRows(sheetPreviewRows);
      setSheetPreviewRows([]);
      setFeedback({
        text: `Imported ${result.createdCount} new SKU(s) into Inventory (${result.skippedCount} duplicate SKU(s) skipped).`,
      });
    } catch (err) {
      handleWorkspaceError(err, 'Failed to import inventory rows.');
    }
  };

  const handleImportPreviewedCustomers = async () => {
    if (sheetCustomerPreviewRows.length === 0 || !onImportCustomerRows) return;
    setError('');
    try {
      const result = await onImportCustomerRows(sheetCustomerPreviewRows);
      setSheetCustomerPreviewRows([]);
      setFeedback({
        text: `Imported ${result.createdCount} new customer(s) (${result.skippedCount} duplicate(s) skipped).`,
      });
    } catch (err) {
      handleWorkspaceError(err, 'Failed to import customer rows.');
    }
  };


  return {
    handleEnsureFolder,
    handleUploadDriveBackup,
    handleInspectDriveBackup,
    restoreFullLedger,
    handleRestoreCustomersFromBackup,
    handleRestoreInventoryFromBackup,
    handleDeleteDriveFile,
    handleCreateMasterSheet,
    handleLinkExistingSheet,
    handleSyncToSheet,
    handleUnifiedInvoiceBackup,
    handlePreviewSheetImport,
    handleImportPreviewedItems,
    handleImportPreviewedCustomers,
  };
}
