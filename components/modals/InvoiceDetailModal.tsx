import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Download,
  ExternalLink,
  FileText,
  HardDriveUpload,
  Mail,
  Printer,
  X,
} from 'lucide-react';
import type {
  Invoice,
  Locale,
  UserBusinessProfile,
} from '../../types';
import { formatBDT, TRANSLATIONS } from '../../i18n';
import {
  connectWorkspaceSession,
  ensureWorkspaceSessionToken,
  subscribeWorkspaceToken,
} from '../../services/firebase';
import {
  buildInvoiceEmailDraft,
  sendInvoicePdfViaGmail,
} from '../../services/gmailInvoiceService';
import {
  createInvoicePdfAttachment,
  downloadInvoicePdf,
  hasNonAsciiInvoiceText,
  sanitizePdfFilename,
  triggerPdfBytesDownload,
} from '../../services/invoicePdf';
import { getAccentTheme } from '../../services/theme';
import {
  createCalendarEvent,
  createInvoiceGoogleDoc,
  ensureShonchoyDriveFolder,
  exportRichInvoicePdfViaDocs,
  uploadBinaryFileToDrive,
  WorkspaceApiError,
} from '../../services/workspaceApi';
import { isWorkspaceScreensEnabled } from '../../services/workspaceLaunch';
import { GoogleSignInButton } from '../GoogleSignInButton';
import { InvoiceSheet } from '../invoices/InvoiceSheet';
import {
  WorkspaceConfirmModal,
  type WorkspaceConfirmRequest,
} from '../WorkspaceConfirmModal';


interface InvoiceDetailModalProps {
  locale: Locale;
  invoice: Invoice;
  customerEmail?: string;
  businessProfile?: UserBusinessProfile | null;
  onUpdateProfile?: (
    updates: Partial<
      Omit<UserBusinessProfile, 'uid' | 'email' | 'role' | 'createdAt' | 'updatedAt'>
    >
  ) => Promise<void>;
  onClose: () => void;
  onRecordPayment: (invoice: Invoice) => void;
}

export const InvoiceDetailModal: React.FC<InvoiceDetailModalProps> = ({
  locale,
  invoice,
  customerEmail,
  businessProfile,
  onUpdateProfile,
  onClose,
  onRecordPayment,
}) => {
  const t = TRANSLATIONS[locale];
  const theme = getAccentTheme(businessProfile?.brandAccent);
  const workspaceEnabled = isWorkspaceScreensEnabled(businessProfile);
  const resolvedCustomerEmail = (invoice.customerEmail || customerEmail || '').trim();
  const isUnicodeInvoice = hasNonAsciiInvoiceText(invoice, businessProfile || null);
  const termsDays = businessProfile?.paymentTermsDays ?? 7;

  const issueDate = new Date(invoice.createdAt);
  const dueDate = new Date(issueDate.getTime() + termsDays * 86_400_000);

  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [showEmailDrawer, setShowEmailDrawer] = useState(false);
  const [recipientEmail, setRecipientEmail] = useState(resolvedCustomerEmail);
  const [emailLocale, setEmailLocale] = useState<Locale>(locale);
  const [attachPdf, setAttachPdf] = useState(true);
  const [useRichPdf, setUseRichPdf] = useState<boolean>(isUnicodeInvoice);
  const [wsMessage, setWsMessage] = useState<{
    text: string;
    url?: string;
    urlLabel?: string;
  } | null>(null);
  const [wsError, setWsError] = useState('');
  const [confirmRequest, setConfirmRequest] =
    useState<WorkspaceConfirmRequest | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  useEffect(() => {
    return subscribeWorkspaceToken(setAccessToken);
  }, []);

  useEffect(() => {
    setRecipientEmail(resolvedCustomerEmail);
  }, [invoice.id, resolvedCustomerEmail]);

  useEffect(() => {
    setUseRichPdf(isUnicodeInvoice);
  }, [invoice.id, isUnicodeInvoice]);

  const handleConnect = async () => {
    setWsError('');
    setConnecting(true);
    try {
      await connectWorkspaceSession();
    } catch (err) {
      setWsError(
        err instanceof Error
          ? err.message
          : t.wsConnectFailed
      );
    } finally {
      setConnecting(false);
    }
  };

  const runWithToken = async (action: (token: string) => void | Promise<void>) => {
    setWsError('');
    setConnecting(true);
    try {
      const token = accessToken || (await ensureWorkspaceSessionToken());
      await action(token);
    } catch (err) {
      setWsError(
        err instanceof Error
          ? err.message
          : t.wsConnectFailed
      );
    } finally {
      setConnecting(false);
    }
  };

  const executeConfirm = async () => {
    if (!confirmRequest) return;
    setConfirmBusy(true);
    setWsError('');
    try {
      await confirmRequest.onConfirm();
      setConfirmRequest(null);
    } catch (err) {
      setConfirmRequest(null);
      if (err instanceof WorkspaceApiError) {
        setWsError(err.message);
      } else {
        setWsError(
          err instanceof Error ? err.message : t.wsRequestFailed
        );
      }
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleExportToDoc = () => {
    void runWithToken((token) => {
      setConfirmRequest({
        title: t.wsConfirmCreateInvoiceDocTitle,
        description: t.wsConfirmCreateInvoiceDocDesc,
        items: [
          `Invoice: ${invoice.invoiceNumber}`,
          `Customer: ${invoice.customerName}`,
          `Total: ${formatBDT(invoice.total)}`,
        ],
        confirmLabel: t.wsCreateInvoiceDoc,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          const folder = await ensureShonchoyDriveFolder(
            token,
            businessProfile?.driveFolderId
          );
          if (
            onUpdateProfile &&
            folder.id !== businessProfile?.driveFolderId
          ) {
            await onUpdateProfile({ driveFolderId: folder.id });
          }
          const docRes = await createInvoiceGoogleDoc(
            token,
            invoice,
            businessProfile || null,
            folder.id
          );
          setWsMessage({
            text: `Saved "${docRes.title}" to Google Docs.`,
            url: docRes.documentUrl,
            urlLabel: 'Open Google Doc',
          });
        },
      });
    });
  };

  const handleDownloadRichPdf = () => {
    void runWithToken((token) => {
      setConfirmRequest({
        title: t.wsConfirmRichPdfTitle,
        description: t.wsConfirmRichPdfDesc,
        items: [
          `Invoice: ${invoice.invoiceNumber}`,
          `Filename: ${sanitizePdfFilename(invoice.invoiceNumber)}`,
        ],
        confirmLabel: t.richPdfUnicode,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          const folder = await ensureShonchoyDriveFolder(
            token,
            businessProfile?.driveFolderId
          );
          const rich = await exportRichInvoicePdfViaDocs(
            token,
            invoice,
            businessProfile || null,
            folder.id,
            { keepDoc: false, savePdfToDrive: false }
          );
          triggerPdfBytesDownload(rich.bytes, rich.filename);
          setWsMessage({
            text: `Downloaded Unicode-safe PDF (${rich.filename}).`,
          });
        },
      });
    });
  };

  const handleArchivePdfToDrive = () => {
    void runWithToken((token) => {
      const pdfFilename = sanitizePdfFilename(invoice.invoiceNumber);
      setConfirmRequest({
        title: t.wsConfirmArchivePdfTitle,
        description: t.wsConfirmArchivePdfDesc,
        items: [
          `File: ${pdfFilename}`,
          'Folder: Shonchoy Business Records',
          isUnicodeInvoice
            ? 'Renderer: Google Docs Unicode PDF'
            : 'Renderer: Direct PDF Engine',
        ],
        confirmLabel: t.archivePdfToDrive,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          const folder = await ensureShonchoyDriveFolder(
            token,
            businessProfile?.driveFolderId
          );
          if (
            onUpdateProfile &&
            folder.id !== businessProfile?.driveFolderId
          ) {
            await onUpdateProfile({ driveFolderId: folder.id });
          }
          let uploaded;
          if (isUnicodeInvoice) {
            const rich = await exportRichInvoicePdfViaDocs(
              token,
              invoice,
              businessProfile || null,
              folder.id,
              { keepDoc: false, savePdfToDrive: true }
            );
            uploaded = rich.pdfDriveFile;
          } else {
            const generated = createInvoicePdfAttachment(
              invoice,
              businessProfile || null
            );
            uploaded = await uploadBinaryFileToDrive(token, {
              folderId: folder.id,
              fileName: generated.filename,
              mimeType: 'application/pdf',
              bytes: generated.bytes,
              upsert: true,
            });
          }
          setWsMessage({
            text: `Archived "${uploaded?.name || pdfFilename}" to Google Drive.`,
            url: uploaded?.webViewLink,
            urlLabel: 'Open in Google Drive',
          });
        },
      });
    });
  };

  const handleScheduleDueReminder = () => {
    void runWithToken((token) => {
      const dueStr = dueDate.toISOString().slice(0, 10);
      setConfirmRequest({
        title: t.wsConfirmCreateEventTitle,
        description: t.wsConfirmCreateEventDesc,
        items: [
          `Event: Invoice Follow-up · ${invoice.invoiceNumber}`,
          `Customer: ${invoice.customerName} (${formatBDT(invoice.total)})`,
          `Date: ${dueStr}`,
        ],
        confirmLabel: t.wsCreateEvent,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          const created = await createCalendarEvent(token, {
            summary: `Invoice Follow-up: ${invoice.invoiceNumber} (${invoice.customerName})`,
            description: `Amount: ${formatBDT(invoice.total)} · Status: ${
              invoice.paid ? 'Paid' : 'Unpaid'
            }`,
            dateStr: dueStr,
            timeStr: '10:00',
          });
          setWsMessage({
            text: `Calendar reminder added for ${dueStr}.`,
            url: created.htmlLink,
            urlLabel: 'Open in Calendar',
          });
        },
      });
    });
  };

  const handleOpenGmailDrawer = () => {
    if (!accessToken) {
      void runWithToken(() => {
        setShowEmailDrawer(true);
      });
      return;
    }
    setShowEmailDrawer((v) => !v);
  };

  const handleSendInvoiceEmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipientEmail.trim()) return;
    void runWithToken((token) => {
      const draft = buildInvoiceEmailDraft(
        invoice,
        businessProfile || null,
        emailLocale
      );
      const pdfFilename = sanitizePdfFilename(invoice.invoiceNumber);

      setConfirmRequest({
        title: t.wsConfirmSendEmailTitle,
        description: t.wsConfirmSendEmailDesc,
        items: [
          `To: ${recipientEmail.trim()}`,
          ...(businessProfile?.businessEmail?.trim()
            ? [`Reply-To: ${businessProfile.businessEmail.trim()}`]
            : []),
          `Subject: ${draft.subject}`,
          `Language: ${emailLocale === 'bn' ? 'বাংলা' : 'English'}`,
          attachPdf
            ? `Attachment: ${pdfFilename} (${
                useRichPdf ? 'Rich Unicode PDF' : 'Standard PDF'
              })`
            : 'Attachment: None (text summary only)',
        ],
        confirmLabel: t.wsSendEmail,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          let pdfBytesOverride: Uint8Array | undefined;
          let pdfFilenameOverride: string | undefined;
          if (attachPdf && useRichPdf) {
            const folder = await ensureShonchoyDriveFolder(
              token,
              businessProfile?.driveFolderId
            );
            const rich = await exportRichInvoicePdfViaDocs(
              token,
              invoice,
              businessProfile || null,
              folder.id,
              { keepDoc: false, savePdfToDrive: false }
            );
            pdfBytesOverride = rich.bytes;
            pdfFilenameOverride = rich.filename;
          }
          const res = await sendInvoicePdfViaGmail(token, {
            to: recipientEmail.trim(),
            subject: draft.subject,
            body: draft.body,
            invoice,
            profile: businessProfile || null,
            attachPdf,
            pdfBytesOverride,
            pdfFilenameOverride,
          });
          setShowEmailDrawer(false);
          setWsMessage({
            text: res.attachmentFilename
              ? `Invoice sent with PDF (${res.attachmentFilename}) via Gmail to ${recipientEmail.trim()}.`
              : `Invoice email sent via Gmail to ${recipientEmail.trim()}.`,
          });
        },
      });
    });
  };

  const currentEmailDraft = buildInvoiceEmailDraft(
    invoice,
    businessProfile || null,
    emailLocale
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
      <div className="print-only-sheet bg-white border border-slate-200 rounded-xl w-full max-w-2xl shadow-xl overflow-hidden my-auto">
        <div className="no-print flex flex-wrap items-center justify-between gap-2 px-6 py-4 border-b border-slate-200">
          <h2 className="text-lg font-semibold text-slate-900">
            {invoice.invoiceNumber}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadInvoicePdf(invoice, businessProfile || null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <Download size={14} /> {t.downloadPdf}
            </button>
            {isUnicodeInvoice && (
              <button
                type="button"
                onClick={handleDownloadRichPdf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-700 border border-emerald-200 bg-emerald-50 rounded-lg hover:bg-emerald-100 whitespace-nowrap"
              >
                <Download size={14} /> {t.richPdfUnicode}
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              <Printer size={14} /> {t.print}
            </button>
            {workspaceEnabled && (
              <>
                <button
                  type="button"
                  onClick={handleExportToDoc}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  <FileText size={14} /> Google Doc
                </button>
                <button
                  type="button"
                  onClick={handleArchivePdfToDrive}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  <HardDriveUpload size={14} /> {t.archivePdfToDrive}
                </button>
                <button
                  type="button"
                  onClick={handleOpenGmailDrawer}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  <Mail size={14} /> Gmail
                </button>
                <button
                  type="button"
                  onClick={handleScheduleDueReminder}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  <Calendar size={14} /> {t.reminder}
                </button>
              </>
            )}
            {!invoice.paid && (
              <button
                type="button"
                onClick={() => onRecordPayment(invoice)}
                className={`px-3 py-1.5 text-xs font-medium text-white rounded-lg whitespace-nowrap ${theme.primaryBg} ${theme.primaryHover}`}
              >
                {t.markPaid}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t.close}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Workspace Inline Status / Connect Bar — launch-gated (E3) */}
        {workspaceEnabled && !accessToken && (
          <div className="no-print px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              {t.wsInlineConnectHint}
            </span>
            <GoogleSignInButton
              label={connecting ? t.authSigningIn : t.wsConnectButton}
              disabled={connecting}
              onClick={handleConnect}
            />
          </div>
        )}

        {workspaceEnabled && showEmailDrawer && (
          <form
            onSubmit={handleSendInvoiceEmail}
            className="no-print px-6 py-3.5 bg-slate-50 border-b border-slate-200 space-y-2.5"
          >
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="email"
                required
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder={t.customerEmailPlaceholder}
                className="flex-1 min-w-[200px] px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              />
              <div className="inline-flex items-center p-0.5 bg-white border border-slate-200 rounded-lg text-[11px]">
                <button
                  type="button"
                  onClick={() => setEmailLocale('en')}
                  className={`px-2 py-1 rounded ${
                    emailLocale === 'en'
                      ? 'bg-slate-900 text-white font-medium'
                      : 'text-slate-600'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setEmailLocale('bn')}
                  className={`px-2 py-1 rounded ${
                    emailLocale === 'bn'
                      ? 'bg-slate-900 text-white font-medium'
                      : 'text-slate-600'
                  }`}
                >
                  বাংলা
                </button>
              </div>
              <button
                type="submit"
                className={`px-3 py-1.5 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
              >
                {t.wsSendEmail}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={attachPdf}
                    onChange={(e) => setAttachPdf(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>
                    {t.wsAttachInvoicePdf} ({sanitizePdfFilename(invoice.invoiceNumber)})
                  </span>
                </label>
                {attachPdf && isUnicodeInvoice && (
                  <label className="inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={useRichPdf}
                      onChange={(e) => setUseRichPdf(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>{t.useRichUnicodePdf}</span>
                  </label>
                )}
              </div>
              <span className="text-[11px] text-slate-500 truncate max-w-sm">
                {currentEmailDraft.subject}
                {businessProfile?.businessEmail?.trim()
                  ? ` · Reply-To: ${businessProfile.businessEmail.trim()}`
                  : ''}
              </span>
            </div>
          </form>
        )}

        {wsMessage && (
          <div className="no-print px-6 py-2.5 bg-emerald-50 border-b border-emerald-200 text-xs text-emerald-800 flex items-center justify-between gap-2">
            <span>{wsMessage.text}</span>
            {wsMessage.url && (
              <a
                href={wsMessage.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold underline shrink-0"
              >
                {wsMessage.urlLabel || t.open} <ExternalLink size={12} />
              </a>
            )}
          </div>
        )}

        {wsError && (
          <div className="no-print px-6 py-2.5 bg-red-50 border-b border-red-200 text-xs text-red-700">
            {wsError}
          </div>
        )}

        <InvoiceSheet
          locale={locale}
          invoice={invoice}
          customerEmail={customerEmail}
          businessProfile={businessProfile || null}
        />
      </div>

      {confirmRequest && (
        <WorkspaceConfirmModal
          locale={locale}
          request={confirmRequest}
          busy={confirmBusy}
          onCancel={() => {
            if (!confirmBusy) setConfirmRequest(null);
          }}
          onConfirm={() => void executeConfirm()}
        />
      )}
    </div>
  );
};

