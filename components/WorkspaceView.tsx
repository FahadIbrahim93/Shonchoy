import { auth, workspaceAuthorization, clearWorkspaceAccessToken } from '../services/firebase';
import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,ExternalLink,
  FileSpreadsheet,FolderOpen,
  HardDriveUpload,Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Customer,
  InventoryItem,
  Invoice,
  Locale,
  Payment,
  ShonchoySummary,
  UserBusinessProfile,
} from '../types';
import { formatBDT, TRANSLATIONS } from '../i18n';
import {
  connectWorkspaceSession,subscribeWorkspaceToken,
} from '../services/firebase';

import { getAccentTheme } from '../services/theme';
import {
  parseDriveBackupSnapshot,
  syncInvoiceBackupBundle,
  type ParsedDriveBackupSnapshot,
} from '../services/workspaceInvoiceSync';
import {
  assertValidGoogleId,createLedgerSpreadsheet,deleteDriveFile,ensureShonchoyDriveFolder,getSpreadsheetMetadata,
  listAppDriveFiles,readDriveJsonFile,
  readSheetRows,
  syncLedgerToSpreadsheet,uploadJsonBackupToDrive,
  WorkspaceApiError,type DriveFileItem,
  type SpreadsheetMetadata,
} from '../services/workspaceApi';
import { GoogleSignInButton } from './GoogleSignInButton';
import {
  WorkspaceConfirmModal,
  type WorkspaceConfirmRequest,
} from './WorkspaceConfirmModal';

interface WorkspaceViewProps {
  locale: Locale;
  userEmail: string;
  profile: UserBusinessProfile | null;
  items: InventoryItem[];
  customers: Customer[];
  invoices: Invoice[];
  payments: Payment[];
  onImportInventoryRows: (
    rows: {
      name: string;
      sku: string;
      category: string;
      quantity: number;
      price: number;
      lowStockThreshold: number;
    }[]
  ) => Promise<{ createdCount: number; skippedCount: number }>;
  onImportCustomerRows?: (
    rows: {
      name: string;
      phone?: string;
      email?: string;
      currentAddress?: string;
    }[]
  ) => Promise<{ createdCount: number; skippedCount: number }>;
}

type SheetImportTarget = 'inventory' | 'customers';

interface ParsedSheetItemRow {
  sku: string;
  name: string;
  category: string;
  quantity: number;
  price: number;
  lowStockThreshold: number;
}

interface ParsedSheetCustomerRow {
  name: string;
  phone: string;
  email?: string;
  currentAddress: string;
}

export const WorkspaceView: React.FC<WorkspaceViewProps> = (props) => {
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => subscribeWorkspaceToken(setKey), []);
  if (key) return <ConnectedWorkspace key={key} {...props} sessionKey={key} />;
  const bn = props.locale === 'bn';
  return <section className="space-y-4 rounded-xl border bg-white p-6">
    <h2>{bn ? 'Drive ব্যাকআপ ও Sheets রিপোর্ট' : 'Drive backups and Sheets reports'}</h2>
    <p>{bn ? 'এই দোকানের জন্য অ্যাপের তৈরি ফাইল ব্যবহারের অনুমতি দিন। বিল করতে এই সংযোগ লাগে না।' : 'Optional. Connect to back up this shop and create reports in app-created files. Billing works without Google Drive.'}</p>
    <GoogleSignInButton disabled={busy} label={bn ? 'Drive ও Sheets সংযোগ করুন' : 'Connect Drive and Sheets'} onClick={async () => {
      setBusy(true); setError('');
      try { await connectWorkspaceSession(); }
      catch { setError(bn ? 'সংযোগ হয়নি। আবার চেষ্টা করতে পারেন।' : 'Connection was not completed. You can try again.'); }
      finally { setBusy(false); }
    }} />
    {error && <p role="alert">{error}</p>}
  </section>;
};

const ConnectedWorkspace: React.FC<WorkspaceViewProps & { sessionKey: string }> = ({
  sessionKey,
  locale,
  userEmail,
  profile: ownerProfile,
  items,
  customers,
  invoices,
  payments,

  onImportInventoryRows,
  onImportCustomerRows,
}) => {
  const [links, setLinks] = useState({ linkedSpreadsheetId: '', driveFolderId: '' });
  const profile = ownerProfile ? { ...ownerProfile, ...links } : null;
  const updateSessionLinks = async (updates: Partial<typeof links>) => {
    workspaceAuthorization(sessionKey);
    setLinks(previous => ({
      linkedSpreadsheetId: updates.linkedSpreadsheetId ?? previous.linkedSpreadsheetId,
      driveFolderId: updates.driveFolderId ?? previous.driveFolderId,
    }));
  };
  const t = TRANSLATIONS[locale];
  const theme = getAccentTheme(profile?.brandAccent);

  const accessToken = sessionKey;
  const [feedback, setFeedback] = useState<{
    text: string;
    linkUrl?: string;
    linkLabel?: string;
  } | null>(null);
  const [error, setError] = useState('');

  // Confirmation modal state
  const [confirmRequest, setConfirmRequest] =
    useState<WorkspaceConfirmRequest | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Sheets & Drive state
  const [sheetIdInput, setSheetIdInput] = useState(
    profile?.linkedSpreadsheetId || ''
  );
  const [sheetMeta, setSheetMeta] = useState<SpreadsheetMetadata | null>(null);
  const [selectedImportTab, setSelectedImportTab] = useState('');
  const [importTarget, setImportTarget] =
    useState<SheetImportTarget>('inventory');
  const [sheetPreviewRows, setSheetPreviewRows] = useState<ParsedSheetItemRow[]>(
    []
  );
  const [sheetCustomerPreviewRows, setSheetCustomerPreviewRows] = useState<
    ParsedSheetCustomerRow[]
  >([]);
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [loadingWorkspaceData, setLoadingWorkspaceData] = useState(false);
  const [inspectingFileId, setInspectingFileId] = useState<string | null>(null);
  const [inspectedBackup, setInspectedBackup] = useState<{
    fileName: string;
    snapshot: ParsedDriveBackupSnapshot;
    raw: unknown;
  } | null>(null);

  const handleWorkspaceError = useCallback((err: unknown, fallback: string) => {
    if (err instanceof WorkspaceApiError) {
      setError(err.message);
      return;
    }
    setError(err instanceof Error ? err.message : fallback);
  }, []);

  const refresh = useCallback(async () => {
    setLoadingWorkspaceData(true);
    try { setDriveFiles(await listAppDriveFiles(sessionKey)); }
    catch (error) { handleWorkspaceError(error, 'Could not load shop files.'); }
    finally { setLoadingWorkspaceData(false); }
  }, [sessionKey, handleWorkspaceError]);
  useEffect(() => { void refresh(); }, [refresh]);

  const runWithWorkspaceToken = async (action: (key: string) => void | Promise<void>) => {
    try {
      workspaceAuthorization(sessionKey);
      await action(sessionKey);
    } catch (error) { handleWorkspaceError(error, 'Reconnect Drive and Sheets.'); }
  };

  const executeConfirmed = async () => {
    if (!confirmRequest) return;
    setConfirmBusy(true);
    setError('');
    try {
      workspaceAuthorization(sessionKey);
      await confirmRequest.onConfirm();
      setConfirmRequest(null);
    } catch (err) {
      setConfirmRequest(null);
      handleWorkspaceError(err, 'Google Workspace operation failed.');
    } finally {
      setConfirmBusy(false);
    }
  };

  // --- Drive & Sheets Handlers ---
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
          await updateSessionLinks({ driveFolderId: folder.id });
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
        ],
        confirmLabel: t.wsUploadBackup,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          const folder = await ensureShonchoyDriveFolder(
            token,
            profile?.driveFolderId
          );
          if (folder.id !== profile?.driveFolderId) {
            await updateSessionLinks({ driveFolderId: folder.id });
          }
          const uploaded = await uploadJsonBackupToDrive(
            token,
            folder.id,
            fileName,
            {
              exportedAt: new Date().toISOString(),
              businessProfile: profile,
              items,
              customers,
              invoices,
              payments,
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
        const bearer = await user.getIdToken();
        const { signal } = workspaceAuthorization(sessionKey);
        const response = await fetch('/api/v1/restore', { signal,
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + bearer },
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
            await updateSessionLinks({ linkedSpreadsheetId: '' });
            setSheetMeta(null);
          }
          if (file.id === profile?.driveFolderId) {
            await updateSessionLinks({ driveFolderId: '' });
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
          await updateSessionLinks({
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
      if (!driveFiles.some(f => f.id === cleanId && f.mimeType === 'application/vnd.google-apps.spreadsheet')) throw new Error('Select a report created for this shop.');
      const meta = await getSpreadsheetMetadata(token, cleanId);
      await updateSessionLinks({ linkedSpreadsheetId: meta.spreadsheetId });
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
            onUpdateProfile: updateSessionLinks,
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

  return (
    <div className="space-y-6">
      {/* Connection Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">
              {t.wsTitle}
            </h2>
            <p className="text-xs text-slate-500">
              {userEmail} ·{' '}
              {accessToken ? t.wsConnectedState : t.wsDisconnectedState}
            </p>

          </div>

          <div className="flex items-center gap-3">
            <button type="button" onClick={clearWorkspaceAccessToken}>{locale === 'bn' ? 'সংযোগ বিচ্ছিন্ন করুন' : 'Disconnect'}</button>
              <button type="button" onClick={() => void refresh()}
                disabled={loadingWorkspaceData}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  size={14}
                  className={loadingWorkspaceData ? 'animate-spin' : ''}
                />
                {t.wsRefreshData}
              </button>
          </div>
        </div>
      </section>

      {feedback && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm rounded-lg flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={16} className="shrink-0" />
            <span>{feedback.text}</span>
          </div>
          {feedback.linkUrl && (
            <a
              href={feedback.linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold underline shrink-0"
            >
              {feedback.linkLabel || 'Open'} <ExternalLink size={12} />
            </a>
          )}
        </div>
      )}

      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            className="text-xs font-medium underline shrink-0"
          >
            {t.close}
          </button>
        </div>
      )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Google Sheets Sync & Import */}
              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
                  <div className="flex items-start gap-3">
                    <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
                      <FileSpreadsheet size={18} />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        {t.wsSheetsTitle}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {t.wsSheetsDesc}
                      </p>
                    </div>
                  </div>
                  {sheetMeta && (
                    <a
                      href={sheetMeta.spreadsheetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 underline whitespace-nowrap shrink-0"
                    >
                      Open <ExternalLink size={12} />
                    </a>
                  )}
                </div>

                {sheetMeta ? (
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {sheetMeta.title}
                        </p>
                        <p className="text-xs text-slate-500 font-mono mt-0.5">
                          ID: {sheetMeta.spreadsheetId} · Tabs:{' '}
                          {sheetMeta.sheets.map((s) => s.title).join(', ')}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleUnifiedInvoiceBackup}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
                      >
                        <HardDriveUpload size={13} /> {t.wsBackupAllInvoices}
                      </button>
                      <button
                        type="button"
                        onClick={handleSyncToSheet}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 bg-white rounded-lg hover:bg-slate-50"
                      >
                        <RefreshCw size={13} /> {t.wsSyncNow}
                      </button>
                      <button
                        type="button"
                        onClick={handleCreateMasterSheet}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 bg-white rounded-lg hover:bg-slate-50"
                      >
                        <Plus size={13} /> {t.wsCreateSheet}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleUnifiedInvoiceBackup}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
                    >
                      <HardDriveUpload size={14} /> {t.wsBackupAllInvoices}
                    </button>
                    <button
                      type="button"
                      onClick={handleCreateMasterSheet}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 bg-white rounded-lg hover:bg-slate-50"
                    >
                      <Plus size={14} /> {t.wsCreateSheet}
                    </button>
                  </div>
                )}

                <form onSubmit={handleLinkExistingSheet} className="flex gap-2">
                  <select aria-label={t.wsLinkExistingSheet} value={sheetIdInput} onChange={event => setSheetIdInput(event.target.value)}>
                    <option value="">{t.wsLinkExistingSheet}</option>
                    {driveFiles.filter(file => file.mimeType === 'application/vnd.google-apps.spreadsheet').map(file =>
                      <option key={file.id} value={file.id}>{file.name}</option>)}
                  </select>
                  <button disabled={!sheetIdInput}>{t.wsLinkSheetBtn}</button>
                </form>
                {sheetMeta && sheetMeta.sheets.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-800">
                        {t.wsImportCustomersTitle}
                      </p>
                      <div className="inline-flex p-0.5 bg-slate-100 rounded-lg text-[11px]">
                        <button
                          type="button"
                          onClick={() => {
                            setImportTarget('inventory');
                            setSheetCustomerPreviewRows([]);
                          }}
                          className={`px-2.5 py-1 rounded-md font-medium ${
                            importTarget === 'inventory'
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600'
                          }`}
                        >
                          {t.wsImportTargetInventory}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setImportTarget('customers');
                            setSheetPreviewRows([]);
                          }}
                          className={`px-2.5 py-1 rounded-md font-medium ${
                            importTarget === 'customers'
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600'
                          }`}
                        >
                          {t.wsImportTargetCustomers}
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={selectedImportTab}
                        onChange={(e) => {
                          const nextTab = e.target.value;
                          setSelectedImportTab(nextTab);
                          if (nextTab.toLowerCase().includes('customer')) {
                            setImportTarget('customers');
                          } else if (nextTab.toLowerCase().includes('inventory')) {
                            setImportTarget('inventory');
                          }
                        }}
                        className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                      >
                        {sheetMeta.sheets.map((s) => (
                          <option key={s.sheetId} value={s.title}>
                            {s.title}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handlePreviewSheetImport}
                        className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
                      >
                        {t.wsPreviewRows}
                      </button>
                      {sheetPreviewRows.length > 0 && (
                        <button
                          type="button"
                          onClick={handleImportPreviewedItems}
                          className={`px-3.5 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
                        >
                          Import {sheetPreviewRows.length} SKU(s)
                        </button>
                      )}
                      {sheetCustomerPreviewRows.length > 0 && onImportCustomerRows && (
                        <button
                          type="button"
                          onClick={handleImportPreviewedCustomers}
                          className={`px-3.5 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
                        >
                          Import {sheetCustomerPreviewRows.length} Customer(s)
                        </button>
                      )}
                    </div>

                    {sheetPreviewRows.length > 0 && (
                      <div className="border border-slate-200 rounded-lg overflow-hidden max-h-48 overflow-y-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 text-left">
                            <tr>
                              <th className="px-3 py-2 font-medium">SKU</th>
                              <th className="px-3 py-2 font-medium">Name</th>
                              <th className="px-3 py-2 font-medium text-right">
                                Qty
                              </th>
                              <th className="px-3 py-2 font-medium text-right">
                                Price
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {sheetPreviewRows.map((row, idx) => (
                              <tr key={`${row.sku}-${idx}`}>
                                <td className="px-3 py-2 font-mono">
                                  {row.sku}
                                </td>
                                <td className="px-3 py-2">{row.name}</td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">
                                  {row.quantity}
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">
                                  {formatBDT(row.price)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {sheetCustomerPreviewRows.length > 0 && (
                      <div className="border border-slate-200 rounded-lg overflow-hidden max-h-48 overflow-y-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 text-left">
                            <tr>
                              <th className="px-3 py-2 font-medium">{t.customer}</th>
                              <th className="px-3 py-2 font-medium">{t.phone}</th>
                              <th className="px-3 py-2 font-medium">{t.email}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {sheetCustomerPreviewRows.map((row, idx) => (
                              <tr key={`${row.name}-${idx}`}>
                                <td className="px-3 py-2 font-medium">{row.name}</td>
                                <td className="px-3 py-2 font-mono">
                                  {row.phone || '—'}
                                </td>
                                <td className="px-3 py-2">
                                  {row.email || '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Google Drive Folder & Files */}
              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
                  <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
                    <FolderOpen size={18} />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      {t.wsDriveTitle}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {t.wsDriveDesc}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleEnsureFolder}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
                  >
                    <FolderOpen size={14} /> {t.wsEnsureFolder}
                  </button>
                  <button
                    type="button"
                    onClick={handleUploadDriveBackup}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
                  >
                    <HardDriveUpload size={14} /> {t.wsUploadBackup}
                  </button>
                </div>

                {profile?.driveFolderId && (
                  <p className="text-xs text-slate-500 font-mono">
                    Records Folder ID: {profile.driveFolderId}
                  </p>
                )}

                <div className="border-t border-slate-100 pt-4 space-y-2.5">
                  <h4 className="text-xs font-semibold text-slate-700">
                    {t.wsRecentDriveFiles} ({driveFiles.length})
                  </h4>
                  {driveFiles.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4">
                      {t.wsNoDriveFiles}
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                      {driveFiles.map((file) => {
                        const isJsonBackup =
                          file.name.toLowerCase().endsWith('.json') ||
                          file.mimeType.includes('json');
                        return (
                          <div
                            key={file.id}
                            className="py-2.5 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-slate-900 truncate">
                                {file.name}
                              </p>
                              <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                                {file.mimeType.includes('spreadsheet')
                                  ? 'Sheet'
                                  : file.mimeType.includes('document')
                                  ? 'Doc'
                                  : file.mimeType.includes('folder')
                                  ? 'Folder'
                                  : file.mimeType.includes('pdf')
                                  ? 'PDF'
                                  : 'Backup JSON'}
                                {file.modifiedTime
                                  ? ` · ${file.modifiedTime.slice(0, 10)}`
                                  : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              {isJsonBackup && (
                                <button
                                  type="button"
                                  disabled={inspectingFileId === file.id}
                                  onClick={() => handleInspectDriveBackup(file)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 border border-emerald-200 bg-emerald-50 rounded-md hover:bg-emerald-100 disabled:opacity-50"
                                >
                                  <RotateCcw size={11} />
                                  {inspectingFileId === file.id
                                    ? '...'
                                    : t.wsInspectBackup}
                                </button>
                              )}
                              {file.webViewLink && (
                                <a
                                  href={file.webViewLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                                >
                                  Open
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteDriveFile(file)}
                                aria-label={`${t.delete} ${file.name}`}
                                className="p-1.5 text-slate-400 hover:text-red-600 rounded-md hover:bg-red-50"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>
            </div>
      {/* Drive Backup Snapshot Inspector Modal */}
      {inspectedBackup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setInspectedBackup(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {t.wsRestoreBackupTitle}
                </h3>
                <p className="text-xs text-slate-500 font-mono mt-0.5">
                  {inspectedBackup.fileName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedBackup(null)}
                aria-label={t.close}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {inspectedBackup.snapshot.exportedAt && (
                <p className="text-xs text-slate-600 font-mono">
                  Exported: {inspectedBackup.snapshot.exportedAt.slice(0, 19).replace('T', ' ')}
                </p>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                <div>
                  <span className="text-slate-500 block">{t.invoices}</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {inspectedBackup.snapshot.invoicesCount}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">{t.customers}</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {inspectedBackup.snapshot.customers.length}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">{t.inventory}</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {inspectedBackup.snapshot.items.length}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">{t.payments}</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {inspectedBackup.snapshot.paymentsCount}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5 pt-2">
                <button type="button" onClick={restoreFullLedger} className="px-3 py-2 border rounded-lg">
                  {locale === 'bn' ? 'সম্পূর্ণ হিসাব ফেরান' : 'Restore full ledger'}
                </button>
                {inspectedBackup.snapshot.customers.length > 0 &&
                  onImportCustomerRows && (
                    <button
                      type="button"
                      onClick={handleRestoreCustomersFromBackup}
                      className={`px-3.5 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
                    >
                      {t.wsRestoreCustomers} (
                      {inspectedBackup.snapshot.customers.length})
                    </button>
                  )}
                {inspectedBackup.snapshot.items.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRestoreInventoryFromBackup}
                    className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
                  >
                    {t.wsRestoreInventory} (
                    {inspectedBackup.snapshot.items.length})
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {confirmRequest && (
        <WorkspaceConfirmModal
          request={confirmRequest}
          busy={confirmBusy}
          onCancel={() => {
            if (!confirmBusy) setConfirmRequest(null);
          }}
          onConfirm={() => void executeConfirmed()}
        />
      )}
    </div>
  );
};
