import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { fromPoisha } from '../../domain/money.ts';
import { invoiceRequestKey } from '../../domain/ledgerKeys.ts';
import {
  CREDIT_NOTE_SEQUENCE_BASE,
  INVOICE_SEQUENCE_MAX,
  fingerprint,
  makeId,
  maxCreditNoteSequence,
  safeInt,
} from './recordHelpers.ts';
import { LedgerError } from './errors.ts';
import {
  checkKeyReplay,
  itemHasMovement,
  requireOwnerDoc,
  seedOpeningIfNeeded,
  writeAudit,
  writeMovement,
  validatePersistedInvoiceState,
} from './txHelpers.ts';
import type { CancelInput, CancelResult } from './types.ts';

export async function cancelInvoice(
  db: Firestore,
  uid: string,
  input: CancelInput
): Promise<CancelResult> {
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

    const financial = await validatePersistedInvoiceState(tx, db, uid, input.invoiceId, invoice);
    const collectedPoisha = financial.collectedPoisha;
    const collected = fromPoisha(collectedPoisha);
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
    const sequence = Math.max(counterValue, storedSequence) + 1;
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
    const lines = financial.lines;
    for (const line of lines) {
      const itemId = line.itemId;
      const qty = line.quantity;
      const restored = (restoreByItem.get(itemId) || 0) + qty;
      if (!Number.isSafeInteger(restored) || restored > 10_000_000) {
        throw new LedgerError(
          'shonchoy/invalid-invoice-state',
          'This invoice would restore an unsupported stock quantity.',
          409
        );
      }
      restoreByItem.set(itemId, restored);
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
      const current = item.quantity;
      if (
        typeof current !== 'number' ||
        !Number.isSafeInteger(current) ||
        current < 0 ||
        current > 10_000_000 ||
        current + restoreByItem.get(itemId)! > 10_000_000
      ) {
        throw new LedgerError(
          'shonchoy/invalid-invoice-state',
          'Stock for a restored item is outside supported quantity limits.',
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
      total: fromPoisha(financial.totalPoisha),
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
      amountPaid: collected,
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
}
