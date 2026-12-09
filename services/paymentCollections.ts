import type { CreditNote, Payment, PaymentMethod } from '../types';

export const PAYMENT_METHODS: readonly PaymentMethod[] = ['cash', 'bkash', 'nagad'];

export function hasRecognizedPaymentFields(status: unknown, method: unknown): boolean {
  return (status === 'completed' || status === 'pending' || status === 'failed')
    && (method === 'cash' || method === 'bkash' || method === 'nagad');
}

export function completedReceipts(payments: readonly Payment[]): Payment[] {
  const seen = new Set<string>();
  return payments.filter((payment) => {
    if (payment.needsReview || payment.status !== 'completed'
      || !hasRecognizedPaymentFields(payment.status, payment.method)
      || seen.has(payment.id)) return false;
    seen.add(payment.id);
    return true;
  });
}

export function sumCollectedByMethod(receipts: readonly Payment[]): Record<PaymentMethod, number> {
  const cents = { cash: 0, bkash: 0, nagad: 0 };
  for (const p of completedReceipts(receipts)) cents[p.method] += Math.round(p.amount * 100);
  return { cash: cents.cash / 100, bkash: cents.bkash / 100, nagad: cents.nagad / 100 };
}

/**
 * Money handed back on credit notes, by the refund method recorded on each
 * note. An unpaid cancel refunds nothing; a part-paid cancel refunds only what
 * was collected. Refunds are always the full collected amount, in one method.
 * The day-end report and the all-time totals both use this, so they agree.
 */
export function sumRefundedByMethod(creditNotes: readonly CreditNote[]): Record<PaymentMethod, number> {
  const cents = { cash: 0, bkash: 0, nagad: 0 };
  const seen = new Set<string>();
  for (const note of creditNotes) {
    if (seen.has(note.id)) continue;
    seen.add(note.id);
    const collected = Math.round(Number(note.collected || 0) * 100);
    if (note.refundMethod && PAYMENT_METHODS.includes(note.refundMethod) && collected > 0) {
      cents[note.refundMethod] += collected;
    }
  }
  return { cash: cents.cash / 100, bkash: cents.bkash / 100, nagad: cents.nagad / 100 };
}

export interface CollectionSummary {
  /** Verified completed receipts, before any refund. */
  collectedByMethod: Record<PaymentMethod, number>;
  /** Refunds recorded on credit notes, by refund method. */
  refundedByMethod: Record<PaymentMethod, number>;
  /** collected - refunded: the money the shop still holds, per method. */
  netByMethod: Record<PaymentMethod, number>;
  collectedTotal: number;
  refundedTotal: number;
  netTotal: number;
}

export type MethodCents = Record<PaymentMethod, number>;

export function toMethodCents(values: Record<PaymentMethod, number>): MethodCents {
  return {
    cash: Math.round(values.cash * 100),
    bkash: Math.round(values.bkash * 100),
    nagad: Math.round(values.nagad * 100),
  };
}

/** Assemble the summary from money already reduced to integer poisha/cents. */
export function collectionSummaryFromCents(
  collected: MethodCents,
  refunded: MethodCents
): CollectionSummary {
  const net: MethodCents = {
    cash: collected.cash - refunded.cash,
    bkash: collected.bkash - refunded.bkash,
    nagad: collected.nagad - refunded.nagad,
  };
  const total = (c: MethodCents) => (c.cash + c.bkash + c.nagad) / 100;
  return {
    collectedByMethod: {
      cash: collected.cash / 100,
      bkash: collected.bkash / 100,
      nagad: collected.nagad / 100,
    },
    refundedByMethod: {
      cash: refunded.cash / 100,
      bkash: refunded.bkash / 100,
      nagad: refunded.nagad / 100,
    },
    netByMethod: {
      cash: net.cash / 100,
      bkash: net.bkash / 100,
      nagad: net.nagad / 100,
    },
    collectedTotal: total(collected),
    refundedTotal: total(refunded),
    netTotal: total(net),
  };
}

/** Collections before refunds, refunds, and net, per method and in total. */
export function summarizeCollections(
  payments: readonly Payment[],
  creditNotes: readonly CreditNote[] = []
): CollectionSummary {
  return collectionSummaryFromCents(
    toMethodCents(sumCollectedByMethod(payments)),
    toMethodCents(sumRefundedByMethod(creditNotes))
  );
}
