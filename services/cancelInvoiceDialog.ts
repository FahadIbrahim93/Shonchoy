import type { Invoice, Payment, PaymentMethod } from '../types';
import { collected } from './invoiceBalance.ts';

// Pure rules for the invoice cancel confirmation dialog (brought back from #39).
// Cancelling issues a permanent numbered credit note, so the owner must type a
// reason and, when money was collected, choose how it was refunded, and then
// press the confirm button. Nothing is sent before that confirm.

export const CANCEL_REASON_MIN = 3;
export const CANCEL_REASON_MAX = 300;
export const REFUND_METHODS: readonly PaymentMethod[] = ['cash', 'bkash', 'nagad'];

export interface CancelDialogInput {
  reason: string;
  refundMethod: PaymentMethod | '';
  /** Money collected on the invoice, in taka. */
  collected: number;
}

export type CancelDialogIssue = 'reason-short' | 'refund-method-required';

export interface CancelConfirmBody {
  reason: string;
  refundMethod?: PaymentMethod;
  requestId: string;
}

export type CancelDialogValidation =
  | { ok: true; issue?: undefined; body: { reason: string; refundMethod?: PaymentMethod } }
  | { ok: false; issue: CancelDialogIssue; body?: undefined };

/**
 * Money collected on an invoice, in taka. Mirrors the server's collectedTaka
 * (amountPaid, else the total when paid), and also counts recorded payments so
 * the dialog asks for a refund method whenever the server might require one.
 */
export function collectedOnInvoice(invoice: Invoice, payments: Payment[] = []): number {
  const onInvoice = collected(invoice);
  if (onInvoice > 0) return onInvoice;
  return payments
    .filter((p) => p.invoiceId === invoice.id && !p.needsReview)
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
}

export function needsRefundMethod(collectedTaka: number): boolean {
  return Math.round(collectedTaka * 100) > 0;
}

export function validateCancelDialog(input: CancelDialogInput): CancelDialogValidation {
  const reason = input.reason.trim();
  if (reason.length < CANCEL_REASON_MIN) return { ok: false, issue: 'reason-short' };
  const needsMethod = needsRefundMethod(input.collected);
  if (needsMethod && !REFUND_METHODS.includes(input.refundMethod as PaymentMethod)) {
    return { ok: false, issue: 'refund-method-required' };
  }
  return {
    ok: true,
    body: {
      reason,
      ...(needsMethod ? { refundMethod: input.refundMethod as PaymentMethod } : {}),
    },
  };
}

/** Body for POST /api/v1/ledger/invoices/:id/cancel on main. */
export function buildCancelRequestBody(options: {
  requestId: string;
  reason?: string;
  refundMethod?: PaymentMethod;
}): Record<string, unknown> {
  const body: Record<string, unknown> = { requestId: options.requestId.trim() };
  const reason = (options.reason ?? '').trim();
  if (reason) body.reason = reason.slice(0, CANCEL_REASON_MAX);
  if (options.refundMethod) body.refundMethod = options.refundMethod;
  return body;
}

/** A retry with the same requestId is safe: the server replays the same cancel. */
export function isRetryableCancelError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  const status = (error as { status?: unknown } | null)?.status;
  return code === 'shonchoy/server-unavailable' || (typeof status === 'number' && status >= 500);
}
