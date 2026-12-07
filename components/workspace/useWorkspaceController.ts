import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  CreditNote,
  Customer,
  InventoryItem,
  Invoice,
  Locale,
  Payment,
  ShonchoySummary,
  UserBusinessProfile,
} from '../../types';
import { TRANSLATIONS } from '../../i18n';
import {
  connectWorkspaceSession,
  ensureWorkspaceSessionToken,
  subscribeWorkspaceToken,
} from '../../services/firebase';
import type { ImportResult } from '../../services/importSummary';
import { getAccentTheme } from '../../services/theme';
import type { ParsedDriveBackupSnapshot } from '../../services/workspaceInvoiceSync';
import {
  getSpreadsheetMetadata,
  listAppDriveFiles,
  listTaskLists,
  listTasks,
  listUpcomingCalendarEvents,
  WorkspaceApiError,
  type CreatedGoogleDoc,
  type DriveFileItem,
  type SpreadsheetMetadata,
  type WorkspaceCalendarEvent,
  type WorkspaceTask,
  type WorkspaceTaskList,
} from '../../services/workspaceApi';
import type { WorkspaceConfirmRequest } from '../WorkspaceConfirmModal';
import {
  type ParsedSheetCustomerRow,
  type ParsedSheetItemRow,
  type SheetImportTarget,
  type WorkspaceContextValue,
  type WorkspaceTab,
} from './WorkspaceContext';
import { createWorkspaceSheetsHandlers } from './workspaceSheetsHandlers';
import { createWorkspaceCommsHandlers } from './workspaceCommsHandlers';

export interface WorkspaceControllerProps {
  locale: Locale;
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
  ) => Promise<ImportResult>;
  onImportCustomerRows?: (
    rows: {
      name: string;
      phone?: string;
      email?: string;
      currentAddress?: string;
    }[]
  ) => Promise<{ createdCount: number; skippedCount: number }>;
}

export function useWorkspaceController({
  locale,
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
}: WorkspaceControllerProps) {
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

  const sheets = createWorkspaceSheetsHandlers({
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
  });

  const comms = createWorkspaceCommsHandlers({
    t,
    profile,
    summary,
    invoices,
    items,
    customers,
    payments,
    onUpdateProfile,
    accessToken,
    runWithWorkspaceToken,
    handleWorkspaceError,
    resolveCustomerEmailForInvoice,
    setConfirmRequest,
    setFeedback,
    setError,
    setDriveFiles,
    selectedDocInvoiceId,
    setRecentDocs,
    emailInvoiceId,
    setEmailInvoiceId,
    emailTo,
    setEmailTo,
    emailSubject,
    setEmailSubject,
    emailBody,
    setEmailBody,
    emailLocale,
    setEmailLocale,
    attachInvoicePdf,
    selectedReminderIds,
    setSelectedReminderIds,
    unpaidQueue,
    eventSummary,
    setEventSummary,
    eventDate,
    eventTime,
    eventNotes,
    setEventNotes,
    setCalendarEvents,
    selectedTaskListId,
    setSelectedTaskListId,
    setTasks,
    newTaskTitle,
    setNewTaskTitle,
    newTaskDue,
    setNewTaskDue,
    newTaskNotes,
    setNewTaskNotes,
  });

  const unpaidInvoices = invoices.filter((i) => !i.paid);
  const lowStockItems = items.filter(
    (it) => it.quantity <= it.lowStockThreshold
  );

  const workspaceValue: WorkspaceContextValue = {
    locale,
    t,
    theme,
    profile,
    summary,
    invoices,
    onImportCustomerRows,
    sheetMeta,
    sheetIdInput,
    setSheetIdInput,
    selectedImportTab,
    setSelectedImportTab,
    importTarget,
    setImportTarget,
    sheetPreviewRows,
    setSheetPreviewRows,
    sheetCustomerPreviewRows,
    setSheetCustomerPreviewRows,
    driveFiles,
    inspectingFileId,
    handleUnifiedInvoiceBackup: sheets.handleUnifiedInvoiceBackup,
    handleSyncToSheet: sheets.handleSyncToSheet,
    handleCreateMasterSheet: sheets.handleCreateMasterSheet,
    handleLinkExistingSheet: sheets.handleLinkExistingSheet,
    handlePreviewSheetImport: sheets.handlePreviewSheetImport,
    handleImportPreviewedItems: sheets.handleImportPreviewedItems,
    handleImportPreviewedCustomers: sheets.handleImportPreviewedCustomers,
    handleEnsureFolder: sheets.handleEnsureFolder,
    handleUploadDriveBackup: sheets.handleUploadDriveBackup,
    handleInspectDriveBackup: sheets.handleInspectDriveBackup,
    handleDeleteDriveFile: sheets.handleDeleteDriveFile,
    selectedDocInvoiceId,
    setSelectedDocInvoiceId,
    recentDocs,
    handleGenerateBusinessReportDoc: comms.handleGenerateBusinessReportDoc,
    handleGenerateInvoiceDoc: comms.handleGenerateInvoiceDoc,
    unpaidQueue,
    selectedReminderIds,
    handleSendBulkReminders: comms.handleSendBulkReminders,
    handleToggleReminderSelect: comms.handleToggleReminderSelect,
    handlePopulateEmailFromInvoice: comms.handlePopulateEmailFromInvoice,
    handleQuickCollectionTask: comms.handleQuickCollectionTask,
    emailLocale,
    handleChangeEmailLocale: comms.handleChangeEmailLocale,
    emailInvoiceId,
    emailTo,
    setEmailTo,
    emailSubject,
    setEmailSubject,
    emailBody,
    setEmailBody,
    attachInvoicePdf,
    setAttachInvoicePdf,
    handleSendEmail: comms.handleSendEmail,
    unpaidInvoices,
    eventSummary,
    setEventSummary,
    eventDate,
    setEventDate,
    eventTime,
    setEventTime,
    eventNotes,
    setEventNotes,
    handleScheduleCalendarEvent: comms.handleScheduleCalendarEvent,
    calendarEvents,
    handleDeleteCalendarEvent: comms.handleDeleteCalendarEvent,
    taskLists,
    selectedTaskListId,
    handleChangeTaskList: comms.handleChangeTaskList,
    lowStockItems,
    handleQuickAddRestockTask: comms.handleQuickAddRestockTask,
    newTaskTitle,
    setNewTaskTitle,
    newTaskDue,
    setNewTaskDue,
    newTaskNotes,
    setNewTaskNotes,
    handleCreateTask: comms.handleCreateTask,
    tasks,
    handleToggleTask: comms.handleToggleTask,
    handleDeleteTask: comms.handleDeleteTask,
  };

  return {
    workspaceValue,
    accessToken,
    connecting,
    activeTab,
    setActiveTab,
    feedback,
    error,
    setError,
    confirmRequest,
    confirmBusy,
    loadingWorkspaceData,
    loadTabWorkspaceData,
    handleConnectWorkspace,
    executeConfirmed,
    setConfirmRequest,
    inspectedBackup,
    setInspectedBackup,
    theme,
    t,
    locale,
    onImportCustomerRows,
    restoreFullLedger: sheets.restoreFullLedger,
    handleRestoreCustomersFromBackup: sheets.handleRestoreCustomersFromBackup,
    handleRestoreInventoryFromBackup: sheets.handleRestoreInventoryFromBackup,
  };
}
