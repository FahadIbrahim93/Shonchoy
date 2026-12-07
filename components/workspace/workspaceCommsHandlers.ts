import type React from 'react';
import { due } from '../../services/invoiceBalance';
import { formatBDT } from '../../i18n';
import {
  buildInvoiceEmailDraft,
  sendBulkInvoiceRemindersViaGmail,
  sendInvoicePdfViaGmail,
} from '../../services/gmailInvoiceService';
import {
  hasNonAsciiInvoiceText,
  sanitizePdfFilename,
} from '../../services/invoicePdf';
import {
  createBusinessReportDoc,
  createCalendarEvent,
  createInvoiceGoogleDoc,
  createTask,
  deleteCalendarEvent,
  deleteTask,
  ensureShonchoyDriveFolder,
  exportRichInvoicePdfViaDocs,
  listAppDriveFiles,
  listTasks,
  listUpcomingCalendarEvents,
  toggleTaskStatus,
  type CreatedGoogleDoc,
  type DriveFileItem,
  type WorkspaceCalendarEvent,
  type WorkspaceTask,
  type WorkspaceTaskList,
} from '../../services/workspaceApi';
import type {
  InventoryItem,
  Invoice,
  Locale,
  Payment,
  ShonchoySummary,
  UserBusinessProfile,
  Customer,
} from '../../types';
import type { WorkspaceConfirmRequest } from '../WorkspaceConfirmModal';

export interface WorkspaceCommsHandlerDeps {
  t: Record<string, string>;
  profile: UserBusinessProfile | null;
  summary: ShonchoySummary;
  invoices: Invoice[];
  items: InventoryItem[];
  customers: Customer[];
  payments: Payment[];
  onUpdateProfile: (
    updates: Partial<
      Omit<UserBusinessProfile, 'uid' | 'email' | 'role' | 'createdAt' | 'updatedAt'>
    >
  ) => Promise<void>;
  accessToken: string | null;
  runWithWorkspaceToken: (
    action: (token: string) => void | Promise<void>
  ) => Promise<void>;
  handleWorkspaceError: (err: unknown, fallback: string) => void;
  resolveCustomerEmailForInvoice: (inv: Invoice) => string;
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
  selectedDocInvoiceId: string;
  setRecentDocs: React.Dispatch<React.SetStateAction<CreatedGoogleDoc[]>>;
  emailInvoiceId: string;
  setEmailInvoiceId: React.Dispatch<React.SetStateAction<string>>;
  emailTo: string;
  setEmailTo: React.Dispatch<React.SetStateAction<string>>;
  emailSubject: string;
  setEmailSubject: React.Dispatch<React.SetStateAction<string>>;
  emailBody: string;
  setEmailBody: React.Dispatch<React.SetStateAction<string>>;
  emailLocale: Locale;
  setEmailLocale: React.Dispatch<React.SetStateAction<Locale>>;
  attachInvoicePdf: boolean;
  selectedReminderIds: string[];
  setSelectedReminderIds: React.Dispatch<React.SetStateAction<string[]>>;
  unpaidQueue: {
    invoice: Invoice;
    email: string;
    ageDays: number;
  }[];
  eventSummary: string;
  setEventSummary: React.Dispatch<React.SetStateAction<string>>;
  eventDate: string;
  eventTime: string;
  eventNotes: string;
  setEventNotes: React.Dispatch<React.SetStateAction<string>>;
  setCalendarEvents: React.Dispatch<React.SetStateAction<WorkspaceCalendarEvent[]>>;
  selectedTaskListId: string;
  setSelectedTaskListId: React.Dispatch<React.SetStateAction<string>>;
  setTasks: React.Dispatch<React.SetStateAction<WorkspaceTask[]>>;
  newTaskTitle: string;
  setNewTaskTitle: React.Dispatch<React.SetStateAction<string>>;
  newTaskDue: string;
  setNewTaskDue: React.Dispatch<React.SetStateAction<string>>;
  newTaskNotes: string;
  setNewTaskNotes: React.Dispatch<React.SetStateAction<string>>;
}

export function createWorkspaceCommsHandlers(deps: WorkspaceCommsHandlerDeps) {
  const {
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
  } = deps;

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


  return {
    handleGenerateBusinessReportDoc,
    handleGenerateInvoiceDoc,
    handlePopulateEmailFromInvoice,
    handleChangeEmailLocale,
    handleSendEmail,
    handleToggleReminderSelect,
    handleSendBulkReminders,
    handleQuickCollectionTask,
    handleScheduleCalendarEvent,
    handleDeleteCalendarEvent,
    handleChangeTaskList,
    handleCreateTask,
    handleQuickAddRestockTask,
    handleToggleTask,
    handleDeleteTask,
  };
}
