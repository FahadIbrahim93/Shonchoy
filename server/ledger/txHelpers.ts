import {
  FieldValue,
  type DocumentData,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { computeInvoiceTotals } from '../../domain/invoiceMath.ts';
import { toPoisha } from '../../domain/money.ts';
import { LedgerError } from './errors.ts';
import { makeId } from './recordHelpers.ts';
import type { AuditAction, StockMovementKind } from './types.ts';

export async function validatePersistedInvoiceState(
  tx: Transaction,
  db: Firestore,
  ownerId: string,
  invoiceId: string,
  invoice: DocumentData
): Promise<{
  lines: Array<{ itemId: string; name: string; sku: string; quantity: number; price: number }>;
  totalPoisha: number;
  collectedPoisha: number;
}> {
  const invalid = (reason: string): never => {
    throw new LedgerError(
      'shonchoy/invalid-invoice-state',
      `This invoice has inconsistent financial data (${reason}). Resolve it before retrying.`,
      409
    );
  };

  if (
    typeof invoice.invoiceNumber !== 'string' || !invoice.invoiceNumber.trim() ||
    typeof invoice.customerName !== 'string' || !invoice.customerName.trim()
  ) {
    return invalid('invoice identity fields are missing');
  }
  if (!Array.isArray(invoice.items) || invoice.items.length < 1 || invoice.items.length > 50) {
    return invalid('line items are missing or outside supported limits');
  }
  const lines = invoice.items.map((raw: unknown) => {
    if (!raw || typeof raw !== 'object') return invalid('a line item is malformed');
    const line = raw as Record<string, unknown>;
    if (
      typeof line.itemId !== 'string' || !line.itemId.trim() ||
      typeof line.name !== 'string' || !line.name.trim() ||
      (line.sku !== undefined && typeof line.sku !== 'string') ||
      typeof line.quantity !== 'number' || !Number.isSafeInteger(line.quantity) ||
      line.quantity <= 0 || line.quantity > 10_000_000 ||
      typeof line.price !== 'number' || !Number.isFinite(line.price) ||
      line.price <= 0 || line.price > 2_000_000_000 ||
      !Number.isSafeInteger(toPoisha(line.price))
    ) {
      return invalid('a line item has an invalid id, quantity, or price');
    }
    return {
      itemId: line.itemId,
      name: line.name,
      sku: typeof line.sku === 'string' ? line.sku : '',
      quantity: line.quantity,
      price: line.price,
    };
  });

  const vatRate = invoice.vatRate === undefined ? 0 : invoice.vatRate;
  if (typeof vatRate !== 'number' || !Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100) {
    return invalid('VAT rate is outside supported limits');
  }
  const totals = computeInvoiceTotals(lines, vatRate);
  const maxPoisha = toPoisha(2_000_000_000);
  if (
    !Number.isSafeInteger(totals.subtotalPoisha) ||
    !Number.isSafeInteger(totals.vatPoisha) ||
    !Number.isSafeInteger(totals.totalPoisha) ||
    totals.totalPoisha <= 0 ||
    totals.totalPoisha > maxPoisha
  ) {
    return invalid('computed invoice total is outside supported limits');
  }

  for (const [field, expected] of [
    ['subtotal', totals.subtotalPoisha],
    ['vat', totals.vatPoisha],
    ['total', totals.totalPoisha],
  ] as const) {
    const value = invoice[field];
    if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isSafeInteger(toPoisha(value)) || toPoisha(value) !== expected) {
      return invalid(`${field} does not match the immutable line snapshot`);
    }
  }
  if (typeof invoice.paid !== 'boolean') return invalid('paid status is not boolean');

  const paymentSnap = await tx.get(
    db.collection('payments').where('invoiceId', '==', invoiceId)
  );
  let recordedCompletedPoisha = 0;
  for (const paymentDoc of paymentSnap.docs) {
    const payment = paymentDoc.data();
    if (
      payment.ownerId !== ownerId ||
      payment.invoiceId !== invoiceId ||
      payment.invoiceNumber !== invoice.invoiceNumber ||
      payment.customerName !== invoice.customerName
    ) {
      return invalid('a payment record does not match its invoice');
    }
    if (!['completed', 'pending', 'failed'].includes(String(payment.status))) {
      return invalid('a payment record has an unsupported status');
    }
    if (payment.status === 'completed') {
      if (
        !['bkash', 'nagad', 'cash'].includes(String(payment.method)) ||
        typeof payment.amount !== 'number' ||
        !Number.isFinite(payment.amount) ||
        payment.amount <= 0 ||
        payment.amount > 2_000_000_000 ||
        !Number.isSafeInteger(toPoisha(payment.amount))
      ) {
        return invalid('a completed payment has an invalid amount or method');
      }
      recordedCompletedPoisha += toPoisha(payment.amount);
      if (!Number.isSafeInteger(recordedCompletedPoisha)) {
        return invalid('completed payment total exceeds safe arithmetic limits');
      }
    }
  }

  // amountPaid is the canonical balance for legacy invoices. Older valid
  // invoices may predate server-owned payment documents, so payment history
  // is allowed to be a subset of the recorded collected amount, never greater.
  let collectedPoisha: number;
  if (invoice.amountPaid !== undefined) {
    if (
      typeof invoice.amountPaid !== 'number' ||
      !Number.isFinite(invoice.amountPaid) ||
      invoice.amountPaid < 0 ||
      invoice.amountPaid > 2_000_000_000 ||
      !Number.isSafeInteger(toPoisha(invoice.amountPaid))
    ) {
      return invalid('amountPaid is outside supported financial limits');
    }
    collectedPoisha = toPoisha(invoice.amountPaid);
  } else {
    // Legacy records without amountPaid used the paid flag as a full-settlement
    // marker. Preserve that representation without synthesizing payment rows.
    collectedPoisha = invoice.paid ? totals.totalPoisha : 0;
  }

  if (
    collectedPoisha > totals.totalPoisha ||
    recordedCompletedPoisha > collectedPoisha
  ) {
    return invalid('completed payments exceed the invoice collected amount');
  }
  if (invoice.paid !== (collectedPoisha === totals.totalPoisha)) {
    return invalid('paid status does not match the recorded collected amount');
  }

  return {
    lines,
    totalPoisha: totals.totalPoisha,
    collectedPoisha,
  };
}

export function writeMovement(
  tx: Transaction,
  db: Firestore,
  input: {
    ownerId: string;
    itemId: string;
    kind: StockMovementKind;
    from: number;
    to: number;
    ref: string | null;
    reason?: string;
  }
): void {
  const id = makeId('mov');
  tx.set(db.collection('stockMovements').doc(id), {
    ownerId: input.ownerId,
    itemId: input.itemId,
    kind: input.kind,
    from: input.from,
    to: input.to,
    delta: input.to - input.from,
    ref: input.ref,
    reason: input.reason ?? null,
    createdAt: FieldValue.serverTimestamp(),
  });
}

/**
 * Legacy client-written items have no movement chain. On the server's first
 * touch, seed an opening movement at the current quantity (design §13).
 * Must be called after the movement query read and before other writes.
 */
export function seedOpeningIfNeeded(
  tx: Transaction,
  db: Firestore,
  input: {
    ownerId: string;
    itemId: string;
    currentQuantity: number;
    hasMovement: boolean;
  }
): void {
  if (input.hasMovement) return;
  writeMovement(tx, db, {
    ownerId: input.ownerId,
    itemId: input.itemId,
    kind: 'opening',
    from: 0,
    to: input.currentQuantity,
    ref: null,
    reason: 'opening',
  });
}

export async function itemHasMovement(
  tx: Transaction,
  db: Firestore,
  itemId: string
): Promise<boolean> {
  const snap = await tx.get(
    db.collection('stockMovements').where('itemId', '==', itemId).limit(1)
  );
  return !snap.empty;
}

export function writeAudit(
  tx: Transaction,
  db: Firestore,
  input: {
    ownerId: string;
    action: AuditAction;
    ref: string;
    summary: string;
  }
): void {
  const id = makeId('aud');
  tx.set(db.collection('auditEvents').doc(id), {
    ownerId: input.ownerId,
    action: input.action,
    ref: input.ref,
    summary: input.summary,
    createdAt: FieldValue.serverTimestamp(),
  });
}

export function requireOwnerDoc(
  snap: DocumentSnapshot,
  ownerId: string,
  missingMessage: string
): DocumentData {
  if (!snap.exists) {
    throw new LedgerError('shonchoy/not-found', missingMessage, 404);
  }
  const data = snap.data()!;
  if (data.ownerId !== ownerId) {
    throw new LedgerError('shonchoy/not-found', missingMessage, 404);
  }
  return data;
}

export function checkKeyReplay(
  marker: DocumentSnapshot,
  expectedFingerprint: string,
  conflictCode: 'shonchoy/key-conflict' | 'shonchoy/payment-conflict',
  conflictMessage: string
): { replay: true; data: DocumentData } | { replay: false } {
  if (!marker.exists) return { replay: false };
  const data = marker.data()!;
  if (data.payloadHash && data.payloadHash !== expectedFingerprint) {
    throw new LedgerError(conflictCode, conflictMessage, 409);
  }
  return { replay: true, data };
}
