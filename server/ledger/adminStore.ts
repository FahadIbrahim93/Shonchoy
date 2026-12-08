import {
  FieldPath,
  FieldValue,
  Timestamp,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
} from 'firebase-admin/firestore';
import { collectedTaka, duePoisha } from '../../domain/invoiceMath.ts';
import { fromPoisha, toPoisha } from '../../domain/money.ts';
import {
  invoiceRequestKey,
  normalizeTransactionId,
  paymentTransactionKey,
} from '../../domain/ledgerKeys.ts';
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
import { LedgerError, assertNever } from './errors.ts';
import {
  checkKeyReplay,
  itemHasMovement,
  requireOwnerDoc,
  seedOpeningIfNeeded,
  writeAudit,
  writeMovement,
} from './txHelpers.ts';
import { createSale } from './sale.ts';
import {
  CREDIT_NOTE_SEQUENCE_BASE,
  INVOICE_SEQUENCE_MAX,
  fingerprint,
  makeId,
  maxCreditNoteSequence,
  movementKindForAdjust,
  safeInt,
} from './recordHelpers.ts';
import type {
  AdjustStockResult,
  AdminLedgerStore,
  ArchiveResult,
  CancelResult,
  CreateItemResult,
  DayEndLedger,
  PaymentResult,
} from './types.ts';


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
    createSale: (uid, input) => createSale(db, uid, input),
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
        const sequence = counterValue > 0 ? counterValue + 1 : storedSequence + 1;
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
        for (const itemId of restoreByItem.keys()) {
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
