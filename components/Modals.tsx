import { due } from '../services/invoiceBalance';
import { errorMessage } from '../services/ledgerErrors';
import { quoteInvoice } from '../services/invoiceQuote';
import {
  invoiceFormAfterCreate,
  openInvoiceForm,
  type InvoiceFormSession,
} from '../services/invoiceRequestId';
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
} from '../types';
import { formatBDT, TRANSLATIONS } from '../i18n';
import {
  connectWorkspaceSession,
  ensureWorkspaceSessionToken,
  subscribeWorkspaceToken,
} from '../services/firebase';
import {
  buildInvoiceEmailDraft,
  sendInvoicePdfViaGmail,
} from '../services/gmailInvoiceService';
import {
  createInvoicePdfAttachment,
  downloadInvoicePdf,
  hasNonAsciiInvoiceText,
  sanitizePdfFilename,
  triggerPdfBytesDownload,
} from '../services/invoicePdf';
import { getAccentTheme } from '../services/theme';
import {
  createCalendarEvent,
  createInvoiceGoogleDoc,
  ensureShonchoyDriveFolder,
  exportRichInvoicePdfViaDocs,
  uploadBinaryFileToDrive,
  WorkspaceApiError,
} from '../services/workspaceApi';
import { GoogleSignInButton } from './GoogleSignInButton';
import {
  WorkspaceConfirmModal,
  type WorkspaceConfirmRequest,
} from './WorkspaceConfirmModal';

interface CreateInvoiceModalProps {
  locale: Locale;
  items: InventoryItem[];
  customers: Customer[];
  defaultVatRate?: number;
  taxLabel?: string;
  /** VAT is the shop's rate from Settings (B-2); the form links there instead of editing it. */
  onOpenSettings?: () => void;
  onClose: () => void;
  onSubmit: (payload: {
    customerId?: string;
    customerName: string;
    customerPhone?: string;
    customerEmail?: string;
    customerAddress?: string;
    items: InvoiceLineItem[];
    vatRate: number;
    paid: boolean;
    paymentMethod?: PaymentMethod;
    transactionId?: string;
    requestId?: string;
  }) => Promise<Invoice | void>;
  onCreatedAndOpen?: (invoice: Invoice) => void;
}

export const CreateInvoiceModal: React.FC<CreateInvoiceModalProps> = ({
  locale,
  items,
  customers,
  defaultVatRate,
  taxLabel,
  onOpenSettings,
  onClose,
  onSubmit,
  onCreatedAndOpen,
}) => {
  const t = TRANSLATIONS[locale];
  const resolvedTaxLabel = taxLabel?.trim() || t.vat;
  const availableItems = items.filter((it) => it.quantity > 0);
  const firstItem = availableItems[0];

  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  // The shop's saved rate. The server charges this rate, so the form shows it read-only.
  const vatRate = defaultVatRate ?? 5;
  const [paid, setPaid] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('bkash');
  const [transactionId, setTransactionId] = useState('');
  const [openAfterSave, setOpenAfterSave] = useState(true);
  // Retries of this submission reuses the invoice it already created instead of
  // allocating a second number. A created invoice consumes the id, so the next
  // sale from this form is a new sale and not a replay of the previous one.
  const [session, setSession] = useState<InvoiceFormSession>(openInvoiceForm);
  const [lines, setLines] = useState<InvoiceLineItem[]>(
    firstItem
      ? [
          {
            itemId: firstItem.id,
            name: firstItem.name,
            sku: firstItem.sku,
            quantity: 1,
            price: firstItem.price,
          },
        ]
      : []
  );
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Server rounding (domain/invoiceMath.ts) so the preview matches the invoice.
  const quote = quoteInvoice(lines, vatRate);
  const subtotal = quote?.subtotal ?? 0;
  const vat = quote?.vat ?? 0;
  const total = quote?.total ?? 0;

  const handleLineItemChange = (index: number, itemId: string) => {
    const selected = items.find((it) => it.id === itemId);
    if (!selected) return;
    setLines((prev) =>
      prev.map((l, idx) =>
        idx === index
          ? {
              itemId: selected.id,
              name: selected.name,
              sku: selected.sku,
              quantity: Math.min(l.quantity, Math.max(1, selected.quantity)),
              price: selected.price,
            }
          : l
      )
    );
  };

  const handleQtyChange = (index: number, qty: number) => {
    setLines((prev) =>
      prev.map((l, idx) => (idx === index ? { ...l, quantity: Math.max(1, qty) } : l))
    );
  };

  const handleAddLine = () => {
    if (!firstItem) return;
    setLines((prev) => [
      ...prev,
      {
        itemId: firstItem.id,
        name: firstItem.name,
        sku: firstItem.sku,
        quantity: 1,
        price: firstItem.price,
      },
    ]);
  };

  const handleRemoveLine = (index: number) => {
    setLines((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleCustomerSelect = (customerId: string) => {
    setSelectedCustomerId(customerId);
    if (!customerId) {
      setCustomerName('');
      setCustomerPhone('');
      setCustomerEmail('');
      setCustomerAddress('');
      return;
    }
    const found = customers.find((c) => c.id === customerId);
    if (found) {
      setCustomerName(found.name);
      setCustomerPhone(found.phone);
      setCustomerEmail(found.email || '');
      setCustomerAddress(found.currentAddress);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!customerName.trim()) {
      setError('Customer name is required.');
      return;
    }
    if (lines.length === 0) {
      setError('Add at least one line item.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await onSubmit({
        customerId: selectedCustomerId || undefined,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim() || undefined,
        customerEmail: customerEmail.trim() || undefined,
        customerAddress: customerAddress.trim() || undefined,
        items: lines,
        vatRate,
        paid,
        paymentMethod: paid ? paymentMethod : undefined,
        transactionId: paid ? transactionId.trim() || undefined : undefined,
        requestId: session.requestId,
      });
      setSession(invoiceFormAfterCreate());
      onClose();
      if (openAfterSave && created && onCreatedAndOpen) {
        onCreatedAndOpen(created);
      }
    } catch (err) {
      setError(errorMessage(err, locale, 'Failed to create invoice.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 className="text-lg font-semibold text-slate-900">{t.createInvoice}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {error && (
            <div className="p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {error}
            </div>
          )}

          {customers.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.selectCustomer}
              </label>
              <select
                value={selectedCustomerId}
                onChange={(e) => handleCustomerSelect(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-emerald-600"
              >
                <option value="">{t.newCustomerOption}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.phone ? `(${c.phone})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.customer} *
              </label>
              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="e.g. Karim Enterprise"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.phone}
              </label>
              <input
                type="text"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+880 17XX-XXXXXX"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.customerEmail}
              </label>
              <input
                type="email"
                maxLength={254}
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="billing@customer.com"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                {t.address}
              </label>
              <input
                type="text"
                value={customerAddress}
                onChange={(e) => setCustomerAddress(e.target.value)}
                placeholder="e.g. House 14, Road 7, Banani, Dhaka"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-medium text-slate-600">{t.items}</label>
              <button
                type="button"
                onClick={handleAddLine}
                disabled={availableItems.length === 0}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:text-emerald-800 disabled:text-slate-400 whitespace-nowrap"
              >
                <Plus size={14} /> {t.addLineItem}
              </button>
            </div>

            {availableItems.length === 0 ? (
              <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-3">
                No inventory items with available stock. Add stock in Inventory first.
              </p>
            ) : (
              <div className="space-y-2.5">
                {lines.map((line, idx) => {
                  const inv = items.find((it) => it.id === line.itemId);
                  return (
                    <div
                      key={idx}
                      className="grid grid-cols-12 gap-2 items-center border border-slate-200 rounded-lg p-2.5"
                    >
                      <div className="col-span-6">
                        <select
                          value={line.itemId}
                          onChange={(e) => handleLineItemChange(idx, e.target.value)}
                          className="w-full text-sm px-2.5 py-1.5 border border-slate-200 rounded-md bg-white focus:outline-none focus:border-emerald-600"
                        >
                          {availableItems.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.name} ({it.quantity} avail.)
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-span-2">
                        <input
                          type="number"
                          min={1}
                          max={inv?.quantity || 999}
                          value={line.quantity}
                          onChange={(e) => handleQtyChange(idx, Number(e.target.value))}
                          className="w-full text-sm px-2.5 py-1.5 border border-slate-200 rounded-md font-mono tabular-nums text-right focus:outline-none focus:border-emerald-600"
                        />
                      </div>
                      <div className="col-span-3 text-right font-mono tabular-nums text-sm text-slate-700">
                        {formatBDT(line.quantity * line.price)}
                      </div>
                      <div className="col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleRemoveLine(idx)}
                          disabled={lines.length === 1}
                          aria-label={t.delete}
                          className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30"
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2" data-testid="invoice-vat-rate">
                <span className="text-xs font-medium text-slate-600">
                  {resolvedTaxLabel}: <span className="font-mono tabular-nums">{vatRate}%</span>
                </span>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="min-h-11 text-xs font-medium text-emerald-700 underline underline-offset-2 hover:text-emerald-900"
                  >
                    {locale === 'bn' ? 'সেটিংসে ভ্যাট হার বদলান' : 'Change the VAT rate in Settings'}
                  </button>
                )}
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={paid}
                  onChange={(e) => setPaid(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                />
                Mark invoice as paid immediately
              </label>

              {paid && (
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    className="px-2.5 py-1.5 text-sm border border-slate-200 rounded-md bg-white"
                  >
                    <option value="bkash">bKash</option>
                    <option value="nagad">Nagad</option>
                    <option value="cash">Cash</option>
                  </select>
                  <input
                    type="text"
                    value={transactionId}
                    onChange={(e) => setTransactionId(e.target.value)}
                    placeholder="Txn ID (optional)"
                    className="px-2.5 py-1.5 text-sm border border-slate-200 rounded-md font-mono"
                  />
                </div>
              )}
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>{t.subtotal}</span>
                <span className="font-mono tabular-nums">{formatBDT(subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>
                  {resolvedTaxLabel} ({vatRate}%)
                </span>
                <span className="font-mono tabular-nums">{formatBDT(vat)}</span>
              </div>
              <div className="flex justify-between font-semibold text-slate-900 pt-2 border-t border-slate-200">
                <span>{t.total}</span>
                <span className="font-mono tabular-nums text-base">{formatBDT(total)}</span>
              </div>
            </div>
          </div>

          {onCreatedAndOpen && (
            <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={openAfterSave}
                onChange={(e) => setOpenAfterSave(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
              />
              <span>{t.openAfterSaving}</span>
            </label>
          )}

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting || availableItems.length === 0}
              className="px-4 py-2 text-sm font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting ? '...' : t.createInvoice}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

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

        {/* Workspace Inline Status / Connect Bar */}
        {!accessToken && (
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

        {showEmailDrawer && (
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

interface ItemFormModalProps {
  locale: Locale;
  editingItem: InventoryItem | null;
  onClose: () => void;
  onSubmit: (payload: {
    name: string;
    sku: string;
    category: string;
    quantity: number;
    price: number;
    lowStockThreshold: number;
  }) => Promise<void>;
}

export const ItemFormModal: React.FC<ItemFormModalProps> = ({
  locale,
  editingItem,
  onClose,
  onSubmit,
}) => {
  const t = TRANSLATIONS[locale];
  const [name, setName] = useState(editingItem?.name || '');
  const [sku, setSku] = useState(editingItem?.sku || '');
  const [category, setCategory] = useState(editingItem?.category || 'Staples');
  const [quantity, setQuantity] = useState(editingItem?.quantity ?? 20);
  const [price, setPrice] = useState(editingItem?.price ?? 500);
  const [lowStockThreshold, setLowStockThreshold] = useState(
    editingItem?.lowStockThreshold ?? 10
  );
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim() || !sku.trim()) {
      setError('Item name and SKU are required.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        name: name.trim(),
        sku: sku.trim().toUpperCase(),
        category: category.trim() || 'General',
        quantity: Math.max(0, Number(quantity)),
        price: Math.max(0.01, Number(price)),
        lowStockThreshold: Math.max(1, Number(lowStockThreshold)),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save item.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 className="text-lg font-semibold text-slate-900">
            {editingItem ? t.edit : t.addItem}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Item Name *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Kalijira Aromatic Rice (25kg)"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t.sku} *
              </label>
              <input
                type="text"
                required
                disabled={Boolean(editingItem)}
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="SHN-RICE-025"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t.category}
              </label>
              <input
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Staples"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t.quantity}
              </label>
              <input
                type="number"
                min={0}
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Price (৳)
              </label>
              <input
                type="number"
                min={1}
                step={0.5}
                value={price}
                onChange={(e) => setPrice(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Alert Min
              </label>
              <input
                type="number"
                min={1}
                value={lowStockThreshold}
                onChange={(e) => setLowStockThreshold(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting ? '...' : t.save}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface RecordPaymentModalProps {
  locale: Locale;
  unpaidInvoices: Invoice[];
  initialInvoiceId?: string;
  onClose: () => void;
  onSubmit: (payload: {
    invoiceId: string;
    method: PaymentMethod;
    transactionId: string;
    amount: number;
  }) => Promise<void>;
  onSettledOpenInvoice?: (invoiceId: string) => void;
}

export const RecordPaymentModal: React.FC<RecordPaymentModalProps> = ({
  locale,
  unpaidInvoices,
  initialInvoiceId,
  onClose,
  onSubmit,
  onSettledOpenInvoice,
}) => {
  const t = TRANSLATIONS[locale];
  const initialInv =
    unpaidInvoices.find((i) => i.id === initialInvoiceId) || unpaidInvoices[0];

  const [invoiceId, setInvoiceId] = useState(initialInv?.id || '');
  const [method, setMethod] = useState<PaymentMethod>('bkash');
  const [transactionId, setTransactionId] = useState('');
  const [amount, setAmount] = useState(initialInv ? due(initialInv) : 0);
  const [openReceiptAfter, setOpenReceiptAfter] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleInvoiceChange = (nextId: string) => {
    setInvoiceId(nextId);
    const inv = unpaidInvoices.find((i) => i.id === nextId);
    if (inv) setAmount(due(inv));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!invoiceId || !transactionId.trim()) {
      setError('Select an invoice and enter a valid Transaction ID.');
      return;
    }
    const selected = unpaidInvoices.find((i) => i.id === invoiceId);
    const amountDue = selected ? due(selected) : 0;
    if (!(Number(amount) > 0)) {
      setError('Enter a positive payment amount.');
      return;
    }
    if (Math.round(Number(amount) * 100) > Math.round(amountDue * 100)) {
      setError(`${t.paymentExceedsDue} (${t.amountDueLabel} ৳${amountDue.toFixed(2)}).`);
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        invoiceId,
        method,
        transactionId: transactionId.trim().toUpperCase(),
        amount: Number(amount),
      });
      onClose();
      if (openReceiptAfter && onSettledOpenInvoice) {
        onSettledOpenInvoice(invoiceId);
      }
    } catch (err) {
      setError(errorMessage(err, locale, 'Failed to record payment.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 className="text-lg font-semibold text-slate-900">{t.recordPayment}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {error}
            </div>
          )}

          {unpaidInvoices.length === 0 ? (
            <p className="text-sm text-slate-600">All invoices are already settled.</p>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {t.invoiceNo}
                </label>
                <select
                  value={invoiceId}
                  onChange={(e) => handleInvoiceChange(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {unpaidInvoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber} — {inv.customerName} ({formatBDT(due(inv))})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  {t.method}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['bkash', 'nagad', 'cash'] as PaymentMethod[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMethod(m)}
                      className={`py-2 px-3 text-xs font-semibold rounded-lg border transition-colors ${
                        method === m
                          ? 'bg-emerald-50 border-emerald-600 text-emerald-800'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {m === 'bkash' ? 'bKash' : m === 'nagad' ? 'Nagad' : 'Cash'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {t.transactionId} *
                </label>
                <input
                  type="text"
                  required
                  value={transactionId}
                  onChange={(e) => setTransactionId(e.target.value)}
                  placeholder={method === 'bkash' ? 'e.g. BKS8X42K90' : method === 'nagad' ? 'e.g. NGD55019283' : 'e.g. CSH-2026-09'}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono uppercase"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {t.amount}
                </label>
                <input
                  type="number"
                  min={0.01}
                  max={(() => {
                    const selected = unpaidInvoices.find((i) => i.id === invoiceId);
                    return selected ? due(selected) : undefined;
                  })()}
                  step={0.01}
                  value={amount}
                  onChange={(e) => setAmount(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums"
                />
              </div>

              {onSettledOpenInvoice && (
                <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={openReceiptAfter}
                    onChange={(e) => setOpenReceiptAfter(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                  />
                  <span>{t.openAfterSaving}</span>
                </label>
              )}
            </>
          )}

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              {t.cancel}
            </button>
            {unpaidInvoices.length > 0 && (
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-sm font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting ? '...' : t.save}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};

interface CustomerFormModalProps {
  locale: Locale;
  editingCustomer: Customer | null;
  onClose: () => void;
  onSubmit: (payload: {
    name: string;
    phone: string;
    email?: string;
    currentAddress: string;
    addressNote?: string;
  }) => Promise<void>;
}

export const CustomerFormModal: React.FC<CustomerFormModalProps> = ({
  locale,
  editingCustomer,
  onClose,
  onSubmit,
}) => {
  const t = TRANSLATIONS[locale];
  const [name, setName] = useState(editingCustomer?.name || '');
  const [phone, setPhone] = useState(editingCustomer?.phone || '');
  const [email, setEmail] = useState(editingCustomer?.email || '');
  const [currentAddress, setCurrentAddress] = useState(
    editingCustomer?.currentAddress || ''
  );
  const [addressNote, setAddressNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const addressChanged =
    editingCustomer &&
    currentAddress.trim().toLowerCase() !==
      editingCustomer.currentAddress.trim().toLowerCase();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Customer name is required.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        currentAddress: currentAddress.trim(),
        addressNote: addressNote.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save customer.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 className="text-lg font-semibold text-slate-900">
            {editingCustomer ? t.editCustomer : t.addCustomer}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t.customer} *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rahman General Store"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t.phone}
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+880 17XX-XXXXXX"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none focus:border-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                {t.email}
              </label>
              <input
                type="email"
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="customer@example.com"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              {t.currentAddress}
            </label>
            <textarea
              rows={2}
              value={currentAddress}
              onChange={(e) => setCurrentAddress(e.target.value)}
              placeholder="e.g. House 14, Road 7, Banani Bazar, Dhaka"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 resize-none"
            />
            {editingCustomer && (
              <p className="text-xs text-slate-500 mt-1">{t.addressHistoryHint}</p>
            )}
          </div>

          {(!editingCustomer || addressChanged) && (
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Address Note (optional)
              </label>
              <input
                type="text"
                value={addressNote}
                onChange={(e) => setAddressNote(e.target.value)}
                placeholder="e.g. Main warehouse, Relocated branch"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>
          )}

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting ? '...' : t.save}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
