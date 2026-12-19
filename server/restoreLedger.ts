import { createHash } from 'node:crypto';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { computeInvoiceTotals } from '../domain/invoiceMath.ts';
import { fromPoisha, toPoisha } from '../domain/money.ts';
import { z } from 'zod';

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const text = (max: number) => z.string().min(1).max(max);
const date = z.iso.datetime({ offset: true }).transform(value => Timestamp.fromDate(new Date(value)));
const method = z.enum(['cash', 'bkash', 'nagad']);
const amount = z.number().min(0).max(2_000_000_000);
const invoiceLine = z.object({
  itemId: id, name: text(160), sku: text(64), quantity: z.int().positive().max(10_000_000), price: amount.positive(),
});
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
  items: z.array(invoiceLine).min(1).max(50),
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
  lines: z.array(invoiceLine).min(1).max(50).optional(),
  createdAt: date,
});
const backup = z.object({
  // v1 backups omit version; v2 carries credit notes and opening movements.
  version: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional().default(1),
  // Version 3 exports read the whole ledger from the server and say so.
  complete: z.boolean().optional(),
  // Optional so older backups still parse; checked against the rows when present.
  summary: z.object({
    itemsCount: z.int().min(0).optional(),
    customersCount: z.int().min(0).optional(),
    invoicesCount: z.int().min(0).optional(),
    paymentsCount: z.int().min(0).optional(),
    creditNotesCount: z.int().min(0).optional(),
  }).optional(),
  businessProfile: z.object({ uid: id }), exportedAt: date, items: z.array(item),
  customers: z.array(customer), invoices: z.array(invoice), payments: z.array(payment),
  creditNotes: z.array(creditNote).optional().default([]),
});

export class RestoreConflict extends Error {}

/**
 * Live listener windows in services/firestoreStore.ts. Older Account-screen
 * backups were built from that window, and their summary counted the same
 * window, so a truncated file looks internally consistent. Without the
 * version 3 complete marker, a windowed collection at or above its window
 * size may be truncated and is refused.
 */
export const LEGACY_INVOICE_WINDOW = 400;
export const LEGACY_HISTORY_WINDOW = 400;

const SUMMARY_COLLECTIONS = [
  ['itemsCount', 'items'],
  ['customersCount', 'customers'],
  ['invoicesCount', 'invoices'],
  ['paymentsCount', 'payments'],
  ['creditNotesCount', 'creditNotes'],
] as const;

function assertBackupComplete(data: ParsedBackup): void {
  const marked = data.version === 3 && data.complete === true;
  if (data.version === 3 && !marked) {
    throw new RestoreConflict('This backup is not marked as a complete export. No records were restored. Download a new full backup from the Account screen.');
  }
  if (data.complete === true && data.version !== 3) {
    throw new RestoreConflict('This backup claims to be complete but is not a full-export file. No records were restored.');
  }
  if (marked && !data.summary) {
    throw new RestoreConflict('This full backup is missing its summary counts. No records were restored.');
  }
  if (data.summary) {
    for (const [key, name] of SUMMARY_COLLECTIONS) {
      const expected = data.summary[key];
      if (expected !== undefined && expected !== data[name].length) {
        throw new RestoreConflict(`This backup is incomplete: its summary lists ${expected} ${name} but the file contains ${data[name].length}. No records were restored.`);
      }
    }
    if (marked) {
      for (const [key, name] of SUMMARY_COLLECTIONS) {
        if (data.summary[key] === undefined) {
          throw new RestoreConflict(`This full backup is missing its ${name} count. No records were restored.`);
        }
      }
    }
  }
  if (marked) return;
  // Legacy backups (v1/v2) came from the listener window. The invoice list
  // merged the latest 400 with up to 200 older open invoices.
  const invoiceWindowReached = data.invoices.length >= LEGACY_INVOICE_WINDOW;
  if (
    invoiceWindowReached ||
    data.payments.length >= LEGACY_HISTORY_WINDOW ||
    data.creditNotes.length >= LEGACY_HISTORY_WINDOW
  ) {
    throw new RestoreConflict(
      'This older backup may be missing older records, because it was made from the recent history shown on screen. No records were restored. Download a new full backup from the Account screen.'
    );
  }
}

type ParsedBackup = z.infer<typeof backup>;

function assertUnique(values: string[], label: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    const key = value.trim().toUpperCase();
    if (!key || seen.has(key)) {
      throw new RestoreConflict(`The backup contains a duplicate or empty ${label}.`);
    }
    seen.add(key);
  }
}

function sameLines(
  left: Array<z.infer<typeof invoiceLine>>,
  right: Array<z.infer<typeof invoiceLine>>
): boolean {
  return left.length === right.length && left.every((line, index) => {
    const other = right[index];
    return line.itemId === other.itemId &&
      line.name === other.name &&
      line.sku === other.sku &&
      line.quantity === other.quantity &&
      toPoisha(line.price) === toPoisha(other.price);
  });
}

/** Validate all financial and cross-record relationships before any Firestore access. */
function validateBackupIntegrity(data: ParsedBackup): void {
  assertUnique(data.items.map((row) => row.id), 'item ids');
  assertUnique(data.customers.map((row) => row.id), 'customer ids');
  assertUnique(data.invoices.map((row) => row.id), 'invoice ids');
  assertUnique(data.invoices.map((row) => row.invoiceNumber), 'invoice numbers');
  assertUnique(data.payments.map((row) => row.id), 'payment ids');
  assertUnique(data.creditNotes.map((row) => row.id), 'credit-note ids');
  assertUnique(data.creditNotes.map((row) => row.number), 'credit-note numbers');

  const itemIds = new Set(data.items.map((row) => row.id));
  const customerIds = new Set(data.customers.map((row) => row.id));
  const invoiceById = new Map(data.invoices.map((row) => [row.id, row]));
  const completedByInvoice = new Map<string, number>();
  const paymentHistoryByInvoice = new Set<string>();

  for (const payment of data.payments) {
    const invoice = invoiceById.get(payment.invoiceId);
    if (!invoice) throw new RestoreConflict('A receipt refers to a missing invoice.');
    if (payment.invoiceNumber !== invoice.invoiceNumber || payment.customerName !== invoice.customerName) {
      throw new RestoreConflict(`A receipt does not match invoice ${invoice.invoiceNumber}.`);
    }
    paymentHistoryByInvoice.add(payment.invoiceId);
    if (payment.status === 'completed') {
      completedByInvoice.set(
        payment.invoiceId,
        (completedByInvoice.get(payment.invoiceId) || 0) + toPoisha(payment.amount)
      );
    }
  }

  const collectedByInvoice = new Map<string, number>();
  for (const invoice of data.invoices) {
    if (!customerIds.has(invoice.customerId)) {
      throw new RestoreConflict(`Invoice ${invoice.invoiceNumber} refers to a missing customer.`);
    }
    for (const line of invoice.items) {
      if (!itemIds.has(line.itemId)) {
        throw new RestoreConflict(`Invoice ${invoice.invoiceNumber} refers to a missing inventory item.`);
      }
    }

    const totals = computeInvoiceTotals(invoice.items, invoice.vatRate);
    if (
      toPoisha(invoice.subtotal) !== totals.subtotalPoisha ||
      toPoisha(invoice.vat) !== totals.vatPoisha ||
      toPoisha(invoice.total) !== totals.totalPoisha
    ) {
      throw new RestoreConflict(`Invoice ${invoice.invoiceNumber} totals do not match its line items.`);
    }

    const receiptSum = completedByInvoice.get(invoice.id) || 0;
    const hasPaymentHistory = paymentHistoryByInvoice.has(invoice.id);
    const collected = invoice.amountPaid === undefined
      ? (hasPaymentHistory ? receiptSum : invoice.paid ? totals.totalPoisha : 0)
      : toPoisha(invoice.amountPaid);
    if (receiptSum > collected) {
      throw new RestoreConflict(`Invoice ${invoice.invoiceNumber} completed receipts exceed its recorded collected amount.`);
    }
    if (collected < 0 || collected > totals.totalPoisha) {
      throw new RestoreConflict(`Invoice ${invoice.invoiceNumber} has an invalid collected amount.`);
    }
    if (invoice.paid !== (collected === totals.totalPoisha)) {
      throw new RestoreConflict(`Invoice ${invoice.invoiceNumber} paid status does not match its receipts.`);
    }
    // Legacy invoices may omit amountPaid. Derive it only from completed,
    // validated payment records; never synthesize a payment or trust the UI flag.
    invoice.amountPaid = fromPoisha(collected);
    collectedByInvoice.set(invoice.id, collected);
  }

  const creditNoteByInvoice = new Map<string, (typeof data.creditNotes)[number]>();
  for (const note of data.creditNotes) {
    const invoice = invoiceById.get(note.invoiceId);
    if (!invoice) throw new RestoreConflict('A credit note refers to a missing invoice.');
    if (
      invoice.cancelled !== true ||
      invoice.creditNoteNumber !== note.number ||
      note.invoiceNumber !== invoice.invoiceNumber ||
      note.customerName !== invoice.customerName
    ) {
      throw new RestoreConflict(`Credit note ${note.number} does not match its cancelled invoice.`);
    }
    if (creditNoteByInvoice.has(note.invoiceId)) {
      throw new RestoreConflict(`Invoice ${invoice.invoiceNumber} has multiple credit notes.`);
    }
    const collected = collectedByInvoice.get(invoice.id) || 0;
    if (toPoisha(note.total) !== toPoisha(invoice.total) || toPoisha(note.collected) !== collected) {
      throw new RestoreConflict(`Credit note ${note.number} amounts do not match its invoice.`);
    }
    if (collected > 0 && !note.refundMethod) {
      throw new RestoreConflict(`Credit note ${note.number} is missing its refund method.`);
    }
    if (note.lines && !sameLines(note.lines, invoice.items)) {
      throw new RestoreConflict(`Credit note ${note.number} lines do not match its invoice.`);
    }
    // Older v2 exports did not carry line snapshots through the client model.
    // Reconstruct from the immutable invoice snapshot rather than dropping them.
    note.lines = invoice.items.map((line) => ({ ...line }));
    creditNoteByInvoice.set(note.invoiceId, note);
  }

  for (const invoice of data.invoices) {
    if ((invoice.cancelled === true || invoice.creditNoteNumber) && !creditNoteByInvoice.has(invoice.id)) {
      throw new RestoreConflict(`Cancelled invoice ${invoice.invoiceNumber} is missing its credit note.`);
    }
  }
}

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
  assertBackupComplete(data);
  validateBackupIntegrity(data);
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
