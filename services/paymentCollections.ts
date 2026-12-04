import type { Payment, PaymentMethod } from '../types';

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
