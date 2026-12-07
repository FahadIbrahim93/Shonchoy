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
  paid: z.boolean(), amountPaid: amount.optional(), paymentMethod: z.union([method, z.literal('')]).default(''), createdAt: date,
  // v2: a cancelled invoice carries its credit note's id and number.
  cancelled: z.boolean().optional(), cancelledAt: date.optional(),
  creditNoteId: id.optional(), creditNoteNumber: text(64).optional(),
});
const line = z.object({itemId: id, name: text(160), sku: text(64), quantity: z.int().positive(), price: amount});
const creditNote = z.object({
  id, number: z.string().regex(/^CN-\d{4,}$/), invoiceId: id, invoiceNumber: text(64),
  customerId: z.string().max(128).optional(), customerName: z.string().max(160).optional(),
  reason: z.string().max(300).default(''), lines: z.array(line).max(50).optional(),
  subtotal: amount.optional(), vat: amount.optional(), total: amount, collected: amount,
  refundMethod: z.union([method, z.literal('')]).default(''), createdAt: date,
});
const payment = z.object({
  id, invoiceId: id, invoiceNumber: text(64), customerName: text(160), method,
  transactionId: text(64), amount: amount.positive(), status: z.enum(['completed', 'pending', 'failed']), createdAt: date,
  // An export may include the listener's unclassified-row marker. Do not let
  // Zod strip it and silently restore the row using fallback method/status.
  needsReview: z.literal(false).optional(),
});
// v1 exports (before ledger PR B-2) have no schemaVersion and no credit notes.
// v2 adds credit notes, cancelled/archived flags and the credit-note counter.
const backup = z.object({
  schemaVersion: z.union([z.literal(1), z.literal(2)]).optional(),
  businessProfile: z.object({ uid: id }), exportedAt: date, items: z.array(item),
  customers: z.array(customer), invoices: z.array(invoice), payments: z.array(payment),
  creditNotes: z.array(creditNote).max(100_000).default([]),
  counters: z.object({ creditNote: z.int().min(0).max(1_000_000_000).optional() }).optional(),
});

const sequenceOf = (value: string) => {
  const match = /(\d+)$/.exec(value);
  const sequence = match ? Number(match[1]) - 1000 : 0;
  return Number.isFinite(sequence) && sequence > 0 ? sequence : 0;
};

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
  const strip = <T extends object>(row: T) =>
    Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined)) as T;
  for (const row of data.items) {
    const { archived, ...rest } = row;
    add('items', rest as typeof row, { createdAt: row.updatedAt, ...(archived ? { archived: true, archivedAt: data.exportedAt } : {}) });
  }
  for (const row of data.customers) {
    const { archived, ...rest } = row;
    add('customers', strip(rest) as typeof row, archived ? { archived: true, archivedAt: data.exportedAt } : {});
  }
  // A cancelled invoice and its credit note must point at each other.
  const notesById = new Map(data.creditNotes.map(note => [note.id, note]));
  for (const row of data.invoices) {
    if (row.cancelled === true) {
      const note = row.creditNoteId ? notesById.get(row.creditNoteId) : undefined;
      if (!note || note.invoiceId !== row.id) throw new RestoreConflict('A cancelled invoice is missing its credit note.');
    }
  }
  const byInvoice = new Map(data.invoices.map(row => [row.id, row]));
  for (const note of data.creditNotes) {
    const target = byInvoice.get(note.invoiceId);
    if (!target || target.cancelled !== true || target.creditNoteId !== note.id) {
      throw new RestoreConflict('A credit note refers to an invoice that is not cancelled.');
    }
  }
  for (const row of data.invoices) add('invoices', strip(row), {updatedAt: row.createdAt});
  for (const note of data.creditNotes) {
    add('creditNotes', strip({ ...note, customerId: note.customerId || byInvoice.get(note.invoiceId)!.customerId,
      customerName: note.customerName || byInvoice.get(note.invoiceId)!.customerName, skippedRestock: [] }));
  }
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
  // Keep the shop's invoice counter ahead of the restored numbers so the next
  // sale cannot reuse one of them. It stays in the fingerprint, but is written
  // separately below: a deleted ledger can leave its counter behind (clients may
  // not delete it), so restore reuses that counter and never moves it back.
  const maxSequence = data.invoices.reduce((max, row) => Math.max(max, sequenceOf(row.invoiceNumber)), 0);
  const counterPath = `users/${uid}/counters/invoice`;
  writes.push({
    path: counterPath,
    // Deterministic so an identical backup keeps the same restore fingerprint.
    fields: { value: maxSequence, updatedAt: data.exportedAt },
  });
  // The credit-note counter, from the export (v2) or the highest CN number.
  const maxNote = Math.max(
    data.counters?.creditNote ?? 0,
    data.creditNotes.reduce((max, note) => Math.max(max, sequenceOf(note.number)), 0)
  );
  const noteCounterPath = `users/${uid}/counters/creditNote`;
  if (maxNote > 0) writes.push({ path: noteCounterPath, fields: { value: maxNote, updatedAt: data.exportedAt } });
  const counterPaths = new Set([counterPath, noteCounterPath]);
  // Invoice retry keys (users/{uid}/invoiceKeys) are not restored: they are
  // hashes of client request ids that the export does not carry. A form retry
  // that spans a restore is therefore treated as a new sale.
  if (new Set(writes.map(w => w.path)).size !== writes.length)
    throw new RestoreConflict('The backup contains duplicate record or payment identifiers.');
  // Only the verified owner's empty ledger may be populated. Retrying after a
  // lost response uses the receipt from the same transaction.
  const fingerprint = createHash('sha256').update(JSON.stringify(writes)).digest('hex');
  const receipt = db.doc(`users/${uid}/restores/${fingerprint}`);
  // Stock history restarts at the restore (B2-9): one `opening` movement per
  // item (0 -> restored quantity) heads its chain. Ids derive from the
  // fingerprint, so a repeated restore writes nothing new.
  for (const row of data.items) {
    const movementId = 'rst_' + createHash('sha256').update(fingerprint + '/' + row.id).digest('hex').slice(0, 40);
    writes.push({ path: `stockMovements/${movementId}`, fields: {
      ownerId: uid, itemId: row.id, sku: row.sku, kind: 'opening', from: 0, to: row.quantity, delta: row.quantity,
      ref: null, reason: 'restore', seq: 1, prev: null, createdAt: data.exportedAt,
    }});
    const itemWrite = writes.find(write => write.path === 'items/' + row.id)!;
    itemWrite.fields.lastMovementId = movementId;
    itemWrite.fields.movementSeq = 1;
  }
  writes.push({ path: `auditEvents/rst_${fingerprint.slice(0, 40)}`, fields: {
    ownerId: uid, action: 'restore', ref: fingerprint.slice(0, 16),
    summary: {
      schemaVersion: data.schemaVersion ?? 1, items: data.items.length, customers: data.customers.length,
      invoices: data.invoices.length, payments: data.payments.length, creditNotes: data.creditNotes.length,
    },
    createdAt: Timestamp.now(),
  }});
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
    // A counter left behind is reused and never moved back.
    const counterWrites = writes.filter(write => counterPaths.has(write.path));
    const leftovers = await Promise.all(counterWrites.map(write => tx.get(db.doc(write.path))));
    for (const write of writes) {
      if (existingKeys.has(write.path) || counterPaths.has(write.path)) continue;
      tx.create(db.doc(write.path), write.fields);
    }
    for (const [index, write] of counterWrites.entries()) {
      const leftover = leftovers[index];
      const leftoverValue = Number(leftover.get('value'));
      if (!leftover.exists) {
        tx.create(db.doc(write.path), write.fields);
      } else if (!(Number.isInteger(leftoverValue) && leftoverValue >= Number(write.fields.value))) {
        tx.set(db.doc(write.path), write.fields);
      }
    }
    tx.create(receipt, {restoredAt: Timestamp.now()});
    return { restored: true };
  });
}
