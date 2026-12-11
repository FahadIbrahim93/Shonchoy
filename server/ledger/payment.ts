import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { fromPoisha, toPoisha } from '../../domain/money.ts';
import {
  normalizeTransactionId,
  paymentTransactionKey,
} from '../../domain/ledgerKeys.ts';
import { fingerprint, makeId } from './recordHelpers.ts';
import { LedgerError } from './errors.ts';
import { requireOwnerDoc, validatePersistedInvoiceState, writeAudit } from './txHelpers.ts';
import type { PaymentInput, PaymentResult } from './types.ts';

export async function recordPayment(
  db: Firestore,
  uid: string,
  input: PaymentInput
): Promise<PaymentResult> {
  const cleanTxn = normalizeTransactionId(input.transactionId);
  if (!cleanTxn) {
    throw new LedgerError('shonchoy/invalid-request', 'Transaction ID is required.', 400);
  }
  if (
    typeof input.amount !== 'number' ||
    !Number.isFinite(input.amount) ||
    !['bkash', 'nagad', 'cash'].includes(input.method)
  ) {
    throw new LedgerError(
      'shonchoy/invalid-request',
      'A valid positive payment amount and method are required.',
      400
    );
  }
  const amountPoisha = toPoisha(input.amount);
  if (!Number.isSafeInteger(amountPoisha) || amountPoisha <= 0 || amountPoisha > toPoisha(2_000_000_000)) {
    throw new LedgerError(
      'shonchoy/invalid-request',
      'Enter a positive payment amount.',
      400
    );
  }
  const amount = fromPoisha(amountPoisha);
  const key = paymentTransactionKey(cleanTxn);
  const marker = db.doc(`users/${uid}/paymentKeys/${key}`);
  const invoiceRef = db.collection('invoices').doc(input.invoiceId);
  const paymentId = makeId('pay');
  const payloadHash = fingerprint({
    invoiceId: input.invoiceId,
    method: input.method,
    amount: amountPoisha,
    transactionId: cleanTxn,
  });

  return db.runTransaction(async (tx) => {
    const prior = await tx.get(marker);
    if (prior.exists) {
      const receipt = prior.data()!;
      if (
        receipt.invoiceId !== input.invoiceId ||
        toPoisha(Number(receipt.amount)) !== amountPoisha ||
        receipt.method !== input.method
      ) {
        throw new LedgerError(
          'shonchoy/payment-conflict',
          'A different payment already uses this Transaction ID.',
          409
        );
      }
      const invoiceSnap = await tx.get(invoiceRef);
      const invoice = invoiceSnap.exists ? invoiceSnap.data()! : {};
      return {
        paymentId: String(receipt.paymentId || ''),
        invoiceId: input.invoiceId,
        replayed: true,
        amount,
        amountPaid: Number(invoice.amountPaid ?? amount),
        paid: Boolean(invoice.paid),
      };
    }

    const snap = await tx.get(invoiceRef);
    const invoice = requireOwnerDoc(snap, uid, 'Invoice not found.');
    if (invoice.cancelled === true) {
      throw new LedgerError(
        'shonchoy/invoice-cancelled',
        'This invoice is cancelled and cannot take payments.',
        409
      );
    }
    if (invoice.paid) {
      throw new LedgerError(
        'shonchoy/invoice-settled',
        'This invoice is already marked as paid.',
        409
      );
    }
    const financial = await validatePersistedInvoiceState(tx, db, uid, input.invoiceId, invoice);
    const remaining = financial.totalPoisha - financial.collectedPoisha;
    if (amountPoisha > remaining) {
      throw new LedgerError(
        'shonchoy/payment-exceeds-due',
        `The payment is more than the ৳${fromPoisha(remaining).toFixed(2)} still due on this invoice.`,
        409,
        { due: fromPoisha(remaining) }
      );
    }
    const amountPaidPoisha = financial.collectedPoisha + amountPoisha;
    const amountPaid = fromPoisha(amountPaidPoisha);
    const paid = amountPaidPoisha === financial.totalPoisha;

    tx.update(invoiceRef, {
      amountPaid,
      paid,
      lastPaymentId: paymentId,
      paymentMethod: paid ? input.method : '',
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.set(marker, {
      invoiceId: input.invoiceId,
      method: input.method,
      amount,
      paymentId,
      payloadHash,
    });
    tx.set(db.collection('payments').doc(paymentId), {
      ownerId: uid,
      invoiceId: input.invoiceId,
      invoiceNumber: invoice.invoiceNumber,
      customerName: invoice.customerName,
      method: input.method,
      transactionId: cleanTxn,
      amount,
      status: 'completed',
      createdAt: FieldValue.serverTimestamp(),
    });
    writeAudit(tx, db, {
      ownerId: uid,
      action: 'payment',
      ref: paymentId,
      summary: `Payment on ${invoice.invoiceNumber} amount ${amount}`,
    });
    return {
      paymentId,
      invoiceId: input.invoiceId,
      replayed: false,
      amount,
      amountPaid,
      paid,
    };
  });
}
