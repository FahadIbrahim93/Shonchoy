import { auth } from '../services/firebase';
import { due } from '../services/invoiceBalance';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  HardDriveUpload,
  Link2,
  Mail,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CreditNote,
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
  connectWorkspaceSession,
  ensureWorkspaceSessionToken,
  subscribeWorkspaceToken,
} from '../services/firebase';
import {
  buildInvoiceEmailDraft,
  sendBulkInvoiceRemindersViaGmail,
  sendInvoicePdfViaGmail,
} from '../services/gmailInvoiceService';
import { WORKSPACE_SCOPE_CATALOG } from '../services/googleWorkspaceAuth';
import {
  hasNonAsciiInvoiceText,
  sanitizePdfFilename,
} from '../services/invoicePdf';
import { getAccentTheme } from '../services/theme';
import {
  parseDriveBackupSnapshot,
  syncInvoiceBackupBundle,
  type ParsedDriveBackupSnapshot,
} from '../services/workspaceInvoiceSync';
import {
  assertValidGoogleId,
  createBusinessReportDoc,
  createCalendarEvent,
  createInvoiceGoogleDoc,
  createLedgerSpreadsheet,
  createTask,
  deleteCalendarEvent,
  deleteDriveFile,
  deleteTask,
  ensureShonchoyDriveFolder,
  exportRichInvoicePdfViaDocs,
  getSpreadsheetMetadata,
  listAppDriveFiles,
  listTaskLists,
  listTasks,
  listUpcomingCalendarEvents,
  readDriveJsonFile,
  readSheetRows,
  syncLedgerToSpreadsheet,
  toggleTaskStatus,
  uploadJsonBackupToDrive,
  WorkspaceApiError,
  type CreatedGoogleDoc,
  type DriveFileItem,
  type SpreadsheetMetadata,
  type WorkspaceCalendarEvent,
  type WorkspaceTask,
  type WorkspaceTaskList,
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
  summary: ShonchoySummary;
  items: InventoryItem[];
  customers: Customer[];
  invoices: Invoice[];
  payments: Payment[];
  creditNotes?: CreditNote[];
  onUpdateProfile: (
    updates: Partial<
      Omit<UserBusinessProfile, 'uid' | 'email' | 'role' | 'createdAt' | 'updatedAt'>
    >
  ) => Promise<void>;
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

type WorkspaceTab = 'sheetsDrive' | 'docs' | 'comms';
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

export const WorkspaceView: React.FC<WorkspaceViewProps> = ({
  locale,
  userEmail,
  profile,
  summary,
  items,
  customers,
  invoices,
  payments,
  creditNotes = [],
  onUpdateProfile,
  onImportInventoryRows,
  onImportCustomerRows,
}) => {
  const t = TRANSLATIONS[locale];
  const theme = getAccentTheme(profile?.brandAccent);

  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('sheetsDrive');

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
  const [loadedTabs, setLoadedTabs] = useState<Record<WorkspaceTab, boolean>>({
    sheetsDrive: false,
    docs: false,
    comms: false,
  });
  const [inspectingFileId, setInspectingFileId] = useState<string | null>(null);
  const [inspectedBackup, setInspectedBackup] = useState<{
    fileName: string;
    snapshot: ParsedDriveBackupSnapshot;
    raw: unknown;
  } | null>(null);

  // Docs state
  const [selectedDocInvoiceId, setSelectedDocInvoiceId] = useState(
    invoices[0]?.id || ''
  );
  const [recentDocs, setRecentDocs] = useState<CreatedGoogleDoc[]>([]);

  // Gmail & Overdue queue state
  const [emailInvoiceId, setEmailInvoiceId] = useState('');
  const [emailTo, setEmailTo] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [emailLocale, setEmailLocale] = useState<Locale>(locale);
  const [attachInvoicePdf, setAttachInvoicePdf] = useState(true);
  const [selectedReminderIds, setSelectedReminderIds] = useState<string[]>([]);

  // Calendar state
  const [calendarEvents, setCalendarEvents] = useState<WorkspaceCalendarEvent[]>(
    []
  );
  const [eventSummary, setEventSummary] = useState('');
  const [eventDate, setEventDate] = useState(() =>
    new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  );
  const [eventTime, setEventTime] = useState('10:00');
  const [eventNotes, setEventNotes] = useState('');

  // Tasks state
  const [taskLists, setTaskLists] = useState<WorkspaceTaskList[]>([]);
  const [selectedTaskListId, setSelectedTaskListId] = useState('@default');
  const [tasks, setTasks] = useState<WorkspaceTask[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDue, setNewTaskDue] = useState('');
  const [newTaskNotes, setNewTaskNotes] = useState('');

  useEffect(() => {
    return subscribeWorkspaceToken((token) => {
      setAccessToken(token);
      if (!token) {
        setLoadedTabs({ sheetsDrive: false, docs: false, comms: false });
      }
    });
  }, []);

  useEffect(() => {
    if (profile?.linkedSpreadsheetId) {
      setSheetIdInput(profile.linkedSpreadsheetId);
    }
  }, [profile?.linkedSpreadsheetId]);

  useEffect(() => {
    if (!selectedDocInvoiceId && invoices[0]) {
      setSelectedDocInvoiceId(invoices[0].id);
    }
  }, [invoices, selectedDocInvoiceId]);

  const handleWorkspaceError = useCallback((err: unknown, fallback: string) => {
    if (err instanceof WorkspaceApiError) {
      setError(err.message);
      return;
    }
    setError(err instanceof Error ? err.message : fallback);
  }, []);

  const loadTabWorkspaceData = useCallback(
    async (
      token: string,
      tab: WorkspaceTab,
      options?: { force?: boolean; listIdOverride?: string }
    ) => {
      setLoadingWorkspaceData(true);
      setError('');
      try {
        if (tab === 'sheetsDrive') {
          const filesRes = await listAppDriveFiles(token);
          setDriveFiles(filesRes);
          if (profile?.linkedSpreadsheetId) {
            try {
              const meta = await getSpreadsheetMetadata(
                token,
                profile.linkedSpreadsheetId
              );
              setSheetMeta(meta);
              if (meta.sheets.length > 0) {
                setSelectedImportTab((prev) =>
                  prev && meta.sheets.some((s) => s.title === prev)
                    ? prev
                    : meta.sheets[0].title
                );
              }
            } catch {
              setSheetMeta(null);
            }
          }
        } else if (tab === 'docs') {
          if (!loadedTabs.sheetsDrive || options?.force) {
            setDriveFiles(await listAppDriveFiles(token));
          }
        } else if (tab === 'comms') {
          const targetListId =
            options?.listIdOverride || selectedTaskListId || '@default';
          const [eventsRes, listsRes, tasksRes] = await Promise.all([
            listUpcomingCalendarEvents(token),
            listTaskLists(token),
            listTasks(token, targetListId),
          ]);
          setCalendarEvents(eventsRes);
          setTaskLists(listsRes);
          setTasks(tasksRes);
        }
        setLoadedTabs((prev) =>
          options?.force
            ? {
                sheetsDrive: tab === 'sheetsDrive',
                docs: tab === 'docs',
                comms: tab === 'comms',
              }
            : { ...prev, [tab]: true }
        );
      } catch (err) {
        handleWorkspaceError(err, 'Unable to load Google Workspace data.');
      } finally {
        setLoadingWorkspaceData(false);
      }
    },
    [
      handleWorkspaceError,
      loadedTabs.sheetsDrive,
      profile?.linkedSpreadsheetId,
      selectedTaskListId,
    ]
  );

  useEffect(() => {
    if (accessToken && !loadedTabs[activeTab]) {
      void loadTabWorkspaceData(accessToken, activeTab);
    }
  }, [accessToken, activeTab, loadedTabs, loadTabWorkspaceData]);

  const handleConnectWorkspace = async () => {
    setError('');
    setConnecting(true);
    try {
      await connectWorkspaceSession();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to connect Google Workspace.'
      );
    } finally {
      setConnecting(false);
    }
  };

  const runWithWorkspaceToken = useCallback(
    async (action: (token: string) => void | Promise<void>) => {
      setError('');
      setConnecting(true);
      try {
        const token = accessToken || (await ensureWorkspaceSessionToken());
        await action(token);
      } catch (err) {
        handleWorkspaceError(err, 'Unable to connect Google Workspace.');
      } finally {
        setConnecting(false);
      }
    },
    [accessToken, handleWorkspaceError]
  );

  const executeConfirmed = async () => {
    if (!confirmRequest) return;
    setConfirmBusy(true);
    setError('');
    try {
      await confirmRequest.onConfirm();
      setConfirmRequest(null);
    } catch (err) {
      setConfirmRequest(null);
      handleWorkspaceError(err, 'Google Workspace operation failed.');
    } finally {
      setConfirmBusy(false);
    }
  };

  const resolveCustomerEmailForInvoice = useCallback(
    (inv: Invoice): string => {
      if (inv.customerEmail) return inv.customerEmail;
      const matched = customers.find(
        (c) =>
          (inv.customerId && c.id === inv.customerId) ||
          c.name.toLowerCase() === inv.customerName.toLowerCase() ||
          (inv.customerPhone && c.phone === inv.customerPhone)
      );
      return matched?.email || '';
    },
    [customers]
  );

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

  // --- Google Docs Handlers ---
  const handleGenerateBusinessReportDoc = () => {
    void runWithWorkspaceToken((token) => {
      setConfirmRequest({
        title: t.wsConfirmCreateReportDocTitle,
        description: t.wsConfirmCreateReportDocDesc,
        items: [
          `Collected Revenue: ${formatBDT(summary.totalRevenue)}`,
          `Unpaid Receivables: ${formatBDT(summary.unpaidAmount)} (${summary.unpaidCount} invoices)`,
          `Inventory Valuation: ${formatBDT(summary.inventoryValue)} (${summary.totalItems} SKUs)`,
        ],
        confirmLabel: t.wsGenerateReportDoc,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          const folder = await ensureShonchoyDriveFolder(
            token,
            profile?.driveFolderId
          );
          if (folder.id !== profile?.driveFolderId) {
            await onUpdateProfile({ driveFolderId: folder.id });
          }
          const created = await createBusinessReportDoc(
            token,
            { profile, summary, invoices, items, customers, payments },
            folder.id
          );
          setRecentDocs((prev) => [created, ...prev.slice(0, 7)]);
          setDriveFiles(await listAppDriveFiles(token));
          setFeedback({
            text: `Created Google Doc "${created.title}".`,
            linkUrl: created.documentUrl,
            linkLabel: 'Open Google Doc',
          });
        },
      });
    });
  };

  const handleGenerateInvoiceDoc = () => {
    const inv = invoices.find((i) => i.id === selectedDocInvoiceId);
    if (!inv) return;
    void runWithWorkspaceToken((token) => {
      setConfirmRequest({
        title: t.wsConfirmCreateInvoiceDocTitle,
        description: t.wsConfirmCreateInvoiceDocDesc,
        items: [
          `Invoice: ${inv.invoiceNumber}`,
          `Customer: ${inv.customerName}`,
          `Total: ${formatBDT(inv.total)} (${inv.paid ? t.paid : t.unpaid})`,
        ],
        confirmLabel: t.wsCreateInvoiceDoc,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          const folder = await ensureShonchoyDriveFolder(
            token,
            profile?.driveFolderId
          );
          if (folder.id !== profile?.driveFolderId) {
            await onUpdateProfile({ driveFolderId: folder.id });
          }
          const created = await createInvoiceGoogleDoc(
            token,
            inv,
            profile,
            folder.id
          );
          setRecentDocs((prev) => [created, ...prev.slice(0, 7)]);
          setDriveFiles(await listAppDriveFiles(token));
          setFeedback({
            text: `Created Google Doc "${created.title}".`,
            linkUrl: created.documentUrl,
            linkLabel: 'Open Google Doc',
          });
        },
      });
    });
  };

  // --- Gmail Handlers ---
  const handlePopulateEmailFromInvoice = (
    invoiceId: string,
    overrideLocale?: Locale
  ) => {
    setEmailInvoiceId(invoiceId);
    const inv = invoices.find((i) => i.id === invoiceId);
    if (!inv) return;
    const matchedEmail = resolveCustomerEmailForInvoice(inv);
    if (matchedEmail) {
      setEmailTo(matchedEmail);
    }
    const targetLocale = overrideLocale ?? emailLocale;
    const draft = buildInvoiceEmailDraft(inv, profile, targetLocale);
    setEmailSubject(draft.subject);
    setEmailBody(draft.body);
  };

  const handleChangeEmailLocale = (nextLocale: Locale) => {
    setEmailLocale(nextLocale);
    if (emailInvoiceId) {
      const inv = invoices.find((i) => i.id === emailInvoiceId);
      if (inv) {
        const draft = buildInvoiceEmailDraft(inv, profile, nextLocale);
        setEmailSubject(draft.subject);
        setEmailBody(draft.body);
      }
    }
  };

  const handleSendEmail = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTo = emailTo.trim();
    const cleanSubject = emailSubject.trim();
    const cleanBody = emailBody.trim();
    if (!cleanTo || !cleanSubject || !cleanBody) {
      setError('Recipient email, subject, and message body are required.');
      return;
    }
    const selectedInvoice =
      invoices.find((i) => i.id === emailInvoiceId) || null;
    const willAttachPdf = Boolean(selectedInvoice && attachInvoicePdf);
    const isUnicodeSelected = selectedInvoice
      ? hasNonAsciiInvoiceText(selectedInvoice, profile)
      : false;
    const pdfFilename = selectedInvoice
      ? sanitizePdfFilename(selectedInvoice.invoiceNumber)
      : '';

    void runWithWorkspaceToken((token) => {
      setConfirmRequest({
        title: t.wsConfirmSendEmailTitle,
        description: t.wsConfirmSendEmailDesc,
        items: [
          `To: ${cleanTo}`,
          ...(profile?.businessEmail?.trim()
            ? [`Reply-To: ${profile.businessEmail.trim()}`]
            : []),
          `Subject: ${cleanSubject}`,
          willAttachPdf
            ? `Attachment: ${pdfFilename} (${
                isUnicodeSelected ? 'Rich Unicode PDF' : 'PDF Invoice'
              })`
            : 'Attachment: None',
          `Preview: ${cleanBody.slice(0, 120)}${
            cleanBody.length > 120 ? '...' : ''
          }`,
        ],
        confirmLabel: t.wsSendEmail,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          let pdfBytesOverride: Uint8Array | undefined;
          let pdfFilenameOverride: string | undefined;
          if (willAttachPdf && selectedInvoice && isUnicodeSelected) {
            const folder = await ensureShonchoyDriveFolder(
              token,
              profile?.driveFolderId
            );
            const rich = await exportRichInvoicePdfViaDocs(
              token,
              selectedInvoice,
              profile,
              folder.id,
              { keepDoc: false, savePdfToDrive: false }
            );
            pdfBytesOverride = rich.bytes;
            pdfFilenameOverride = rich.filename;
          }
          const sent = await sendInvoicePdfViaGmail(token, {
            to: cleanTo,
            subject: cleanSubject,
            body: cleanBody,
            invoice: selectedInvoice,
            profile,
            attachPdf: willAttachPdf,
            pdfBytesOverride,
            pdfFilenameOverride,
          });
          setFeedback({
            text: sent.attachmentFilename
              ? `Invoice PDF (${sent.attachmentFilename}) sent via Gmail to ${cleanTo}.`
              : `Email sent via Gmail to ${cleanTo}.`,
          });
        },
      });
    });
  };

  // --- Overdue Collection Queue Handlers ---
  const unpaidQueue = useMemo(() => {
    const now = Date.now();
    return invoices
      .filter((i) => !i.paid)
      .slice()
      .sort(
        (a, b) =>
          new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      )
      .map((inv) => ({
        invoice: inv,
        email: resolveCustomerEmailForInvoice(inv),
        ageDays: Math.max(
          0,
          Math.floor((now - new Date(inv.createdAt).getTime()) / 86_400_000)
        ),
      }));
  }, [invoices, resolveCustomerEmailForInvoice]);

  const handleToggleReminderSelect = (invoiceId: string) => {
    setSelectedReminderIds((prev) =>
      prev.includes(invoiceId)
        ? prev.filter((id) => id !== invoiceId)
        : [...prev, invoiceId]
    );
  };

  const handleSendBulkReminders = () => {
    const targets = unpaidQueue
      .filter(
        (entry) => entry.email && selectedReminderIds.includes(entry.invoice.id)
      )
      .map((entry) => ({
        invoice: entry.invoice,
        to: entry.email,
      }));
    if (targets.length === 0) return;

    void runWithWorkspaceToken((token) => {
      setConfirmRequest({
        title: t.wsConfirmBulkRemindersTitle,
        description: t.wsConfirmBulkRemindersDesc,
        items: targets.map(
          (tgt) => `${tgt.invoice.invoiceNumber} -> ${tgt.to}`
        ),
        confirmLabel: t.wsSendSelectedReminders,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          const result = await sendBulkInvoiceRemindersViaGmail(
            token,
            targets,
            profile,
            emailLocale
          );
          setSelectedReminderIds([]);
          if (result.failed.length > 0 && result.sent.length === 0) {
            throw new Error(
              result.failed[0].error || 'Failed to send bulk reminders.'
            );
          }
          setFeedback({
            text:
              result.failed.length > 0
                ? `Sent ${result.sent.length} reminder PDF(s); ${result.failed.length} failed.`
                : `Sent ${result.sent.length} reminder PDF(s) via Gmail.`,
          });
        },
      });
    });
  };

  const handleQuickCollectionTask = (inv: Invoice) => {
    void runWithWorkspaceToken((token) => {
      const title = `Collect ${inv.invoiceNumber} from ${inv.customerName}`;
      const notes = `Amount due: ${formatBDT(due(inv))}${
        inv.customerPhone ? ` · Phone: ${inv.customerPhone}` : ''
      }`;
      setConfirmRequest({
        title: t.wsConfirmCreateTaskTitle,
        description: t.wsConfirmCreateTaskDesc,
        items: [title, notes],
        confirmLabel: t.wsAddTask,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          await createTask(token, { title, notes }, selectedTaskListId);
          setTasks(await listTasks(token, selectedTaskListId));
          setFeedback({
            text: `Added collection task for ${inv.invoiceNumber}.`,
          });
        },
      });
    });
  };

  // --- Calendar Handlers ---
  const handleScheduleCalendarEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventSummary.trim()) {
      setError('Enter an event title.');
      return;
    }
    void runWithWorkspaceToken((token) => {
      setConfirmRequest({
        title: t.wsConfirmCreateEventTitle,
        description: t.wsConfirmCreateEventDesc,
        items: [
          `Title: ${eventSummary.trim()}`,
          `When: ${eventDate}${eventTime ? ` at ${eventTime}` : ' (All day)'}`,
          ...(eventNotes.trim() ? [`Notes: ${eventNotes.trim()}`] : []),
        ],
        confirmLabel: t.wsCreateEvent,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          const created = await createCalendarEvent(token, {
            summary: eventSummary.trim(),
            description: eventNotes.trim(),
            dateStr: eventDate,
            timeStr: eventTime,
          });
          setEventSummary('');
          setEventNotes('');
          setCalendarEvents(await listUpcomingCalendarEvents(token));
          setFeedback({
            text: `Scheduled "${created.summary}" on Google Calendar.`,
            linkUrl: created.htmlLink,
            linkLabel: 'Open in Calendar',
          });
        },
      });
    });
  };

  const handleDeleteCalendarEvent = (ev: WorkspaceCalendarEvent) => {
    void runWithWorkspaceToken((token) => {
      setConfirmRequest({
        title: t.wsConfirmDeleteEventTitle,
        description: t.wsConfirmDeleteEventDesc,
        items: [`Event: ${ev.summary}`],
        confirmLabel: t.delete,
        cancelLabel: t.cancel,
        destructive: true,
        onConfirm: async () => {
          await deleteCalendarEvent(token, ev.id);
          setCalendarEvents(await listUpcomingCalendarEvents(token));
          setFeedback({ text: `Deleted calendar event "${ev.summary}".` });
        },
      });
    });
  };

  // --- Tasks Handlers ---
  const handleChangeTaskList = async (nextListId: string) => {
    setSelectedTaskListId(nextListId);
    if (!accessToken) return;
    try {
      setTasks(await listTasks(accessToken, nextListId));
    } catch (err) {
      handleWorkspaceError(err, 'Failed to load task list.');
    }
  };

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    void runWithWorkspaceToken((token) => {
      setConfirmRequest({
        title: t.wsConfirmCreateTaskTitle,
        description: t.wsConfirmCreateTaskDesc,
        items: [
          `Task: ${newTaskTitle.trim()}`,
          ...(newTaskDue ? [`Due: ${newTaskDue}`] : []),
        ],
        confirmLabel: t.wsAddTask,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          const created = await createTask(
            token,
            {
              title: newTaskTitle.trim(),
              notes: newTaskNotes.trim(),
              dueDateStr: newTaskDue || undefined,
            },
            selectedTaskListId
          );
          setNewTaskTitle('');
          setNewTaskDue('');
          setNewTaskNotes('');
          setTasks(await listTasks(token, selectedTaskListId));
          setFeedback({ text: `Added Google Task "${created.title}".` });
        },
      });
    });
  };

  const handleQuickAddRestockTask = (item: InventoryItem) => {
    void runWithWorkspaceToken((token) => {
      const title = `Restock ${item.name} (${item.sku})`;
      const notes = `Current qty: ${item.quantity} | Alert threshold: ${item.lowStockThreshold}`;
      setConfirmRequest({
        title: t.wsConfirmCreateTaskTitle,
        description: t.wsConfirmCreateTaskDesc,
        items: [title, notes],
        confirmLabel: t.wsAddTask,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          await createTask(token, { title, notes }, selectedTaskListId);
          setTasks(await listTasks(token, selectedTaskListId));
          setFeedback({ text: `Created restock task for ${item.sku}.` });
        },
      });
    });
  };

  const handleToggleTask = (task: WorkspaceTask) => {
    void runWithWorkspaceToken((token) => {
      const nextCompleted = task.status !== 'completed';
      setConfirmRequest({
        title: nextCompleted
          ? t.wsConfirmCompleteTaskTitle
          : t.wsConfirmReopenTaskTitle,
        description: `Update status for "${task.title}" in Google Tasks?`,
        confirmLabel: t.confirm,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          await toggleTaskStatus(
            token,
            task.id,
            nextCompleted,
            selectedTaskListId
          );
          setTasks(await listTasks(token, selectedTaskListId));
        },
      });
    });
  };

  const handleDeleteTask = (task: WorkspaceTask) => {
    void runWithWorkspaceToken((token) => {
      setConfirmRequest({
        title: t.wsConfirmDeleteTaskTitle,
        description: t.wsConfirmDeleteTaskDesc,
        items: [task.title],
        confirmLabel: t.delete,
        cancelLabel: t.cancel,
        destructive: true,
        onConfirm: async () => {
          await deleteTask(token, task.id, selectedTaskListId);
          setTasks(await listTasks(token, selectedTaskListId));
          setFeedback({ text: `Deleted task "${task.title}".` });
        },
      });
    });
  };

  const unpaidInvoices = invoices.filter((i) => !i.paid);
  const lowStockItems = items.filter(
    (it) => it.quantity <= it.lowStockThreshold
  );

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
            <p className="text-[11px] text-slate-500">
              {t.wsScopesConfiguredLabel}:{' '}
              {WORKSPACE_SCOPE_CATALOG.map((s) => s.product).join(' · ')}
            </p>
          </div>

          <div className="flex items-center gap-3">
            {accessToken ? (
              <button
                type="button"
                onClick={() =>
                  void loadTabWorkspaceData(accessToken, activeTab, {
                    force: true,
                  })
                }
                disabled={loadingWorkspaceData}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  size={14}
                  className={loadingWorkspaceData ? 'animate-spin' : ''}
                />
                {t.wsRefreshData}
              </button>
            ) : (
              <GoogleSignInButton
                label={connecting ? t.authSigningIn : t.wsConnectButton}
                disabled={connecting}
                onClick={handleConnectWorkspace}
              />
            )}
          </div>
        </div>
      </section>

      {!accessToken && (
        <div className="p-3.5 bg-slate-50 border border-slate-200 text-slate-700 text-xs rounded-lg flex flex-wrap items-center justify-between gap-3">
          <span>{t.wsConnectPrompt}</span>
          <GoogleSignInButton
            label={connecting ? t.authSigningIn : t.wsConnectButton}
            disabled={connecting}
            onClick={handleConnectWorkspace}
          />
        </div>
      )}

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

      {/* Workspace Ecosystem Segmented Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
        {(
          [
            { id: 'sheetsDrive', label: t.wsTabSheetsDrive },
            { id: 'docs', label: t.wsTabDocs },
            { id: 'comms', label: t.wsTabComms },
          ] as { id: WorkspaceTab; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {true && (
        <>
          {/* TAB 1: SHEETS & DRIVE */}
          {activeTab === 'sheetsDrive' && (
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

                <form
                  onSubmit={handleLinkExistingSheet}
                  className="flex flex-wrap items-end gap-2 pt-2 border-t border-slate-100"
                >
                  <div className="flex-1 min-w-[200px]">
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      {t.wsLinkExistingSheet}
                    </label>
                    <input
                      type="text"
                      value={sheetIdInput}
                      onChange={(e) => setSheetIdInput(e.target.value)}
                      placeholder="Paste Spreadsheet ID"
                      className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono focus:outline-none ${theme.ringFocus}`}
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
                  >
                    <Link2 size={13} /> {t.wsLinkSheetBtn}
                  </button>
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
          )}

          {/* TAB 2: DOCS & REPORTS */}
          {activeTab === 'docs' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
                  <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
                    <FileText size={18} />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      {t.wsDocsReportTitle}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {t.wsDocsReportDesc}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-4">
                  <div>
                    <span className="text-slate-500 block">
                      {t.totalRevenue}
                    </span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5 block">
                      {formatBDT(summary.totalRevenue)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">
                      {t.unpaidDues}
                    </span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums mt-0.5 block">
                      {formatBDT(summary.unpaidAmount)} ({summary.unpaidCount})
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleGenerateBusinessReportDoc}
                  className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
                >
                  <FileText size={14} /> {t.wsGenerateReportDoc}
                </button>
              </section>

              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
                  <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
                    <FileText size={18} />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      {t.wsDocsInvoiceTitle}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {t.wsDocsInvoiceDesc}
                    </p>
                  </div>
                </div>

                {invoices.length === 0 ? (
                  <p className="text-xs text-slate-500">{t.noInvoices}</p>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1.5">
                        {t.invoiceNo}
                      </label>
                      <select
                        value={selectedDocInvoiceId}
                        onChange={(e) =>
                          setSelectedDocInvoiceId(e.target.value)
                        }
                        className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                      >
                        {invoices.map((inv) => (
                          <option key={inv.id} value={inv.id}>
                            {inv.invoiceNumber} — {inv.customerName} (
                            {formatBDT(inv.total)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={handleGenerateInvoiceDoc}
                      className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
                    >
                      <Plus size={14} /> {t.wsCreateInvoiceDoc}
                    </button>
                  </div>
                )}

                {recentDocs.length > 0 && (
                  <div className="pt-4 border-t border-slate-100 space-y-2">
                    <h4 className="text-xs font-semibold text-slate-700">
                      Created Documents
                    </h4>
                    {recentDocs.map((d) => (
                      <div
                        key={d.documentId}
                        className="flex items-center justify-between gap-2 text-xs py-1.5"
                      >
                        <span className="text-slate-800 truncate">
                          {d.title}
                        </span>
                        <a
                          href={d.documentUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-slate-900 underline shrink-0"
                        >
                          Open <ExternalLink size={12} />
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 3: GMAIL, CALENDAR & TASKS */}
          {activeTab === 'comms' && (
            <div className="space-y-6">
              {unpaidQueue.length > 0 && (
                <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                    <div className="flex items-start gap-3">
                      <div className="p-2 bg-amber-50 text-amber-700 rounded-lg shrink-0">
                        <AlertTriangle size={18} />
                      </div>
                      <div>
                        <h3 className="text-base font-semibold text-slate-900">
                          {t.wsOverdueQueueTitle} ({unpaidQueue.length})
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {t.wsOverdueQueueDesc}
                        </p>
                      </div>
                    </div>

                    {selectedReminderIds.length > 0 && (
                      <button
                        type="button"
                        onClick={handleSendBulkReminders}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
                      >
                        <Mail size={13} /> {t.wsSendSelectedReminders} (
                        {selectedReminderIds.length})
                      </button>
                    )}
                  </div>

                  <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
                    {unpaidQueue.map(({ invoice: inv, email, ageDays }) => {
                      const checked = selectedReminderIds.includes(inv.id);
                      return (
                        <div
                          key={inv.id}
                          className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                        >
                          <label className="flex items-center gap-2.5 min-w-0 cursor-pointer">
                            <input
                              type="checkbox"
                              disabled={!email}
                              checked={checked}
                              onChange={() =>
                                handleToggleReminderSelect(inv.id)
                              }
                              className="rounded border-slate-300 disabled:opacity-40"
                            />
                            <div className="min-w-0">
                              <p className="font-medium text-slate-900 truncate">
                                <span className="font-mono">
                                  {inv.invoiceNumber}
                                </span>{' '}
                                — {inv.customerName}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {email ? email : 'No customer email on file'} ·{' '}
                                {ageDays === 0 ? 'Today' : `${ageDays}d old`}
                              </p>
                            </div>
                          </label>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <span className="font-mono font-semibold text-slate-900 tabular-nums mr-1">
                              {formatBDT(due(inv))}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                handlePopulateEmailFromInvoice(inv.id)
                              }
                              className="px-2.5 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                            >
                              Gmail
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEventSummary(
                                  `Follow up: ${inv.invoiceNumber} (${inv.customerName})`
                                );
                                setEventNotes(
                                  `Unpaid balance: ${formatBDT(due(inv))}`
                                );
                              }}
                              className="px-2.5 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                            >
                              Calendar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickCollectionTask(inv)}
                              className="px-2.5 py-1 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md hover:bg-amber-100"
                            >
                              {t.addRestockTask}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
              {/* Gmail Composer */}
              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex items-start justify-between gap-2 pb-4 border-b border-slate-100">
                  <div className="flex items-start gap-3">
                    <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
                      <Mail size={18} />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        {t.wsGmailTitle}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {t.wsGmailDesc}
                      </p>
                    </div>
                  </div>
                  <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg text-[11px] shrink-0">
                    <button
                      type="button"
                      onClick={() => handleChangeEmailLocale('en')}
                      className={`px-2 py-1 rounded ${
                        emailLocale === 'en'
                          ? 'bg-white text-slate-900 shadow-sm font-medium'
                          : 'text-slate-600'
                      }`}
                    >
                      EN
                    </button>
                    <button
                      type="button"
                      onClick={() => handleChangeEmailLocale('bn')}
                      className={`px-2 py-1 rounded ${
                        emailLocale === 'bn'
                          ? 'bg-white text-slate-900 shadow-sm font-medium'
                          : 'text-slate-600'
                      }`}
                    >
                      বাংলা
                    </button>
                  </div>
                </div>

                <form onSubmit={handleSendEmail} className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Pre-fill from Invoice
                    </label>
                    <select
                      value={emailInvoiceId}
                      onChange={(e) =>
                        handlePopulateEmailFromInvoice(e.target.value)
                      }
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="">Select invoice (optional)</option>
                      {invoices.map((inv) => (
                        <option key={inv.id} value={inv.id}>
                          {inv.invoiceNumber} — {inv.customerName} (
                          {inv.paid ? t.paid : t.unpaid})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Recipient Email *
                    </label>
                    <input
                      type="email"
                      required
                      value={emailTo}
                      onChange={(e) => setEmailTo(e.target.value)}
                      placeholder="customer@example.com"
                      className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none ${theme.ringFocus}`}
                    />
                    {profile?.businessEmail?.trim() && (
                      <p className="text-[11px] text-slate-500 mt-1">
                        Reply-To: {profile.businessEmail.trim()}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Subject *
                    </label>
                    <input
                      type="text"
                      required
                      value={emailSubject}
                      onChange={(e) => setEmailSubject(e.target.value)}
                      placeholder="Invoice summary or payment reminder"
                      className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none ${theme.ringFocus}`}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Message *
                    </label>
                    <textarea
                      rows={5}
                      required
                      value={emailBody}
                      onChange={(e) => setEmailBody(e.target.value)}
                      placeholder="Write your message..."
                      className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none ${theme.ringFocus} resize-y`}
                    />
                  </div>

                  {emailInvoiceId && (
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={attachInvoicePdf}
                        onChange={(e) => setAttachInvoicePdf(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      <span>
                        {t.wsAttachInvoicePdf} (
                        {sanitizePdfFilename(
                          invoices.find((i) => i.id === emailInvoiceId)
                            ?.invoiceNumber || 'invoice'
                        )}
                        )
                      </span>
                    </label>
                  )}

                  <button
                    type="submit"
                    className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
                  >
                    <Mail size={14} /> {t.wsSendEmail}
                  </button>
                </form>
              </section>

              {/* Google Calendar Reminders */}
              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
                  <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
                    <Calendar size={18} />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      {t.wsCalendarTitle}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {t.wsCalendarDesc}
                    </p>
                  </div>
                </div>

                {unpaidInvoices.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {unpaidInvoices.slice(0, 2).map((inv) => (
                      <button
                        key={inv.id}
                        type="button"
                        onClick={() => {
                          setEventSummary(
                            `Follow up: ${inv.invoiceNumber} (${inv.customerName})`
                          );
                          setEventNotes(
                            `Unpaid balance: ${formatBDT(due(inv))}`
                          );
                        }}
                        className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200"
                      >
                        + {inv.invoiceNumber}
                      </button>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={handleScheduleCalendarEvent}
                  className="space-y-3"
                >
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Reminder Title *
                    </label>
                    <input
                      type="text"
                      required
                      value={eventSummary}
                      onChange={(e) => setEventSummary(e.target.value)}
                      placeholder="e.g. Collect payment / Restock oil"
                      className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none ${theme.ringFocus}`}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Date *
                      </label>
                      <input
                        type="date"
                        required
                        value={eventDate}
                        onChange={(e) => setEventDate(e.target.value)}
                        className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Time
                      </label>
                      <input
                        type="time"
                        value={eventTime}
                        onChange={(e) => setEventTime(e.target.value)}
                        className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <input
                      type="text"
                      value={eventNotes}
                      onChange={(e) => setEventNotes(e.target.value)}
                      placeholder="Optional description"
                      className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
                  >
                    <Calendar size={14} /> {t.wsCreateEvent}
                  </button>
                </form>

                <div className="pt-3 border-t border-slate-100 space-y-2 max-h-56 overflow-y-auto">
                  {calendarEvents.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No upcoming calendar events found.
                    </p>
                  ) : (
                    calendarEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="py-2 flex items-start justify-between gap-2 border-b border-slate-100 last:border-b-0"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-900 truncate">
                            {ev.summary}
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                            {(ev.start.dateTime || ev.start.date || '').slice(
                              0,
                              16
                            ).replace('T', ' ')}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteCalendarEvent(ev)}
                          aria-label={`${t.delete} ${ev.summary}`}
                          className="p-1 text-slate-400 hover:text-red-600 rounded"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </section>

              {/* Google Tasks Store Checklist */}
              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
                  <div className="flex items-start gap-3">
                    <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
                      <CheckSquare size={18} />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        {t.wsTasksTitle}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {t.wsTasksDesc}
                      </p>
                    </div>
                  </div>
                </div>

                {taskLists.length > 0 && (
                  <select
                    value={selectedTaskListId}
                    onChange={(e) => void handleChangeTaskList(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                  >
                    {taskLists.map((list) => (
                      <option key={list.id} value={list.id}>
                        {list.title}
                      </option>
                    ))}
                  </select>
                )}

                {lowStockItems.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {lowStockItems.slice(0, 2).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleQuickAddRestockTask(item)}
                        className="px-2.5 py-1 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md hover:bg-amber-100"
                      >
                        + Restock {item.sku}
                      </button>
                    ))}
                  </div>
                )}

                <form onSubmit={handleCreateTask} className="space-y-2.5">
                  <input
                    type="text"
                    required
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder="New store task..."
                    className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none ${theme.ringFocus}`}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      value={newTaskDue}
                      onChange={(e) => setNewTaskDue(e.target.value)}
                      className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg font-mono"
                    />
                    <input
                      type="text"
                      value={newTaskNotes}
                      onChange={(e) => setNewTaskNotes(e.target.value)}
                      placeholder="Notes"
                      className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
                  >
                    <Plus size={14} /> {t.wsAddTask}
                  </button>
                </form>

                <div className="pt-3 border-t border-slate-100 space-y-2 max-h-56 overflow-y-auto">
                  {tasks.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No tasks in this list yet.
                    </p>
                  ) : (
                    tasks.map((task) => {
                      const done = task.status === 'completed';
                      return (
                        <div
                          key={task.id}
                          className="py-2 flex items-start justify-between gap-2 border-b border-slate-100 last:border-b-0"
                        >
                          <label className="flex items-start gap-2 cursor-pointer min-w-0">
                            <input
                              type="checkbox"
                              checked={done}
                              onChange={() => handleToggleTask(task)}
                              className="mt-0.5 rounded border-slate-300"
                            />
                            <div className="min-w-0">
                              <p
                                className={`text-xs font-medium truncate ${
                                  done
                                    ? 'line-through text-slate-400'
                                    : 'text-slate-900'
                                }`}
                              >
                                {task.title}
                              </p>
                              {task.due && (
                                <p className="text-[11px] text-slate-500 font-mono">
                                  Due {task.due.slice(0, 10)}
                                </p>
                              )}
                            </div>
                          </label>
                          <button
                            type="button"
                            onClick={() => handleDeleteTask(task)}
                            aria-label={`${t.delete} ${task.title}`}
                            className="p-1 text-slate-400 hover:text-red-600 rounded shrink-0"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
              </div>
            </div>
          )}
        </>
      )}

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
