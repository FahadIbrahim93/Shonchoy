import type { CreditNote, Invoice, Payment } from '../types.ts';
import { hasRecognizedPaymentFields } from './paymentCollections.ts';

type DateLike = { toDate: () => Date };

/**
 * Duck-types Firestore Timestamps so this module is importable from the Admin
 * server without pulling the client SDK in.
 */
export function toIsoString(value: unknown, fallbackIso?: string): string {
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as DateLike).toDate === 'function'
  ) {
    return (value as DateLike).toDate().toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    return value;
  }
  return fallbackIso || new Date().toISOString();
}

export function invoiceFromRecord(
  id: string,
  data: Record<string, unknown>
): Invoice {
  const method = String(data.paymentMethod || '');
  return {
    id,
    invoiceNumber: String(data.invoiceNumber || ''),
    customerId: data.customerId ? String(data.customerId) : undefined,
    customerName: String(data.customerName || ''),
    customerPhone: data.customerPhone ? String(data.customerPhone) : undefined,
    customerAddress: data.customerAddress ? String(data.customerAddress) : undefined,
    items: Array.isArray(data.items)
      ? (data.items as Record<string, unknown>[]).map((line) => ({
          itemId: String(line.itemId || ''),
          name: String(line.name || ''),
          sku: String(line.sku || ''),
          quantity: Number(line.quantity || 0),
          price: Number(line.price || 0),
        }))
      : [],
    subtotal: Number(data.subtotal || 0),
    vatRate: Number(data.vatRate || 0),
    vat: Number(data.vat || 0),
    total: Number(data.total || 0),
    paid: Boolean(data.paid),
    amountPaid: typeof data.amountPaid === 'number' ? data.amountPaid : undefined,
    paymentMethod:
      method === 'bkash' || method === 'nagad' || method === 'cash'
        ? method
        : undefined,
    cancelled: data.cancelled === true,
    cancelledAt: data.cancelledAt ? toIsoString(data.cancelledAt) : undefined,
    creditNoteNumber: data.creditNoteNumber
      ? String(data.creditNoteNumber)
      : undefined,
    createdAt: toIsoString(data.createdAt),
  };
}

export function paymentFromRecord(
  id: string,
  data: Record<string, unknown>
): Payment {
  const method = String(data.method || 'cash');
  const status = String(data.status || 'completed');
  return {
    ...(hasRecognizedPaymentFields(data.status, data.method)
      ? {}
      : { needsReview: true as const }),
    id,
    invoiceId: String(data.invoiceId || ''),
    invoiceNumber: String(data.invoiceNumber || ''),
    customerName: String(data.customerName || ''),
    method:
      method === 'bkash' || method === 'nagad' || method === 'cash'
        ? method
        : 'cash',
    transactionId: String(data.transactionId || ''),
    amount: Number(data.amount || 0),
    status:
      status === 'completed' || status === 'pending' || status === 'failed'
        ? status
        : 'completed',
    createdAt: toIsoString(data.createdAt),
  };
}

export function creditNoteFromRecord(
  id: string,
  data: Record<string, unknown>
): CreditNote {
  const method = String(data.refundMethod || '');
  return {
    id,
    number: String(data.number || ''),
    invoiceId: String(data.invoiceId || ''),
    invoiceNumber: String(data.invoiceNumber || ''),
    customerName: String(data.customerName || ''),
    total: Number(data.total || 0),
    collected: Number(data.collected || 0),
    lines: Array.isArray(data.lines)
      ? (data.lines as Record<string, unknown>[]).map((line) => ({
          itemId: String(line.itemId || ''),
          name: String(line.name || ''),
          sku: String(line.sku || ''),
          quantity: Number(line.quantity || 0),
          price: Number(line.price || 0),
        }))
      : undefined,
    refundMethod:
      method === 'bkash' || method === 'nagad' || method === 'cash' ? method : null,
    reason: data.reason ? String(data.reason) : undefined,
    createdAt: toIsoString(data.createdAt),
  };
}
