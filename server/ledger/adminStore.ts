import {
  FieldPath,
  FieldValue,
  Timestamp,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
} from 'firebase-admin/firestore';
import { fromPoisha, toPoisha } from '../../domain/money.ts';
import { invoiceRequestKey } from '../../domain/ledgerKeys.ts';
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
import { LedgerError } from './errors.ts';
import {
  checkKeyReplay,
  requireOwnerDoc,
  writeAudit,
  writeMovement,
} from './txHelpers.ts';
import { createSale } from './sale.ts';
import { recordPayment } from './payment.ts';
import { cancelInvoice } from './cancel.ts';
import { adjustStock } from './stock.ts';
import { fingerprint, makeId, safeInt } from './recordHelpers.ts';
import type {
  AdminLedgerStore,
  ArchiveResult,
  CreateItemResult,
  DayEndLedger,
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
    recordPayment: (uid, input) => recordPayment(db, uid, input),
    cancelInvoice: (uid, input) => cancelInvoice(db, uid, input),
    adjustStock: (uid, input) => adjustStock(db, uid, input),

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
