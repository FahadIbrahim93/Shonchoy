import { createHash } from 'node:crypto';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const text = (max: number) => z.string().min(1).max(max);
const date = z.iso.datetime({ offset: true }).transform(value => Timestamp.fromDate(new Date(value)));
const method = z.enum(['cash', 'bkash', 'nagad']);
const amount = z.number().min(0).max(2_000_000_000);
const item = z.object({
  id, name: text(160), sku: text(64), category: text(80),
  quantity: z.int().min(0).max(10_000_000), price: amount.positive(),
  lowStockThreshold: z.int().min(1).max(1_000_000), updatedAt: date,
  archived: z.boolean().optional(),
});
const customer = z.object({
  id, name: text(160), phone: z.string().max(40), email: z.string().max(254).optional(),
  currentAddress: z.string().max(300), addressHistory: z.array(z.object({
    address: z.string().max(300), recordedAt: z.iso.datetime({ offset: true }), note: z.string().optional(),
  })).max(50), createdAt: date, updatedAt: date,
  archived: z.boolean().optional(),
});
const invoice = z.object({
  id, invoiceNumber: text(64), customerId: id, customerName: text(160),
  customerPhone: z.string().max(40).default(''), customerAddress: z.string().max(300).default(''),
  items: z.array(z.object({itemId: id, name: text(160), sku: text(64), quantity: z.int().positive(), price: amount})).min(1).max(50),
  subtotal: amount, vatRate: z.number().min(0).max(100), vat: amount, total: amount,
  paid: z.boolean(), amountPaid: amount.optional(), paymentMethod: z.union([method, z.literal('')]).default(''),
  cancelled: z.boolean().optional(),
  cancelledAt: date.optional(),
  creditNoteNumber: z.string().max(64).optional(),
  createdAt: date,
});
const payment = z.object({
  id, invoiceId: id, invoiceNumber: text(64), customerName: text(160), method,
  transactionId: text(64), amount: amount.positive(), status: z.enum(['completed', 'pending', 'failed']), createdAt: date,
  // An export may include the listener's unclassified-row marker. Do not let
  // Zod strip it and silently restore the row using fallback method/status.
  needsReview: z.literal(false).optional(),
});
const creditNote = z.object({
  id,
  number: text(64),
  invoiceId: id,
  invoiceNumber: text(64),
  customerName: text(160),
  total: amount,
  collected: amount,
  refundMethod: z.union([method, z.null()]).optional(),
  reason: z.string().max(300).optional(),
  createdAt: date,
});
const backup = z.object({
  // v1 backups omit version; v2 carries credit notes and opening movements.
  version: z.union([z.literal(1), z.literal(2)]).optional().default(1),
  businessProfile: z.object({ uid: id }), exportedAt: date, items: z.array(item),
  customers: z.array(customer), invoices: z.array(invoice), payments: z.array(payment),
  creditNotes: z.array(creditNote).optional().default([]),
});

export class RestoreConflict extends Error {}

export async function restoreLedger(db: Firestore, uid: string, raw: unknown) {
  const parsed = backup.safeParse(raw);
  if (!parsed.success) {
    if (parsed.error.issues.some(({ path }) => path[0] === 'payments' && path[2] === 'needsReview')) {
      throw new RestoreConflict('This backup contains payments that need review. No records were restored. Keep this file for review, and use a verified backup for a full restore.');
    }
    throw parsed.error;
  }
  const data = parsed.data;
  if (data.businessProfile.uid !== uid) throw new RestoreConflict('Choose a backup belonging to this shop.');
  const writes: { path: string; fields: Record<string, unknown> }[] = [];
  const add = (collection: string, row: {id: string}, extra: object = {}) => {
    const {id, ...fields} = row;
    writes.push({path: collection + '/' + id, fields: { ...fields, ...extra, ownerId: uid }});
  };
  for (const row of data.items) add('items', row, {createdAt: row.updatedAt});
  for (const row of data.customers) add('customers', row);
  for (const row of data.invoices) add('invoices', row, {updatedAt: row.createdAt});
  const invoices = new Set(data.invoices.map(row => row.id));
  for (const row of data.payments) {
    if (!invoices.has(row.invoiceId)) throw new RestoreConflict('A receipt refers to a missing invoice.');
    const { needsReview: _needsReview, ...paymentRecord } = row;
    add('payments', paymentRecord);
    if (row.status === 'completed') {
      const key = createHash('sha256').update(row.transactionId.trim().toUpperCase()).digest('hex');
      writes.push({path: `users/${uid}/paymentKeys/${key}`, fields: {
        invoiceId: row.invoiceId, amount: row.amount, method: row.method, paymentId: row.id,
      }});
    }
  }
  for (const row of data.creditNotes) {
    if (!invoices.has(row.invoiceId)) {
      throw new RestoreConflict('A credit note refers to a missing invoice.');
    }
    add('creditNotes', row);
  }

  // Export v2 does not carry stock movements or audit events. After restore,
  // movement history restarts from one deterministic opening movement per item.
  for (const row of data.items) {
    const movementId = createHash('sha256')
      .update(`restore-opening:${uid}:${row.id}`)
      .digest('hex')
      .slice(0, 32);
    writes.push({
      path: `stockMovements/mov-${movementId}`,
      fields: {
        ownerId: uid,
        itemId: row.id,
        kind: 'opening',
        from: 0,
        to: row.quantity,
        delta: row.quantity,
        ref: null,
        reason: 'opening',
        createdAt: data.exportedAt,
      },
    });
  }

  // Keep the shop's invoice counter ahead of the restored numbers so the next
  // sale cannot reuse one of them. It stays in the fingerprint, but is written
  // separately below: a deleted ledger can leave its counter behind (clients may
  // not delete it), so restore reuses that counter and never moves it back.
  const maxSequence = data.invoices.reduce((max, row) => {
    const match = /(\d+)$/.exec(row.invoiceNumber);
    const sequence = match ? Number(match[1]) - 1000 : 0;
    return Number.isFinite(sequence) && sequence > max ? sequence : max;
  }, 0);
  const counterPath = `users/${uid}/counters/invoice`;
  writes.push({
    path: counterPath,
    // Deterministic so an identical backup keeps the same restore fingerprint.
    fields: { value: maxSequence, updatedAt: data.exportedAt },
  });
  // Invoice retry keys (users/{uid}/invoiceKeys) are not restored: they are
  // hashes of client request ids that the export does not carry. A form retry
  // that spans a restore is therefore treated as a new sale.
  if (new Set(writes.map(w => w.path)).size !== writes.length)
    throw new RestoreConflict('The backup contains duplicate record or payment identifiers.');
  // Firestore allows at most 500 writes per transaction. Reject an oversized
  // backup before touching Firestore so the shop sees a clear 409 instead of
  // an opaque transaction failure after the read phase.
  const MAX_TRANSACTION_WRITES = 500;
  if (writes.length + 1 > MAX_TRANSACTION_WRITES) {
    throw new RestoreConflict(
      `This backup needs ${writes.length + 1} writes, above Firestore's ${MAX_TRANSACTION_WRITES}-write transaction limit. Split the export or contact support before restoring.`
    );
  }
  // Only the verified owner's empty ledger may be populated. Retrying after a
  // lost response uses the receipt from the same transaction.
  const fingerprint = createHash('sha256').update(JSON.stringify(writes)).digest('hex');
  const receipt = db.doc(`users/${uid}/restores/${fingerprint}`);
  return db.runTransaction(async tx => {
    if ((await tx.get(receipt)).exists) return { restored: false };
    for (const collection of ['items', 'customers', 'invoices', 'payments', 'creditNotes']) {
      const records = await tx.get(db.collection(collection).where('ownerId', '==', uid).limit(1));
      if (!records.empty) throw new RestoreConflict('Full restore requires an empty shop ledger.');
    }
    // A ledger deletion can leave immutable retry keys. Reuse identical keys
    // and abort before writing if an existing key represents a different receipt.
    const keyWrites = writes.filter(write => write.path.includes('/paymentKeys/'));
    const existingKeys = new Set<string>();
    if (keyWrites.length) {
      const snapshots = await tx.getAll(...keyWrites.map(write => db.doc(write.path)));
      for (const [index, snap] of snapshots.entries()) {
        if (!snap.exists) continue;
        const write = keyWrites[index];
        if (Object.entries(write.fields).some(([field, value]) => snap.get(field) !== value)) {
          throw new RestoreConflict('A payment retry key conflicts with this backup.');
        }
        existingKeys.add(write.path);
      }
    }
    const counterRef = db.doc(counterPath);
    const leftover = await tx.get(counterRef);
    for (const write of writes) {
      if (existingKeys.has(write.path) || write.path === counterPath) continue;
      tx.create(db.doc(write.path), write.fields);
    }
    const leftoverValue = Number(leftover.get('value'));
    const counter = writes.find(write => write.path === counterPath)!.fields;
    if (!leftover.exists) {
      tx.create(counterRef, counter);
    } else if (!(Number.isInteger(leftoverValue) && leftoverValue >= Number(counter.value))) {
      tx.set(counterRef, counter);
    }
    tx.create(receipt, {restoredAt: Timestamp.now()});
    return { restored: true };
  });
}
