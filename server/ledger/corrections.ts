import { collectedPoisha } from '../../domain/invoiceMath.ts';
import { formatCreditNoteNumber, INVOICE_SEQUENCE_MAX, maxInvoiceSequence } from '../../domain/invoiceNumber.ts';
import { fromPoisha, toPoisha } from '../../domain/money.ts';
import type { PaymentMethod } from '../../types.ts';
import { LedgerError } from './errors.ts';
import type { Doc, LedgerStore } from './port.ts';
import {
  archiveRequest, cancelRequest, itemCreateRequest, stockAdjustmentRequest,
  type ArchiveRequest, type CancelRequest, type ItemCreateRequest, type StockAdjustmentRequest,
} from './schemas.ts';
import { asMethod, audit, fingerprint, moveStock, owned, parse, readKey, readStock, type StockHead } from './shared.ts';

// ---------------------------------------------------------------- cancellations

export interface CreditNote {
  id: string;
  number: string;
  invoiceId: string;
  invoiceNumber: string;
  total: number;
  collected: number;
  refundMethod: PaymentMethod | '';
  reason: string;
  skippedRestock: { itemId: string; sku: string; quantity: number }[];
}

/**
 * Cancels an invoice with a numbered credit note (CN-1001, CN-1002, ...).
 * Nothing is deleted: the invoice is marked cancelled, its stock returns
 * (archived items too), its dues fall to zero, every receipt is kept, and any
 * money already collected is recorded as a refund in the chosen method.
 * A line whose item no longer exists (deleted by the old browser path) is not
 * restocked; it is listed in the credit note and the audit event instead.
 */
export async function cancelInvoice(store: LedgerStore, uid: string, input: unknown): Promise<CreditNote> {
  const body: CancelRequest = parse(cancelRequest, input);
  const print = fingerprint(body as unknown as Doc);
  return store.runTransaction(async (tx) => {
    const key = await readKey(tx, uid, 'cancelKeys', body.requestId, print);
    if (key.prior) {
      const id = String(key.prior.creditNoteId || '');
      const prior = await owned(tx, `creditNotes/${id}`, uid, 'Credit note');
      return creditNoteFromDoc(id, prior);
    }
    const invoice = await owned(tx, `invoices/${body.invoiceId}`, uid, 'Invoice');
    if (invoice.cancelled === true) {
      throw new LedgerError('shonchoy/invoice-cancelled', `This invoice is already cancelled (${String(invoice.creditNoteNumber || '')}).`);
    }
    const total = toPoisha(Number(invoice.total));
    const collected = collectedPoisha({
      total: Number(invoice.total),
      amountPaid: typeof invoice.amountPaid === 'number' ? invoice.amountPaid : undefined,
      paid: Boolean(invoice.paid),
    });
    if (collected > 0 && !body.refundMethod) {
      throw new LedgerError('shonchoy/refund-method-required', 'Choose how the collected money is refunded.', {
        refund: fromPoisha(collected),
      });
    }

    const lines = Array.isArray(invoice.items) ? (invoice.items as Doc[]) : [];
    const returned = new Map<string, { quantity: number; sku: string }>();
    for (const line of lines) {
      const itemId = String(line.itemId || '');
      const qty = Math.trunc(Number(line.quantity || 0));
      if (!itemId || qty <= 0) continue;
      const prior = returned.get(itemId);
      returned.set(itemId, { quantity: (prior?.quantity || 0) + qty, sku: String(line.sku || prior?.sku || '') });
    }
    const shelf = new Map<string, StockHead>();
    const skippedRestock: CreditNote['skippedRestock'] = [];
    for (const [itemId, line] of returned) {
      const head = await readStock(tx, uid, itemId);
      if (head) shelf.set(itemId, head);
      else skippedRestock.push({ itemId, sku: line.sku, quantity: line.quantity });
    }

    // CN counter: seeded from the highest stored CN number when missing, never
    // moved backwards. The first credit note of a shop is CN-1001.
    const counterPath = `users/${uid}/counters/creditNote`;
    const stored = Number((await tx.get(counterPath)).data()?.value || 0);
    let sequence = Number.isInteger(stored) && stored > 0
      ? stored + 1
      : maxInvoiceSequence((await tx.query('creditNotes', [['ownerId', uid]])).map((row) => String(row.data()?.number || ''))) + 1;
    if ((await tx.query('creditNotes', [['ownerId', uid], ['number', formatCreditNoteNumber(sequence)]], 1)).length) {
      sequence = Math.max(sequence,
        maxInvoiceSequence((await tx.query('creditNotes', [['ownerId', uid]])).map((row) => String(row.data()?.number || '')))) + 1;
    }
    if (sequence > INVOICE_SEQUENCE_MAX) {
      throw new LedgerError('shonchoy/invoice-number-exhausted', 'This shop has reached the credit note number limit.');
    }

    const id = store.newId('cn');
    const number = formatCreditNoteNumber(sequence);
    const time = store.serverTime();
    for (const [itemId, head] of shelf) {
      moveStock(store, tx, uid, head, head.quantity + returned.get(itemId)!.quantity, 'cancel', id);
    }
    const refundMethod: PaymentMethod | '' = collected > 0 ? body.refundMethod! : '';
    const note = {
      ownerId: uid, number, invoiceId: body.invoiceId, invoiceNumber: String(invoice.invoiceNumber || ''),
      customerId: String(invoice.customerId || ''), customerName: String(invoice.customerName || ''),
      reason: body.reason, lines,
      subtotal: Number(invoice.subtotal || 0), vat: Number(invoice.vat || 0), total: fromPoisha(total),
      collected: fromPoisha(collected), refundMethod, skippedRestock, createdAt: time,
    };
    tx.set(counterPath, { value: sequence, updatedAt: time });
    tx.create(`creditNotes/${id}`, note);
    tx.update(`invoices/${body.invoiceId}`, {
      cancelled: true, cancelledAt: time, creditNoteId: id, creditNoteNumber: number, updatedAt: time,
    });
    tx.create(key.path, { creditNoteId: id, fingerprint: print });
    audit(store, tx, uid, 'cancel', body.invoiceId, {
      invoiceNumber: note.invoiceNumber, creditNoteNumber: number, total: note.total,
      refund: note.collected, refundMethod, skippedRestock,
    });
    return creditNoteFromDoc(id, note);
  });
}

function creditNoteFromDoc(id: string, data: Doc): CreditNote {
  return {
    id,
    number: String(data.number || ''),
    invoiceId: String(data.invoiceId || ''),
    invoiceNumber: String(data.invoiceNumber || ''),
    total: Number(data.total || 0),
    collected: Number(data.collected || 0),
    refundMethod: asMethod(data.refundMethod) || '',
    reason: String(data.reason || ''),
    skippedRestock: Array.isArray(data.skippedRestock) ? (data.skippedRestock as CreditNote['skippedRestock']) : [],
  };
}

// ---------------------------------------------------------------- stock adjustments

export interface StockAdjustment { itemId: string; from: number; to: number; replayed: boolean }

/**
 * C1: a count is a compare-and-set against `expectedFrom`; damage and received
 * goods are signed deltas. Neither can silently overwrite a sale made between
 * the owner reading the shelf and the adjustment committing.
 */
export async function adjustStock(store: LedgerStore, uid: string, input: unknown): Promise<StockAdjustment> {
  const body: StockAdjustmentRequest = parse(stockAdjustmentRequest, input);
  const print = fingerprint(body as unknown as Doc);
  return store.runTransaction(async (tx) => {
    const key = await readKey(tx, uid, 'stockKeys', body.requestId, print);
    if (key.prior) {
      return { itemId: body.itemId, from: Number(key.prior.from), to: Number(key.prior.to), replayed: true };
    }
    const head = await readStock(tx, uid, body.itemId);
    if (!head) throw new LedgerError('shonchoy/not-found', 'Inventory item not found.');
    const from = head.quantity;
    let to: number;
    if (body.kind === 'count') {
      if (from !== body.expectedFrom) {
        throw new LedgerError('shonchoy/stock-changed',
          `The shelf changed since you started counting (now ${from}, you started from ${body.expectedFrom}). Count again.`,
          { itemId: body.itemId, quantity: from });
      }
      to = body.quantity;
    } else {
      to = from + body.delta;
      if (to < 0) {
        throw new LedgerError('shonchoy/stock-below-zero', `Only ${from} in stock, so ${-body.delta} can't be written off.`, { quantity: from });
      }
      if (to > 10_000_000) throw new LedgerError('shonchoy/invalid-request', 'Quantity would exceed 10,000,000.');
    }
    if (to !== from) moveStock(store, tx, uid, head, to, 'adjust', null, body.kind + (body.note ? `: ${body.note}` : ''));
    tx.create(key.path, { itemId: body.itemId, from, to, fingerprint: print });
    audit(store, tx, uid, 'stock-adjust', body.itemId, { sku: head.sku, kind: body.kind, from, to });
    return { itemId: body.itemId, from, to, replayed: false };
  });
}

// ---------------------------------------------------------------- items and archives

/** Creates an item with its opening quantity and `opening` movement in one transaction (CSV import calls this per row). */
export async function createItem(
  store: LedgerStore, uid: string, input: unknown
): Promise<{ itemId: string; replayed: boolean }> {
  const body: ItemCreateRequest = parse(itemCreateRequest, input);
  const print = fingerprint(body as unknown as Doc);
  const sku = body.sku.trim().slice(0, 64).toUpperCase();
  return store.runTransaction(async (tx) => {
    const key = await readKey(tx, uid, 'itemKeys', body.requestId, print);
    if (key.prior) return { itemId: String(key.prior.itemId), replayed: true };
    if ((await tx.query('items', [['ownerId', uid], ['sku', sku]], 1)).length) {
      throw new LedgerError('shonchoy/sku-taken', 'An inventory item with this SKU already exists.');
    }
    const itemId = store.newId('itm');
    const movementId = store.newId('mov');
    const time = store.serverTime();
    tx.create(`stockMovements/${movementId}`, {
      ownerId: uid, itemId, sku, kind: 'opening', from: 0, to: body.quantity, delta: body.quantity,
      ref: null, reason: 'item created', seq: 1, prev: null, createdAt: time,
    });
    tx.create(`items/${itemId}`, {
      ownerId: uid, name: body.name.trim().slice(0, 160), sku,
      category: (body.category?.trim() || 'General').slice(0, 80),
      quantity: body.quantity, price: body.price, lowStockThreshold: body.lowStockThreshold ?? 5,
      lastMovementId: movementId, movementSeq: 1,
      createdAt: time, updatedAt: time,
    });
    tx.create(key.path, { itemId, fingerprint: print });
    audit(store, tx, uid, 'item-create', itemId, { sku, quantity: body.quantity });
    return { itemId, replayed: false };
  });
}

/** Archives an item or customer. Nothing is deleted; invoices and dues stay. */
export async function archive(
  store: LedgerStore, uid: string, kind: 'items' | 'customers', input: unknown
): Promise<{ id: string; archived: true; replayed: boolean }> {
  const body: ArchiveRequest = parse(archiveRequest, input);
  const print = fingerprint({ ...body, kind } as unknown as Doc);
  return store.runTransaction(async (tx) => {
    const key = await readKey(tx, uid, 'archiveKeys', body.requestId, print);
    if (key.prior) return { id: body.id, archived: true as const, replayed: true };
    const record = await owned(tx, `${kind}/${body.id}`, uid, kind === 'items' ? 'Inventory item' : 'Customer');
    const time = store.serverTime();
    if (record.archived !== true) tx.update(`${kind}/${body.id}`, { archived: true, archivedAt: time, updatedAt: time });
    tx.create(key.path, { id: body.id, kind, fingerprint: print });
    audit(store, tx, uid, kind === 'items' ? 'item-archive' : 'customer-archive', body.id, {
      ...(kind === 'items' ? { sku: String(record.sku || '') } : {}), alreadyArchived: record.archived === true,
    });
    return { id: body.id, archived: true as const, replayed: false };
  });
}
