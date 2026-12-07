import React, { useState } from 'react';
import { Ban, X } from 'lucide-react';
import type { Invoice, Locale, PaymentMethod } from '../types';
import { formatBDT } from '../i18n';
import { collected } from '../services/invoiceBalance';
import { errorMessage, isRetryable } from '../services/ledgerErrors';

// Cancels an invoice with a numbered credit note (ledger PR B-2). Invoices are
// never deleted. If money was collected, the owner records how it went back.
// One request id per dialog session: Retry after a timeout replays the cancel
// that may already have committed instead of issuing a second credit note.

const COPY = {
  en: {
    title: 'Cancel invoice',
    body: 'The invoice stays in your records, marked cancelled, with a numbered credit note. Every item goes back into stock.',
    collected: 'Money collected on this invoice',
    refundMethod: 'How was the money refunded?',
    reason: 'Reason (at least 3 characters)',
    reasonPlaceholder: 'For example: customer returned the goods',
    reasonShort: 'Write a reason of at least 3 characters.',
    confirm: 'Cancel invoice',
    retry: 'Retry',
    keep: 'Keep invoice',
    methods: { cash: 'Cash', bkash: 'bKash', nagad: 'Nagad' },
  },
  bn: {
    title: 'ইনভয়েস বাতিল',
    body: 'ইনভয়েসটি রেকর্ডে থাকবে, বাতিল হিসেবে চিহ্নিত, একটি নম্বরযুক্ত ক্রেডিট নোটসহ। সব পণ্য স্টকে ফেরত যাবে।',
    collected: 'এই ইনভয়েসে নেওয়া টাকা',
    refundMethod: 'টাকা কীভাবে ফেরত দেওয়া হলো?',
    reason: 'কারণ (কমপক্ষে ৩ অক্ষর)',
    reasonPlaceholder: 'যেমন: গ্রাহক পণ্য ফেরত দিয়েছেন',
    reasonShort: 'কমপক্ষে ৩ অক্ষরের একটি কারণ লিখুন।',
    confirm: 'ইনভয়েস বাতিল করুন',
    retry: 'রিট্রাই',
    keep: 'ইনভয়েস রাখুন',
    methods: { cash: 'নগদ টাকা', bkash: 'বিকাশ', nagad: 'নগদ' },
  },
} as const;

interface CancelInvoiceDialogProps {
  locale: Locale;
  invoice: Invoice;
  onClose: () => void;
  onConfirm: (body: { reason: string; refundMethod?: PaymentMethod; requestId: string }) => Promise<void>;
}

export const CancelInvoiceDialog: React.FC<CancelInvoiceDialogProps> = ({ locale, invoice, onClose, onConfirm }) => {
  const copy = COPY[locale];
  const [requestId] = useState(() => crypto.randomUUID());
  const [reason, setReason] = useState('');
  const [refundMethod, setRefundMethod] = useState<PaymentMethod | ''>('');
  const [error, setError] = useState('');
  const [canRetry, setCanRetry] = useState(false);
  const [busy, setBusy] = useState(false);
  const paidIn = collected(invoice);
  const needsMethod = paidIn > 0;
  const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 3) {
      setError(copy.reasonShort);
      return;
    }
    if (needsMethod && !refundMethod) {
      setError(errorMessage({ code: 'shonchoy/refund-method-required' }, locale));
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onConfirm({ reason, requestId, ...(needsMethod && refundMethod ? { refundMethod } : {}) });
      onClose();
    } catch (err) {
      setError(errorMessage(err, locale, 'Failed to cancel the invoice.'));
      setCanRetry(isRetryable(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="cancel-invoice-title">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 sm:px-6 sm:py-4">
          <h2 id="cancel-invoice-title" className="flex min-w-0 items-center gap-2 text-base font-semibold text-slate-900 [overflow-wrap:anywhere]">
            <Ban size={16} aria-hidden="true" className="shrink-0 text-red-600" /> {copy.title} {invoice.invoiceNumber}
          </h2>
          <button type="button" onClick={onClose} aria-label={copy.keep} className={`min-h-11 min-w-11 rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 ${focus}`}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <form onSubmit={submit} className="space-y-4 p-4 sm:p-6">
          {error && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700" data-testid="cancel-invoice-error">
              {error}
            </div>
          )}
          <p className="text-sm text-slate-700">{copy.body}</p>
          <p className="flex flex-wrap justify-between gap-x-2 text-sm">
            <span className="text-slate-600">{invoice.customerName}</span>
            <span className="font-mono font-semibold tabular-nums">{formatBDT(invoice.total)}</span>
          </p>
          {needsMethod && (
            <fieldset className="space-y-2">
              <legend className="text-xs font-medium text-slate-700">
                {copy.collected}: <span className="font-mono tabular-nums">{formatBDT(paidIn)}</span>. {copy.refundMethod}
              </legend>
              <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-3">
                {(['cash', 'bkash', 'nagad'] as const).map((m) => (
                  <label key={m} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm ${refundMethod === m ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200'}`}>
                    <input type="radio" name="refund-method" value={m} checked={refundMethod === m} onChange={() => setRefundMethod(m)} />
                    {copy.methods[m]}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label className="block text-xs font-medium text-slate-700">
            {copy.reason}
            <input
              value={reason}
              required
              minLength={3}
              maxLength={300}
              onChange={(e) => setReason(e.target.value)}
              placeholder={copy.reasonPlaceholder}
              className={`mt-1 min-h-11 w-full rounded-lg border border-slate-200 px-3 text-sm ${focus}`}
            />
          </label>
          <div className="flex flex-col-reverse gap-2 min-[360px]:flex-row min-[360px]:justify-end">
            <button type="button" onClick={onClose} className={`min-h-11 rounded-lg bg-slate-100 px-4 text-sm font-medium text-slate-700 hover:bg-slate-200 ${focus}`}>
              {copy.keep}
            </button>
            <button type="submit" disabled={busy} className={`min-h-11 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60 ${focus}`}>
              {canRetry ? copy.retry : copy.confirm}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
