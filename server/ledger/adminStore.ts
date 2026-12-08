import { createHash, randomUUID } from 'node:crypto';
import {
  FieldPath,
  FieldValue,
  Timestamp,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { collectedTaka, computeInvoiceTotals, duePoisha } from '../../domain/invoiceMath.ts';
import { fromPoisha, toPoisha } from '../../domain/money.ts';
import {
  invoiceRequestKey,
  normalizeTransactionId,
  paymentTransactionKey,
} from '../../domain/ledgerKeys.ts';
import { resolveInvoiceCustomer } from '../../services/customerMatch.ts';
import { dhakaDayRange } from '../../services/dayEndReport.ts';
import {
  collectionSummaryFromCents,
  sumCollectedByMethod,
  sumRefundedByMethod,
  toMethodCents,
  type MethodCents,
} from '../../services/paymentCollections.ts';
import {
  creditNoteFromRecord,
  invoiceFromRecord,
  paymentFromRecord,
} from '../../services/ledgerRecords.ts';
import type { Customer, CustomerAddressEntry, PaymentMethod } from '../../types.ts';
import { LedgerError, assertNever } from './errors.ts';
import type {
  AdjustStockInput,
  AdjustStockResult,
  AdminLedgerStore,
  ArchiveResult,
  AuditAction,
  CancelInput,
  CancelResult,
  CreateItemInput,
  CreateItemResult,
  DayEndLedger,
  PaymentInput,
  PaymentResult,
  SaleInput,
  SaleResult,
  StockAdjustReason,
  StockMovementKind,
} from './types.ts';

const INVOICE_SEQUENCE_BASE = 1000;
const INVOICE_SEQUENCE_MAX = 10_000_000;
const CREDIT_NOTE_SEQUENCE_BASE = 1000;

function makeId(prefix: string): string {
  return `${prefix}-${randomUUID()}`;
}

function fingerprint(parts: unknown): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function sanitizeInvoicePrefix(value: unknown): string {
  const cleaned = String(value || '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 24);
  return cleaned || 'INV-2026';
}

function safeInt(val: number, min: number, max: number): number {
  const n = Math.trunc(Number(val));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function maxInvoiceSequence(invoiceNumbers: string[]): number {
  let maxSeq = 0;
  for (const value of invoiceNumbers) {
    const match = /(\d+)$/.exec(String(value || ''));
    const parsed = match ? Number(match[1]) : 0;
    if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
  }
  return Math.max(
    0,
    (maxSeq || (invoiceNumbers.length ? INVOICE_SEQUENCE_BASE + invoiceNumbers.length : 0)) -
      INVOICE_SEQUENCE_BASE
  );
}

function maxCreditNoteSequence(numbers: string[]): number {
  let maxSeq = 0;
  for (const value of numbers) {
    const match = /^CN-(\d+)$/i.exec(String(value || '').trim());
    const parsed = match ? Number(match[1]) : 0;
    if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
  }
  return Math.max(
    0,
    (maxSeq || (numbers.length ? CREDIT_NOTE_SEQUENCE_BASE + numbers.length : 0)) -
      CREDIT_NOTE_SEQUENCE_BASE
  );
}

function customerFromSnap(id: string, data: DocumentData): Customer {
  const history: CustomerAddressEntry[] = Array.isArray(data.addressHistory)
    ? data.addressHistory.map((h: Record<string, unknown>) => ({
        address: String(h.address || ''),
        recordedAt: String(h.recordedAt || new Date().toISOString()),
        note: h.note ? String(h.note) : undefined,
      }))
    : [];
  return {
    id,
    name: String(data.name || ''),
    phone: String(data.phone || ''),
    email:
      typeof data.email === 'string' && data.email.trim() ? data.email.trim() : undefined,
    currentAddress: String(data.currentAddress || ''),
    addressHistory: history,
    createdAt: String(data.createdAt || ''),
    updatedAt: String(data.updatedAt || ''),
  };
}

function remapCustomerError(error: unknown): never {
  const err = error as { code?: string; message?: string; customerId?: string };
  if (err && typeof err.code === 'string' && err.code.startsWith('shonchoy/customer-')) {
    throw new LedgerError(
      err.code as
        | 'shonchoy/customer-missing'
        | 'shonchoy/customer-phone-conflict'
        | 'shonchoy/customer-email-conflict'
        | 'shonchoy/customer-name-ambiguous',
      err.message ?? 'Customer conflict.',
      409,
      err.customerId ? { customerId: err.customerId } : undefined
    );
  }
  throw error;
}

function movementKindForAdjust(reason: StockAdjustReason): StockMovementKind {
  switch (reason) {
    case 'opening':
      return 'opening';
    case 'count':
    case 'damage':
    case 'received':
      return 'adjust';
    default: {
      const _exhaustive: never = reason;
      return assertNever(_exhaustive);
    }
  }
}

function writeMovement(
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
function seedOpeningIfNeeded(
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

async function itemHasMovement(
  tx: Transaction,
  db: Firestore,
  itemId: string
): Promise<boolean> {
  const snap = await tx.get(
    db.collection('stockMovements').where('itemId', '==', itemId).limit(1)
  );
  return !snap.empty;
}

function writeAudit(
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

function requireOwnerDoc(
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

function checkKeyReplay(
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

const COLLECTIONS_PAGE = 1000;

/** Walk one owner's money docs in document-id order without loading the history at once. */
async function* eachOwnerPage(
  db: Firestore,
  collectionName: 'payments' | 'creditNotes',
  uid: string
): AsyncGenerator<DocumentSnapshot[]> {
  let after: DocumentSnapshot | undefined;
  for (;;) {
    let query = db
      .collection(collectionName)
      .where('ownerId', '==', uid)
      .orderBy(FieldPath.documentId())
      .limit(COLLECTIONS_PAGE);
    if (after) query = query.startAfter(after);
    const page = await query.get();
    if (page.empty) return;
    yield page.docs;
    if (page.size < COLLECTIONS_PAGE) return;
    after = page.docs[page.size - 1];
  }
}

export function createAdminLedgerStore(db: Firestore): AdminLedgerStore {
  return {
    async createSale(uid, input): Promise<SaleResult> {
      const cleanName = input.customerName.trim().slice(0, 160);
      if (!cleanName || input.items.length === 0 || input.items.length > 50) {
        throw new LedgerError(
          'shonchoy/invalid-request',
          'Customer name and 1–50 line items are required.',
          400
        );
      }
      const retryKey = invoiceRequestKey(input.requestId);
      const keyRef = db.doc(`users/${uid}/invoiceKeys/${retryKey}`);
      const payloadHash = fingerprint({
        customerId: input.customerId ?? null,
        customerName: cleanName,
        customerPhone: (input.customerPhone || '').trim().slice(0, 40),
        customerEmail: (input.customerEmail || '').trim().toLowerCase().slice(0, 254),
        customerAddress: (input.customerAddress || '').trim().slice(0, 300),
        items: input.items.map((line) => ({
          itemId: line.itemId,
          quantity: Math.trunc(line.quantity),
        })),
        // VAT is server-owned (launch: always 0; body vatRate is ignored).
        vatRate: 0,
        paid: Boolean(input.paid),
        paymentMethod: input.paymentMethod ?? null,
        transactionId: input.transactionId
          ? normalizeTransactionId(input.transactionId)
          : null,
        expectedTotal:
          input.expectedTotal === undefined ? null : toPoisha(input.expectedTotal),
      });

      const requestedTotals = new Map<string, number>();
      for (const line of input.items) {
        const qty = Math.trunc(Number(line.quantity));
        if (!Number.isFinite(qty) || qty <= 0) {
          throw new LedgerError(
            'shonchoy/invalid-request',
            'Each line item requires a valid item and positive integer quantity.',
            400
          );
        }
        requestedTotals.set(line.itemId, (requestedTotals.get(line.itemId) || 0) + qty);
      }

      return db.runTransaction(async (tx) => {
        const marker = await tx.get(keyRef);
        const prior = checkKeyReplay(
          marker,
          payloadHash,
          'shonchoy/key-conflict',
          'This request id was already used for a different sale.'
        );
        if (prior.replay) {
          return {
            invoiceId: String(prior.data.invoiceId),
            invoiceNumber: String(prior.data.invoiceNumber || ''),
            replayed: true,
            total: Number(prior.data.total || 0),
            paid: Boolean(prior.data.paid),
          };
        }

        const profileSnap = await tx.get(db.doc(`users/${uid}`));
        const prefix = sanitizeInvoicePrefix(profileSnap.data()?.invoicePrefix);
        const counterRef = db.doc(`users/${uid}/counters/invoice`);
        const counterSnap = await tx.get(counterRef);

        const inventory = new Map<
          string,
          { id: string; quantity: number; name: string; sku: string; price: number }
        >();
        for (const [itemId, requested] of requestedTotals) {
          const snap = await tx.get(db.collection('items').doc(itemId));
          const data = requireOwnerDoc(snap, uid, 'Inventory item no longer exists.');
          if (data.archived === true) {
            throw new LedgerError(
              'shonchoy/item-archived',
              `Archived item ${data.name} cannot be sold.`,
              409
            );
          }
          const quantity = Math.trunc(Number(data.quantity));
          if (quantity < requested) {
            throw new LedgerError(
              'shonchoy/insufficient-stock',
              `Insufficient stock for ${data.name} (available: ${quantity}).`,
              409,
              { itemId, available: quantity, requested }
            );
          }
          inventory.set(itemId, {
            id: itemId,
            quantity,
            name: String(data.name || ''),
            sku: String(data.sku || ''),
            price: Number(data.price || 0),
          });
        }

        const customersSnap = await tx.get(
          db.collection('customers').where('ownerId', '==', uid)
        );
        const customers = customersSnap.docs
          .filter((docSnap) => docSnap.data().archived !== true)
          .map((docSnap) => customerFromSnap(docSnap.id, docSnap.data()));

        let matchedCustomer: Customer | undefined;
        try {
          matchedCustomer = resolveInvoiceCustomer(customers, {
            customerId: input.customerId,
            name: cleanName,
            phone: (input.customerPhone || '').trim(),
            email: (input.customerEmail || '').trim(),
          });
        } catch (error) {
          remapCustomerError(error);
        }

        const invoicesSnap = await tx.get(
          db.collection('invoices').where('ownerId', '==', uid)
        );
        const storedSequence = maxInvoiceSequence(
          invoicesSnap.docs.map((d) => String(d.data().invoiceNumber || ''))
        );

        const cleanPhone = (input.customerPhone || '').trim().slice(0, 40);
        const cleanEmail = (input.customerEmail || '').trim().toLowerCase().slice(0, 254);
        const cleanAddress = (input.customerAddress || '').trim().slice(0, 300);
        const nowIso = new Date().toISOString();

        const resolvedLines = input.items.map((line) => {
          const invItem = inventory.get(line.itemId)!;
          return {
            itemId: invItem.id,
            name: invItem.name,
            sku: invItem.sku,
            quantity: Math.trunc(Number(line.quantity)),
            price: invItem.price,
          };
        });
        const totals = computeInvoiceTotals(resolvedLines, 0);

        if (input.expectedTotal !== undefined) {
          if (
            !Number.isFinite(input.expectedTotal) ||
            input.expectedTotal <= 0 ||
            input.expectedTotal > 2_000_000_000 ||
            toPoisha(input.expectedTotal) !== totals.totalPoisha
          ) {
            throw new LedgerError(
              'shonchoy/quick-sale-total-changed',
              'Quick Sale total changed.',
              409
            );
          }
        }

        const counterValue = counterSnap.exists
          ? safeInt(Number(counterSnap.data()?.value), 0, INVOICE_SEQUENCE_MAX)
          : 0;
        let sequence = counterValue > 0 ? counterValue + 1 : storedSequence + 1;
        const numberTaken = (n: number) =>
          invoicesSnap.docs.some(
            (d) => d.data().invoiceNumber === `${prefix}-${INVOICE_SEQUENCE_BASE + n}`
          );
        if (numberTaken(sequence)) {
          sequence = Math.max(sequence, storedSequence) + 1;
          if (numberTaken(sequence)) {
            throw new LedgerError(
              'shonchoy/invalid-request',
              'Could not allocate a free invoice number. Please try again.',
              409
            );
          }
        }
        if (sequence > INVOICE_SEQUENCE_MAX) {
          throw new LedgerError(
            'shonchoy/invalid-request',
            'This shop has reached the invoice number limit.',
            409
          );
        }
        const invoiceNumber = `${prefix}-${INVOICE_SEQUENCE_BASE + sequence}`;
        const invoiceId = makeId('inv');
        const isPaid = Boolean(input.paid);
        const paymentMethod: PaymentMethod | '' = isPaid
          ? input.paymentMethod || 'cash'
          : '';

        // All remaining reads (payment key, movement seed) must finish before writes.
        let txnId = '';
        let paymentId = '';
        let payKeyRef: DocumentReference | null = null;
        if (isPaid && paymentMethod) {
          txnId = input.transactionId?.trim()
            ? normalizeTransactionId(input.transactionId)
            : `${paymentMethod.slice(0, 3).toUpperCase()}-${randomUUID()
                .slice(0, 8)
                .toUpperCase()}`;
          paymentId = makeId('pay');
          payKeyRef = db.doc(`users/${uid}/paymentKeys/${paymentTransactionKey(txnId)}`);
          const existingPayKey = await tx.get(payKeyRef);
          if (existingPayKey.exists) {
            throw new LedgerError(
              'shonchoy/payment-conflict',
              'A payment with this Transaction ID already exists.',
              409
            );
          }
        }

        const movementSeeded = new Map<string, boolean>();
        for (const itemId of requestedTotals.keys()) {
          movementSeeded.set(itemId, await itemHasMovement(tx, db, itemId));
        }

        for (const [itemId, requested] of requestedTotals) {
          const current = inventory.get(itemId)!;
          const nextQty = current.quantity - requested;
          seedOpeningIfNeeded(tx, db, {
            ownerId: uid,
            itemId,
            currentQuantity: current.quantity,
            hasMovement: Boolean(movementSeeded.get(itemId)),
          });
          tx.update(db.collection('items').doc(itemId), {
            quantity: nextQty,
            updatedAt: FieldValue.serverTimestamp(),
          });
          writeMovement(tx, db, {
            ownerId: uid,
            itemId,
            kind: 'sale',
            from: current.quantity,
            to: nextQty,
            ref: invoiceId,
            reason: 'sale',
          });
        }

        let resolvedCustomerId: string;
        let resolvedPhone = cleanPhone;
        let resolvedEmail = cleanEmail;
        let resolvedAddress = cleanAddress;

        if (matchedCustomer) {
          resolvedCustomerId = matchedCustomer.id;
          resolvedPhone = cleanPhone || matchedCustomer.phone;
          resolvedEmail = cleanEmail || (matchedCustomer.email || '');
          resolvedAddress = cleanAddress || matchedCustomer.currentAddress;

          const needsAddressUpdate =
            Boolean(cleanAddress) &&
            cleanAddress.toLowerCase() !==
              matchedCustomer.currentAddress.trim().toLowerCase();
          const needsPhoneUpdate = Boolean(cleanPhone) && !matchedCustomer.phone;
          const needsEmailUpdate =
            Boolean(cleanEmail) &&
            cleanEmail.toLowerCase() !== (matchedCustomer.email || '').trim().toLowerCase();

          if (needsAddressUpdate || needsPhoneUpdate || needsEmailUpdate) {
            const nextHistory = [...matchedCustomer.addressHistory];
            if (needsAddressUpdate) {
              nextHistory.push({
                address: cleanAddress,
                recordedAt: nowIso,
                note: 'Updated via invoice',
              });
            }
            tx.update(db.collection('customers').doc(matchedCustomer.id), {
              phone: resolvedPhone,
              email: resolvedEmail,
              currentAddress: resolvedAddress,
              addressHistory: nextHistory.slice(-50),
              updatedAt: FieldValue.serverTimestamp(),
            });
          }
        } else {
          resolvedCustomerId = makeId('cust');
          const history: CustomerAddressEntry[] = cleanAddress
            ? [
                {
                  address: cleanAddress,
                  recordedAt: nowIso,
                  note: 'Recorded on first invoice',
                },
              ]
            : [];
          tx.set(db.collection('customers').doc(resolvedCustomerId), {
            ownerId: uid,
            name: cleanName,
            phone: cleanPhone,
            email: cleanEmail,
            currentAddress: cleanAddress,
            addressHistory: history,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        tx.set(counterRef, { value: sequence, updatedAt: FieldValue.serverTimestamp() });
        const invoiceFields: Record<string, unknown> = {
          ownerId: uid,
          invoiceNumber,
          customerId: resolvedCustomerId,
          customerName: cleanName,
          customerPhone: resolvedPhone,
          customerAddress: resolvedAddress,
          items: resolvedLines,
          subtotal: totals.subtotal,
          vatRate: totals.vatRate,
          vat: totals.vat,
          total: totals.total,
          paid: isPaid,
          amountPaid: isPaid ? totals.total : 0,
          paymentMethod,
          cancelled: false,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        };
        if (isPaid && paymentMethod && paymentId) {
          invoiceFields.lastPaymentId = paymentId;
        }
        tx.set(db.collection('invoices').doc(invoiceId), invoiceFields);

        if (isPaid && paymentMethod && payKeyRef && paymentId) {
          tx.set(payKeyRef, {
            invoiceId,
            method: paymentMethod,
            amount: totals.total,
            paymentId,
            payloadHash: fingerprint({
              invoiceId,
              method: paymentMethod,
              amount: totals.totalPoisha,
              transactionId: txnId,
            }),
          });
          tx.set(db.collection('payments').doc(paymentId), {
            ownerId: uid,
            invoiceId,
            invoiceNumber,
            customerName: cleanName,
            method: paymentMethod,
            transactionId: txnId,
            amount: totals.total,
            status: 'completed',
            createdAt: FieldValue.serverTimestamp(),
          });
        }

        tx.set(keyRef, {
          invoiceId,
          invoiceNumber,
          total: totals.total,
          paid: isPaid,
          payloadHash,
        });

        writeAudit(tx, db, {
          ownerId: uid,
          action: 'sale',
          ref: invoiceId,
          summary: `Sale ${invoiceNumber} total ${totals.total}`,
        });

        return {
          invoiceId,
          invoiceNumber,
          replayed: false,
          total: totals.total,
          paid: isPaid,
        };
      });
    },

    async recordPayment(uid, input): Promise<PaymentResult> {
      const cleanTxn = normalizeTransactionId(input.transactionId);
      if (!cleanTxn) {
        throw new LedgerError('shonchoy/invalid-request', 'Transaction ID is required.', 400);
      }
      const amountPoisha = toPoisha(input.amount);
      if (amountPoisha <= 0) {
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
        const remaining = duePoisha(Number(invoice.total || 0), collectedTaka(invoice));
        if (amountPoisha > remaining) {
          throw new LedgerError(
            'shonchoy/payment-exceeds-due',
            `The payment is more than the ৳${fromPoisha(remaining).toFixed(2)} still due on this invoice.`,
            409,
            { due: fromPoisha(remaining) }
          );
        }
        const amountPaidPoisha = toPoisha(collectedTaka(invoice)) + amountPoisha;
        const amountPaid = fromPoisha(amountPaidPoisha);
        const paid = amountPaidPoisha >= toPoisha(Number(invoice.total || 0));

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
    },

    async cancelInvoice(uid, input): Promise<CancelResult> {
      const retryKey = invoiceRequestKey(input.requestId);
      const keyRef = db.doc(`users/${uid}/cancelKeys/${retryKey}`);
      const invoiceRef = db.collection('invoices').doc(input.invoiceId);
      const payloadHash = fingerprint({
        invoiceId: input.invoiceId,
        reason: (input.reason || '').trim().slice(0, 300),
        refundMethod: input.refundMethod ?? null,
      });

      return db.runTransaction(async (tx) => {
        const marker = await tx.get(keyRef);
        const prior = checkKeyReplay(
          marker,
          payloadHash,
          'shonchoy/key-conflict',
          'This cancel request id was already used for a different cancellation.'
        );
        if (prior.replay) {
          return {
            invoiceId: input.invoiceId,
            creditNoteId: String(prior.data.creditNoteId),
            creditNoteNumber: String(prior.data.creditNoteNumber),
            replayed: true,
          };
        }

        const snap = await tx.get(invoiceRef);
        const invoice = requireOwnerDoc(snap, uid, 'Invoice not found.');
        if (invoice.cancelled === true) {
          throw new LedgerError(
            'shonchoy/invoice-cancelled',
            'This invoice is already cancelled.',
            409
          );
        }

        const collected = collectedTaka(invoice);
        const collectedPoisha = toPoisha(collected);
        if (collectedPoisha > 0 && !input.refundMethod) {
          throw new LedgerError(
            'shonchoy/refund-method-required',
            'A refund method is required when money was collected on this invoice.',
            400
          );
        }

        const counterRef = db.doc(`users/${uid}/counters/creditNote`);
        const counterSnap = await tx.get(counterRef);
        const creditNotesSnap = await tx.get(
          db.collection('creditNotes').where('ownerId', '==', uid)
        );
        const storedSequence = maxCreditNoteSequence(
          creditNotesSnap.docs.map((d) => String(d.data().number || ''))
        );
        const counterValue = counterSnap.exists
          ? safeInt(Number(counterSnap.data()?.value), 0, INVOICE_SEQUENCE_MAX)
          : 0;
        let sequence = counterValue > 0 ? counterValue + 1 : storedSequence + 1;
        if (sequence > INVOICE_SEQUENCE_MAX) {
          throw new LedgerError(
            'shonchoy/invalid-request',
            'This shop has reached the credit note number limit.',
            409
          );
        }
        const creditNoteNumber = `CN-${CREDIT_NOTE_SEQUENCE_BASE + sequence}`;
        const creditNoteId = makeId('cn');

        const restoreByItem = new Map<string, number>();
        const lines = Array.isArray(invoice.items) ? invoice.items : [];
        for (const line of lines) {
          const itemId = String(line?.itemId || '');
          const qty = Math.trunc(Number(line?.quantity));
          if (!itemId || !Number.isFinite(qty) || qty <= 0) {
            throw new LedgerError(
              'shonchoy/invalid-request',
              'This invoice has an incomplete line, so stock cannot be restored safely.',
              409
            );
          }
          restoreByItem.set(itemId, (restoreByItem.get(itemId) || 0) + qty);
        }

        const inventory = new Map<string, number>();
        const movementSeeded = new Map<string, boolean>();
        for (const [itemId, restore] of restoreByItem) {
          const itemSnap = await tx.get(db.collection('items').doc(itemId));
          const item = requireOwnerDoc(
            itemSnap,
            uid,
            'An inventory item from this invoice is missing, so stock cannot be restored.'
          );
          const current = Math.trunc(Number(item.quantity));
          if (!Number.isFinite(current) || current < 0) {
            throw new LedgerError(
              'shonchoy/invalid-request',
              'Stock for a restored item is not a valid quantity.',
              409
            );
          }
          inventory.set(itemId, current);
          movementSeeded.set(itemId, await itemHasMovement(tx, db, itemId));
        }

        for (const [itemId, restore] of restoreByItem) {
          const from = inventory.get(itemId)!;
          const to = from + restore;
          seedOpeningIfNeeded(tx, db, {
            ownerId: uid,
            itemId,
            currentQuantity: from,
            hasMovement: Boolean(movementSeeded.get(itemId)),
          });
          tx.update(db.collection('items').doc(itemId), {
            quantity: to,
            updatedAt: FieldValue.serverTimestamp(),
          });
          writeMovement(tx, db, {
            ownerId: uid,
            itemId,
            kind: 'cancel',
            from,
            to,
            ref: creditNoteId,
            reason: 'cancel',
          });
        }

        tx.set(counterRef, { value: sequence, updatedAt: FieldValue.serverTimestamp() });
        tx.set(db.collection('creditNotes').doc(creditNoteId), {
          ownerId: uid,
          number: creditNoteNumber,
          invoiceId: input.invoiceId,
          invoiceNumber: invoice.invoiceNumber,
          customerName: invoice.customerName,
          total: Number(invoice.total || 0),
          collected,
          refundMethod: collectedPoisha > 0 ? input.refundMethod : null,
          reason: (input.reason || '').trim().slice(0, 300),
          lines,
          createdAt: FieldValue.serverTimestamp(),
        });
        tx.update(invoiceRef, {
          cancelled: true,
          cancelledAt: FieldValue.serverTimestamp(),
          creditNoteNumber,
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.set(keyRef, {
          invoiceId: input.invoiceId,
          creditNoteId,
          creditNoteNumber,
          payloadHash,
        });
        writeAudit(tx, db, {
          ownerId: uid,
          action: 'cancel',
          ref: creditNoteId,
          summary: `Cancel ${invoice.invoiceNumber} as ${creditNoteNumber}`,
        });

        return {
          invoiceId: input.invoiceId,
          creditNoteId,
          creditNoteNumber,
          replayed: false,
        };
      });
    },

    async adjustStock(uid, input): Promise<AdjustStockResult> {
      const retryKey = invoiceRequestKey(input.requestId);
      const keyRef = db.doc(`users/${uid}/stockKeys/${retryKey}`);
      const kind = movementKindForAdjust(input.reason);
      let payloadHash: string;
      switch (input.reason) {
        case 'damage':
        case 'received':
          payloadHash = fingerprint({
            itemId: input.itemId,
            reason: input.reason,
            delta: Math.trunc(input.delta),
          });
          break;
        case 'count':
        case 'opening':
          payloadHash = fingerprint({
            itemId: input.itemId,
            reason: input.reason,
            expectedFrom: Math.trunc(input.expectedFrom),
            quantity: Math.trunc(input.quantity),
          });
          break;
        default: {
          const _exhaustive: never = input;
          return assertNever(_exhaustive);
        }
      }

      return db.runTransaction(async (tx) => {
        const marker = await tx.get(keyRef);
        const prior = checkKeyReplay(
          marker,
          payloadHash,
          'shonchoy/key-conflict',
          'This stock request id was already used for a different adjustment.'
        );
        if (prior.replay) {
          return {
            itemId: input.itemId,
            from: Number(prior.data.from),
            to: Number(prior.data.to),
            replayed: true,
          };
        }

        const itemRef = db.collection('items').doc(input.itemId);
        const snap = await tx.get(itemRef);
        const item = requireOwnerDoc(snap, uid, 'Inventory item not found.');
        const from = Math.trunc(Number(item.quantity));
        if (!Number.isFinite(from) || from < 0) {
          throw new LedgerError(
            'shonchoy/invalid-request',
            'Stock for this item is not a valid quantity.',
            409
          );
        }

        let to: number;
        switch (input.reason) {
          case 'damage':
          case 'received': {
            const delta = Math.trunc(input.delta);
            if (input.reason === 'damage' && delta >= 0) {
              throw new LedgerError(
                'shonchoy/invalid-request',
                'Damage adjustments require a negative delta.',
                400
              );
            }
            if (input.reason === 'received' && delta <= 0) {
              throw new LedgerError(
                'shonchoy/invalid-request',
                'Received adjustments require a positive delta.',
                400
              );
            }
            to = from + delta;
            if (to < 0) {
              throw new LedgerError(
                'shonchoy/insufficient-stock',
                `Insufficient stock for adjustment (available: ${from}).`,
                409,
                { available: from, delta }
              );
            }
            break;
          }
          case 'count':
          case 'opening': {
            const expectedFrom = Math.trunc(input.expectedFrom);
            if (from !== expectedFrom) {
              throw new LedgerError(
                'shonchoy/stock-conflict',
                `Stock changed since this count (expected ${expectedFrom}, found ${from}).`,
                409,
                { expectedFrom, actual: from }
              );
            }
            to = safeInt(input.quantity, 0, 10_000_000);
            break;
          }
          default: {
            const _exhaustive: never = input;
            return assertNever(_exhaustive);
          }
        }

        const hasMovement = await itemHasMovement(tx, db, input.itemId);
        seedOpeningIfNeeded(tx, db, {
          ownerId: uid,
          itemId: input.itemId,
          currentQuantity: from,
          hasMovement,
        });
        tx.update(itemRef, {
          quantity: to,
          updatedAt: FieldValue.serverTimestamp(),
        });
        writeMovement(tx, db, {
          ownerId: uid,
          itemId: input.itemId,
          kind,
          from,
          to,
          ref: null,
          reason: input.reason,
        });
        tx.set(keyRef, { itemId: input.itemId, from, to, payloadHash });
        writeAudit(tx, db, {
          ownerId: uid,
          action: 'stock-adjust',
          ref: input.itemId,
          summary: `Stock ${input.reason} ${from}→${to}`,
        });
        return { itemId: input.itemId, from, to, replayed: false };
      });
    },

    async createItem(uid, input): Promise<CreateItemResult> {
      const cleanName = input.name.trim().slice(0, 160);
      const cleanSku = input.sku.trim().slice(0, 64).toUpperCase();
      const cleanCategory = ((input.category || 'General').trim() || 'General').slice(0, 80);
      const quantity = safeInt(input.quantity, 0, 10_000_000);
      const price = fromPoisha(toPoisha(input.price));
      const lowStockThreshold = safeInt(input.lowStockThreshold ?? 5, 1, 1_000_000);
      if (!cleanName || !cleanSku) {
        throw new LedgerError(
          'shonchoy/invalid-request',
          'Item name and SKU are required.',
          400
        );
      }
      const retryKey = invoiceRequestKey(input.requestId);
      const keyRef = db.doc(`users/${uid}/stockKeys/${retryKey}`);
      const payloadHash = fingerprint({
        name: cleanName,
        sku: cleanSku,
        category: cleanCategory,
        quantity,
        price: toPoisha(price),
        lowStockThreshold,
      });

      return db.runTransaction(async (tx) => {
        const marker = await tx.get(keyRef);
        const prior = checkKeyReplay(
          marker,
          payloadHash,
          'shonchoy/key-conflict',
          'This item request id was already used for a different create.'
        );
        if (prior.replay) {
          return { itemId: String(prior.data.itemId), replayed: true };
        }

        // Single-field owner query avoids a composite index deploy in B-1.
        const existing = await tx.get(db.collection('items').where('ownerId', '==', uid));
        if (
          existing.docs.some(
            (docSnap) => String(docSnap.data().sku || '').toUpperCase() === cleanSku
          )
        ) {
          throw new LedgerError(
            'shonchoy/sku-conflict',
            'An inventory item with this SKU already exists.',
            409
          );
        }

        const itemId = makeId('itm');
        const itemRef = db.collection('items').doc(itemId);
        tx.set(itemRef, {
          ownerId: uid,
          name: cleanName,
          sku: cleanSku,
          category: cleanCategory,
          quantity,
          price,
          lowStockThreshold,
          archived: false,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        writeMovement(tx, db, {
          ownerId: uid,
          itemId,
          kind: 'opening',
          from: 0,
          to: quantity,
          ref: null,
          reason: 'opening',
        });
        tx.set(keyRef, { itemId, payloadHash });
        writeAudit(tx, db, {
          ownerId: uid,
          action: 'item-create',
          ref: itemId,
          summary: `Create item ${cleanSku} qty ${quantity}`,
        });
        return { itemId, replayed: false };
      });
    },

    async archiveItem(uid, input): Promise<ArchiveResult> {
      return archiveEntity(db, {
        uid,
        collection: 'items',
        id: input.id,
        requestId: input.requestId,
        action: 'item-archive',
        summary: (id) => `Archive item ${id}`,
      });
    },

    async archiveCustomer(uid, input): Promise<ArchiveResult> {
      return archiveEntity(db, {
        uid,
        collection: 'customers',
        id: input.id,
        requestId: input.requestId,
        action: 'customer-archive',
        summary: (id) => `Archive customer ${id}`,
      });
    },

    async dayEnd(uid, day): Promise<DayEndLedger> {
      const { startIso, endIso } = dhakaDayRange(day);
      const start = Timestamp.fromDate(new Date(startIso));
      const end = Timestamp.fromDate(new Date(endIso));
      const dayScoped = (collectionName: string) =>
        db
          .collection(collectionName)
          .where('ownerId', '==', uid)
          .where('createdAt', '>=', start)
          .where('createdAt', '<', end)
          .get();
      const [invoices, payments, creditNotes] = await Promise.all([
        dayScoped('invoices'),
        dayScoped('payments'),
        dayScoped('creditNotes'),
      ]);
      return {
        invoices: invoices.docs.map((d) => invoiceFromRecord(d.id, d.data())),
        payments: payments.docs.map((d) => paymentFromRecord(d.id, d.data())),
        creditNotes: creditNotes.docs.map((d) =>
          creditNoteFromRecord(d.id, d.data())
        ),
      };
    },
    // All-time totals must not depend on the client's capped listener window.
    async collections(uid) {
      const collected: MethodCents = { cash: 0, bkash: 0, nagad: 0 };
      const refunded: MethodCents = { cash: 0, bkash: 0, nagad: 0 };
      const add = (into: MethodCents, addend: MethodCents) => {
        into.cash += addend.cash;
        into.bkash += addend.bkash;
        into.nagad += addend.nagad;
      };
      for await (const docs of eachOwnerPage(db, 'payments', uid)) {
        add(
          collected,
          toMethodCents(
            sumCollectedByMethod(
              docs.map((d) => paymentFromRecord(d.id, d.data() ?? {}))
            )
          )
        );
      }
      for await (const docs of eachOwnerPage(db, 'creditNotes', uid)) {
        add(
          refunded,
          toMethodCents(
            sumRefundedByMethod(
              docs.map((d) => creditNoteFromRecord(d.id, d.data() ?? {}))
            )
          )
        );
      }
      return collectionSummaryFromCents(collected, refunded);
    },
  };
}

async function archiveEntity(
  db: Firestore,
  input: {
    uid: string;
    collection: 'items' | 'customers';
    id: string;
    requestId: string;
    action: 'item-archive' | 'customer-archive';
    summary: (id: string) => string;
  }
): Promise<ArchiveResult> {
  const retryKey = invoiceRequestKey(input.requestId);
  const keyRef = db.doc(`users/${input.uid}/cancelKeys/${retryKey}`);
  const payloadHash = fingerprint({
    collection: input.collection,
    id: input.id,
    action: input.action,
  });
  const ref: DocumentReference = db.collection(input.collection).doc(input.id);

  return db.runTransaction(async (tx) => {
    const marker = await tx.get(keyRef);
    const prior = checkKeyReplay(
      marker,
      payloadHash,
      'shonchoy/key-conflict',
      'This archive request id was already used for a different archive.'
    );
    if (prior.replay) {
      return { id: input.id, replayed: true };
    }

    const snap = await tx.get(ref);
    const data = requireOwnerDoc(snap, input.uid, 'Record not found.');
    if (data.archived === true) {
      tx.set(keyRef, { id: input.id, payloadHash, alreadyArchived: true });
      return { id: input.id, replayed: true };
    }

    tx.update(ref, {
      archived: true,
      archivedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    tx.set(keyRef, { id: input.id, payloadHash });
    writeAudit(tx, db, {
      ownerId: input.uid,
      action: input.action,
      ref: input.id,
      summary: input.summary(input.id),
    });
    return { id: input.id, replayed: false };
  });
}
