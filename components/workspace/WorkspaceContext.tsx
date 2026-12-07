import React, { createContext, useContext } from 'react';
import type {
  InventoryItem,
  Invoice,
  Locale,
  ShonchoySummary,
  UserBusinessProfile,
} from '../../types';
import type { AccentTheme } from '../../services/theme';
import type {
  CreatedGoogleDoc,
  DriveFileItem,
  SpreadsheetMetadata,
  WorkspaceCalendarEvent,
  WorkspaceTask,
  WorkspaceTaskList,
} from '../../services/workspaceApi';

export type WorkspaceTab = 'sheetsDrive' | 'docs' | 'comms';
export type SheetImportTarget = 'inventory' | 'customers';

export interface ParsedSheetItemRow {
  sku: string;
  name: string;
  category: string;
  quantity: number;
  price: number;
  lowStockThreshold: number;
}

export interface ParsedSheetCustomerRow {
  name: string;
  phone: string;
  email?: string;
  currentAddress: string;
}

export interface WorkspaceTranslations {
  [key: string]: string;
}

export interface WorkspaceContextValue {
  locale: Locale;
  t: WorkspaceTranslations;
  theme: AccentTheme;
  profile: UserBusinessProfile | null;
  summary: ShonchoySummary;
  invoices: Invoice[];
  onImportCustomerRows?: (
    rows: {
      name: string;
      phone?: string;
      email?: string;
      currentAddress?: string;
    }[]
  ) => Promise<{ createdCount: number; skippedCount: number }>;

  // Sheets & Drive
  sheetMeta: SpreadsheetMetadata | null;
  sheetIdInput: string;
  setSheetIdInput: React.Dispatch<React.SetStateAction<string>>;
  selectedImportTab: string;
  setSelectedImportTab: React.Dispatch<React.SetStateAction<string>>;
  importTarget: SheetImportTarget;
  setImportTarget: React.Dispatch<React.SetStateAction<SheetImportTarget>>;
  sheetPreviewRows: ParsedSheetItemRow[];
  setSheetPreviewRows: React.Dispatch<React.SetStateAction<ParsedSheetItemRow[]>>;
  sheetCustomerPreviewRows: ParsedSheetCustomerRow[];
  setSheetCustomerPreviewRows: React.Dispatch<
    React.SetStateAction<ParsedSheetCustomerRow[]>
  >;
  driveFiles: DriveFileItem[];
  inspectingFileId: string | null;
  handleUnifiedInvoiceBackup: () => void;
  handleSyncToSheet: () => void;
  handleCreateMasterSheet: () => void;
  handleLinkExistingSheet: (e: React.FormEvent) => void;
  handlePreviewSheetImport: () => void;
  handleImportPreviewedItems: () => Promise<void>;
  handleImportPreviewedCustomers: () => Promise<void>;
  handleEnsureFolder: () => void;
  handleUploadDriveBackup: () => void;
  handleInspectDriveBackup: (file: DriveFileItem) => void;
  handleDeleteDriveFile: (file: DriveFileItem) => void;

  // Docs
  selectedDocInvoiceId: string;
  setSelectedDocInvoiceId: React.Dispatch<React.SetStateAction<string>>;
  recentDocs: CreatedGoogleDoc[];
  handleGenerateBusinessReportDoc: () => void;
  handleGenerateInvoiceDoc: () => void;

  // Comms
  unpaidQueue: {
    invoice: Invoice;
    email: string;
    ageDays: number;
  }[];
  selectedReminderIds: string[];
  handleSendBulkReminders: () => void;
  handleToggleReminderSelect: (invoiceId: string) => void;
  handlePopulateEmailFromInvoice: (
    invoiceId: string,
    overrideLocale?: Locale
  ) => void;
  handleQuickCollectionTask: (inv: Invoice) => void;
  emailLocale: Locale;
  handleChangeEmailLocale: (nextLocale: Locale) => void;
  emailInvoiceId: string;
  emailTo: string;
  setEmailTo: React.Dispatch<React.SetStateAction<string>>;
  emailSubject: string;
  setEmailSubject: React.Dispatch<React.SetStateAction<string>>;
  emailBody: string;
  setEmailBody: React.Dispatch<React.SetStateAction<string>>;
  attachInvoicePdf: boolean;
  setAttachInvoicePdf: React.Dispatch<React.SetStateAction<boolean>>;
  handleSendEmail: (e: React.FormEvent) => void;
  unpaidInvoices: Invoice[];
  eventSummary: string;
  setEventSummary: React.Dispatch<React.SetStateAction<string>>;
  eventDate: string;
  setEventDate: React.Dispatch<React.SetStateAction<string>>;
  eventTime: string;
  setEventTime: React.Dispatch<React.SetStateAction<string>>;
  eventNotes: string;
  setEventNotes: React.Dispatch<React.SetStateAction<string>>;
  handleScheduleCalendarEvent: (e: React.FormEvent) => void;
  calendarEvents: WorkspaceCalendarEvent[];
  handleDeleteCalendarEvent: (ev: WorkspaceCalendarEvent) => void;
  taskLists: WorkspaceTaskList[];
  selectedTaskListId: string;
  handleChangeTaskList: (nextListId: string) => Promise<void>;
  lowStockItems: InventoryItem[];
  handleQuickAddRestockTask: (item: InventoryItem) => void;
  newTaskTitle: string;
  setNewTaskTitle: React.Dispatch<React.SetStateAction<string>>;
  newTaskDue: string;
  setNewTaskDue: React.Dispatch<React.SetStateAction<string>>;
  newTaskNotes: string;
  setNewTaskNotes: React.Dispatch<React.SetStateAction<string>>;
  handleCreateTask: (e: React.FormEvent) => void;
  tasks: WorkspaceTask[];
  handleToggleTask: (task: WorkspaceTask) => void;
  handleDeleteTask: (task: WorkspaceTask) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export const WorkspaceProvider: React.FC<{
  value: WorkspaceContextValue;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
);

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within WorkspaceProvider');
  }
  return ctx;
}
