import { due } from '../../services/invoiceBalance';
import { errorMessage } from '../../services/ledgerErrors';
import {
  invoiceFormAfterCreate,
  openInvoiceForm,
  type InvoiceFormSession,
} from '../../services/invoiceRequestId';
import React, { useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileText,
  HardDriveUpload,
  Mail,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Customer,
  InventoryItem,
  Invoice,
  InvoiceLineItem,
  Locale,
  PaymentMethod,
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
  const companyName = businessProfile?.businessName?.trim() || 'Shonchoy';
  const taxLabel = businessProfile?.taxLabel?.trim() || t.vat;
  const termsDays = businessProfile?.paymentTermsDays ?? 7;
  const templateStyle = businessProfile?.invoiceTemplateStyle || 'classic';
  const showAddress = businessProfile?.showCustomerAddressOnInvoice !== false;
  const hasCompanyContact = Boolean(
    businessProfile?.businessAddress?.trim() ||
      businessProfile?.businessPhone?.trim() ||
      businessProfile?.businessEmail?.trim() ||
      businessProfile?.binOrTin?.trim()
  );

  const resolvedCustomerEmail = (invoice.customerEmail || customerEmail || '').trim();
  const isUnicodeInvoice = hasNonAsciiInvoiceText(invoice, businessProfile || null);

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
          : 'Unable to connect Google Workspace.'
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
          : 'Unable to connect Google Workspace.'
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
          err instanceof Error ? err.message : 'Workspace request failed.'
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
                  <Calendar size={14} /> Reminder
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
              Connect Google Workspace once to run Docs, Drive PDF archives, Gmail, or Calendar reminders.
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
                placeholder="Customer email (e.g. billing@customer.com)"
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
                {wsMessage.urlLabel || 'Open'} <ExternalLink size={12} />
              </a>
            )}
          </div>
        )}

        {wsError && (
          <div className="no-print px-6 py-2.5 bg-red-50 border-b border-red-200 text-xs text-red-700">
            {wsError}
          </div>
        )}

        <div className={templateStyle === 'compact' ? 'p-6 space-y-4' : 'p-8 space-y-6'}>
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
            <div>
              <p
                className="text-xl font-bold"
                style={{ color: theme.swatchHex }}
              >
                {companyName}
              </p>
              {templateStyle !== 'compact' && hasCompanyContact ? (
                <div className="text-xs text-slate-500 mt-1 space-y-0.5">
                  {businessProfile?.businessAddress?.trim() && (
                    <p>{businessProfile.businessAddress.trim()}</p>
                  )}
                  {(businessProfile?.businessPhone?.trim() ||
                    businessProfile?.businessEmail?.trim()) && (
                    <p className="font-mono">
                      {[
                        businessProfile?.businessPhone?.trim(),
                        businessProfile?.businessEmail?.trim(),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {businessProfile?.binOrTin?.trim() && (
                    <p className="font-mono">
                      BIN/TIN: {businessProfile.binOrTin.trim()}
                    </p>
                  )}
                </div>
              ) : templateStyle !== 'compact' ? (
                <p className="text-xs text-slate-500 mt-1">
                  Invoice Management & Store Ledger
                </p>
              ) : null}
            </div>
            <div className="text-right">
              <p className="font-mono text-sm font-semibold text-slate-900">
                {invoice.invoiceNumber}
              </p>
              <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                {issueDate.toLocaleDateString('en-GB', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })}
                {templateStyle === 'detailed' &&
                  ` · Due ${dueDate.toLocaleDateString('en-GB', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })}`}
              </p>
              <div className="inline-flex items-center gap-1.5 mt-2 text-xs font-medium">
                {invoice.paid ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <CheckCircle2 size={14} /> {t.paid}
                    {invoice.paymentMethod ? ` · ${invoice.paymentMethod.toUpperCase()}` : ''}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-amber-700">
                    <Clock size={14} /> {t.unpaid}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-500">{t.customer}</p>
            <p className="text-sm font-semibold text-slate-900 mt-0.5">
              {invoice.customerName}
            </p>
            {invoice.customerPhone && (
              <p className="text-xs text-slate-500 font-mono mt-0.5">
                {invoice.customerPhone}
              </p>
            )}
            {resolvedCustomerEmail && (
              <p className="text-xs text-slate-500 mt-0.5">
                {resolvedCustomerEmail}
              </p>
            )}
            {showAddress && invoice.customerAddress && (
              <p className="text-xs text-slate-600 mt-0.5">
                {invoice.customerAddress}
              </p>
            )}
          </div>

          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="py-2 font-medium">{t.items}</th>
                <th className="py-2 font-medium text-right">{t.quantity}</th>
                <th className="py-2 font-medium text-right">{t.unitPrice}</th>
                <th className="py-2 font-medium text-right">{t.total}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoice.items.map((line, i) => (
                <tr key={i}>
                  <td className={templateStyle === 'compact' ? 'py-2' : 'py-3'}>
                    <p className="font-medium text-slate-900">{line.name}</p>
                    <p className="text-xs text-slate-500 font-mono">{line.sku}</p>
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums text-slate-700">
                    {line.quantity}
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums text-slate-700">
                    {formatBDT(line.price)}
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums font-medium text-slate-900">
                    {formatBDT(line.quantity * line.price)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex justify-end pt-4 border-t border-slate-200">
            <div className="w-64 space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>{t.subtotal}</span>
                <span className="font-mono tabular-nums">{formatBDT(invoice.subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>
                  {taxLabel} ({invoice.vatRate}%)
                </span>
                <span className="font-mono tabular-nums">{formatBDT(invoice.vat)}</span>
              </div>
              <div className="flex justify-between font-semibold text-slate-900 text-base pt-2 border-t border-slate-200">
                <span>{t.total}</span>
                <span className="font-mono tabular-nums">{formatBDT(invoice.total)}</span>
              </div>
              <div className="flex justify-between"><span>{locale === 'bn' ? 'বকেয়া' : 'Balance due'}</span><span>{formatBDT(due(invoice))}</span></div>
            </div>
          </div>

          {(businessProfile?.bkashNumber?.trim() ||
            businessProfile?.nagadNumber?.trim() ||
            businessProfile?.invoiceFooterNote?.trim() ||
            templateStyle === 'detailed') && (
            <div className="pt-4 border-t border-slate-100 text-xs text-slate-500 space-y-1">
              {templateStyle === 'detailed' && (
                <p className="font-mono">
                  Payment Terms: Net {termsDays} days
                </p>
              )}
              {(businessProfile?.bkashNumber?.trim() ||
                businessProfile?.nagadNumber?.trim()) && (
                <p className="font-mono">
                  {[
                    businessProfile?.bkashNumber?.trim()
                      ? `bKash: ${businessProfile.bkashNumber.trim()}`
                      : '',
                    businessProfile?.nagadNumber?.trim()
                      ? `Nagad: ${businessProfile.nagadNumber.trim()}`
                      : '',
                  ]
                    .filter(Boolean)
                    .join('  |  ')}
                </p>
              )}
              {businessProfile?.invoiceFooterNote?.trim() && (
                <p>{businessProfile.invoiceFooterNote.trim()}</p>
              )}
            </div>
          )}
        </div>
      </div>

      {confirmRequest && (
        <WorkspaceConfirmModal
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

