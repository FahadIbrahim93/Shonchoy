import React, { useEffect, useId, useRef, useState } from 'react';
import { Ban, X } from 'lucide-react';
import type { Invoice, Locale, PaymentMethod } from '../types';
import { formatBDT } from '../i18n';
import { errorMessage } from '../services/ledgerErrors';
import {
  CANCEL_REASON_MAX,
  CANCEL_REASON_MIN,
  REFUND_METHODS,
  isRetryableCancelError,
  needsRefundMethod,
  validateCancelDialog,
  type CancelConfirmBody,
} from '../services/cancelInvoiceDialog';

// Cancels an invoice with a numbered credit note (restored from #39, B2-7).
// Invoices are never deleted. The dialog asks for a reason and, when money was
// collected, how it was refunded; the credit note is issued only when the owner
// presses the confirm button. One request id per dialog: Retry after a timeout
// replays the cancel that may already have committed instead of issuing a
// second credit note. Uses the native <dialog> (showModal), which traps focus,
// makes the page behind inert and closes on Escape.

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
    working: 'Cancelling…',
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
    working: 'বাতিল হচ্ছে…',
    retry: 'আবার চেষ্টা করুন',
    keep: 'ইনভয়েস রাখুন',
    methods: { cash: 'ক্যাশ', bkash: 'বিকাশ', nagad: 'নগদ' },
  },
} as const;

interface CancelInvoiceDialogProps {
  locale: Locale;
  invoice: Invoice;
  /** Money collected on this invoice, in taka. */
  collected: number;
  onClose: () => void;
  onConfirm: (body: CancelConfirmBody) => Promise<void>;
}

export const CancelInvoiceDialog: React.FC<CancelInvoiceDialogProps> = ({
  locale,
  invoice,
  collected,
  onClose,
  onConfirm,
}) => {
  const copy = COPY[locale];
  const dialog = useRef<HTMLDialogElement>(null);
  const reasonInput = useRef<HTMLInputElement>(null);
  const ids = useId();
  const titleId = `${ids}-title`;
  const bodyId = `${ids}-body`;
  const [requestId] = useState(() => crypto.randomUUID());
  const [reason, setReason] = useState('');
  const [refundMethod, setRefundMethod] = useState<PaymentMethod | ''>('');
  const [issue, setIssue] = useState<'reason-short' | 'refund-method-required' | null>(null);
  const [serverError, setServerError] = useState('');
  const [canRetry, setCanRetry] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const needsMethod = needsRefundMethod(collected);
  const focus =
    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700';

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!element.open) element.showModal();
    reasonInput.current?.focus();
    return () => {
      if (element.open) element.close();
    };
  }, []);

  // Escape, the X button and "Keep invoice" all close without issuing a credit note.
  const dismiss = () => {
    if (busyRef.current) return;
    onClose();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyRef.current) return;
    const result = validateCancelDialog({ reason, refundMethod, collected });
    if (!result.ok) {
      setIssue(result.issue);
      setServerError('');
      if (result.issue === 'reason-short') reasonInput.current?.focus();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setIssue(null);
    setServerError('');
    try {
      await onConfirm({ ...result.body, requestId });
      busyRef.current = false;
      onClose();
    } catch (err) {
      setServerError(
        errorMessage(
          err,
          locale,
          locale === 'bn' ? 'ইনভয়েস বাতিল করা যায়নি।' : 'Failed to cancel the invoice.'
        )
      );
      setCanRetry(isRetryableCancelError(err));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const error =
    issue === 'reason-short'
      ? copy.reasonShort
      : issue === 'refund-method-required'
      ? errorMessage({ code: 'shonchoy/refund-method-required' }, locale)
      : serverError;

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh_-_1rem)] w-[calc(100%_-_1rem)] max-w-md overflow-y-auto rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/50"
      data-testid="cancel-invoice-dialog"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 sm:px-6 sm:py-4">
        <h2
          id={titleId}
          className="flex min-w-0 items-center gap-2 text-base font-semibold text-slate-900 [overflow-wrap:anywhere]"
        >
          <Ban size={16} aria-hidden="true" className="shrink-0 text-red-600" /> {copy.title}{' '}
          {invoice.invoiceNumber}
        </h2>
        <button
          type="button"
          onClick={dismiss}
          disabled={busy}
          aria-label={copy.keep}
          className={`min-h-11 min-w-11 rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-60 ${focus}`}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <form onSubmit={submit} noValidate className="space-y-4 p-4 sm:p-6">
        {error && (
          <div
            role="alert"
            className="break-words rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
            data-testid="cancel-invoice-error"
          >
            {error}
          </div>
        )}
        <p id={bodyId} className="text-sm text-slate-700">
          {copy.body}
        </p>
        <p className="flex flex-wrap justify-between gap-x-2 text-sm">
          <span className="text-slate-600 [overflow-wrap:anywhere]">{invoice.customerName}</span>
          <span className="font-mono font-semibold tabular-nums">{formatBDT(invoice.total)}</span>
        </p>
        {needsMethod && (
          <fieldset className="space-y-2">
            <legend className="text-xs font-medium text-slate-700">
              {copy.collected}: <span className="font-mono tabular-nums">{formatBDT(collected)}</span>.{' '}
              {copy.refundMethod}
            </legend>
            <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-3">
              {REFUND_METHODS.map((m) => (
                <label
                  key={m}
                  className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm ${
                    refundMethod === m ? 'border-emerald-600 bg-emerald-50' : 'border-slate-200'
                  }`}
                >
                  <input
                    type="radio"
                    name={`${ids}-refund-method`}
                    value={m}
                    checked={refundMethod === m}
                    disabled={busy}
                    onChange={() => {
                      setRefundMethod(m);
                      if (issue === 'refund-method-required') setIssue(null);
                    }}
                  />
                  {copy.methods[m]}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <div>
          <label htmlFor={`${ids}-reason`} className="block text-xs font-medium text-slate-700">
            {copy.reason}
          </label>
          <input
            id={`${ids}-reason`}
            ref={reasonInput}
            value={reason}
            required
            minLength={CANCEL_REASON_MIN}
            maxLength={CANCEL_REASON_MAX}
            disabled={busy}
            aria-invalid={issue === 'reason-short' || undefined}
            onChange={(e) => {
              setReason(e.target.value);
              if (issue === 'reason-short') setIssue(null);
            }}
            placeholder={copy.reasonPlaceholder}
            className={`mt-1 min-h-11 w-full rounded-lg border border-slate-200 px-3 text-sm ${focus}`}
          />
        </div>
        <div className="flex flex-col-reverse gap-2 min-[360px]:flex-row min-[360px]:justify-end">
          <button
            type="button"
            onClick={dismiss}
            disabled={busy}
            className={`min-h-11 rounded-lg bg-slate-100 px-4 text-sm font-medium text-slate-700 hover:bg-slate-200 disabled:opacity-60 ${focus}`}
          >
            {copy.keep}
          </button>
          <button
            type="submit"
            disabled={busy}
            className={`min-h-11 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60 ${focus}`}
          >
            {busy ? copy.working : canRetry ? copy.retry : copy.confirm}
          </button>
        </div>
      </form>
    </dialog>
  );
};
