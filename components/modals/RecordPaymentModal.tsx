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
import { GoogleSignInButton } from '../GoogleSignInButton';
import {
  WorkspaceConfirmModal,
  type WorkspaceConfirmRequest,
} from '../WorkspaceConfirmModal';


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

