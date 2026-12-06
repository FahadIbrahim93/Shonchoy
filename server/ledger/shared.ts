import { createHash } from 'node:crypto';
import { ZodError } from 'zod';
import { duePoisha } from '../../domain/invoiceMath.ts';
import type { PaymentMethod } from '../../types.ts';
import { LedgerError } from './errors.ts';
import type { Doc, LedgerStore, LedgerTx } from './port.ts';

// Helpers shared by the ledger operations.

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** Main's invoice retry key: sha256Hex(requestId.trim().slice(0, 128)). */
export const requestKey = (requestId: string) => sha256(requestId.trim().slice(0, 128));

/** Main's payment key: sha256Hex(transactionId.trim().slice(0, 64).toUpperCase()). */
export const normalizeTransactionId = (transactionId: string) => transactionId.trim().slice(0, 64).toUpperCase();
export const paymentKey = (transactionId: string) => sha256(normalizeTransactionId(transactionId));

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value as Doc).sort().map((key) => [key, stable((value as Doc)[key])]));
  }
  return value;
}

/** Fingerprint of a request payload without its requestId, for same-key-different-payload checks. */
export function fingerprint(body: Doc): string {
  const { requestId: _ignored, ...rest } = body;
  return sha256(JSON.stringify(stable(rest)));
}

export function parse<T>(schema: { parse(input: unknown): T }, input: unknown): T {
  try {
    return schema.parse(input);
  } catch (error) {
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      throw new LedgerError('shonchoy/invalid-request', issue?.message || 'Invalid request.', {
        path: issue?.path.join('.'),
      });
    }
    throw error;
  }
}

export function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' && value) return value;
  return new Date().toISOString();
}

export function asMethod(value: unknown): PaymentMethod | undefined {
  return value === 'cash' || value === 'bkash' || value === 'nagad' ? value : undefined;
}

export function dueOf(invoice: Doc | undefined): number {
  if (!invoice) return 0;
  return duePoisha({
    total: Number(invoice.total || 0),
    amountPaid: typeof invoice.amountPaid === 'number' ? invoice.amountPaid : undefined,
    paid: Boolean(invoice.paid),
    cancelled: invoice.cancelled === true,
  });
}

/** Reads a document that must belong to this owner; another shop's record looks missing. */
export async function owned(tx: LedgerTx, path: string, uid: string, what: string) {
  const snap = await tx.get(path);
  const data = snap.data();
  if (!snap.exists || !data || data.ownerId !== uid) {
    throw new LedgerError('shonchoy/not-found', `${what} not found.`);
  }
  return data;
}

export type AuditAction =
  | 'sale' | 'payment' | 'cancel' | 'stock-adjust' | 'item-create' | 'item-archive' | 'customer-archive';

/** auditEvents/{id}: no customer PII beyond the invoice number. */
export function audit(store: LedgerStore, tx: LedgerTx, uid: string, action: AuditAction, ref: string, summary: Doc) {
  tx.create(`auditEvents/${store.newId('evt')}`, { ownerId: uid, action, ref, summary, createdAt: store.serverTime() });
}

// ------------------------------------------------------------ retry keys

export type KeyStore = 'invoiceKeys' | 'cancelKeys' | 'stockKeys' | 'itemKeys' | 'archiveKeys';

export interface PriorKey { data: Doc; path: string }

/** Reads a retry key. Returns the stored marker, or throws key-conflict when the payload differs. */
export async function readKey(
  tx: LedgerTx, uid: string, store: KeyStore, requestId: string, print: string
): Promise<{ path: string; prior?: Doc }> {
  const path = `users/${uid}/${store}/${requestKey(requestId)}`;
  const snap = await tx.get(path);
  if (!snap.exists) return { path };
  const prior = snap.data() || {};
  // Keys written by main's browser path carry no fingerprint; they replay.
  if (typeof prior.fingerprint === 'string' && prior.fingerprint !== print) {
    throw new LedgerError('shonchoy/key-conflict', 'This request ID was already used for a different change.');
  }
  return { path, prior };
}

// ------------------------------------------------------------ stock movements

export type MovementKind = 'sale' | 'cancel' | 'adjust' | 'opening' | 'resync' | 'restore';

export interface StockHead {
  id: string;
  sku: string;
  name: string;
  price: number;
  quantity: number;
  archived: boolean;
  movementSeq: number;
  lastMovementId: string | null;
  /** The `to` of the item's latest movement, or undefined when it has none. */
  lastTo?: number;
}

/**
 * Reads an item and the head of its movement chain (C5). The item carries
 * `lastMovementId` and `movementSeq`, updated in the same transaction as every
 * stock change, so the latest movement is one document read, with no index.
 */
export async function readStock(tx: LedgerTx, uid: string, itemId: string): Promise<StockHead | undefined> {
  const snap = await tx.get(`items/${itemId}`);
  const data = snap.data();
  if (!snap.exists || !data || data.ownerId !== uid) return undefined;
  let lastTo: number | undefined;
  if (typeof data.lastMovementId === 'string' && data.lastMovementId) {
    const last = (await tx.get(`stockMovements/${data.lastMovementId}`)).data();
    if (last && last.ownerId === uid) lastTo = Number(last.to);
  }
  return {
    id: itemId,
    sku: String(data.sku || ''),
    name: String(data.name || ''),
    price: Number(data.price),
    quantity: Number(data.quantity || 0),
    archived: data.archived === true,
    movementSeq: Number.isInteger(data.movementSeq) ? Number(data.movementSeq) : 0,
    lastMovementId: lastTo === undefined ? null : String(data.lastMovementId),
    lastTo,
  };
}

/**
 * Writes the movement(s) for a stock change and the item update. On the first
 * server touch an `opening` movement (0 -> current quantity) starts the chain.
 * While browser stock writes are still open (until B-2), a quantity changed
 * outside the server since its last movement gets a `resync` movement first,
 * so the chain always ends at the shelf quantity.
 */
export function moveStock(
  store: LedgerStore, tx: LedgerTx, uid: string, head: StockHead, to: number,
  kind: MovementKind, ref: string | null, reason?: string
) {
  const time = store.serverTime();
  let seq = head.movementSeq;
  let prev = head.lastMovementId;
  // Each movement links to the one before it (`prev`), so the chain can be
  // walked back from the item's lastMovementId without a query or an index.
  const write = (k: MovementKind, from: number, next: number, r: string | null, why?: string) => {
    seq += 1;
    const id = store.newId('mov');
    tx.create(`stockMovements/${id}`, {
      ownerId: uid, itemId: head.id, sku: head.sku, kind: k, from, to: next, delta: next - from,
      ref: r, ...(why ? { reason: why } : {}), seq, prev, createdAt: time,
    });
    prev = id;
    return id;
  };
  if (head.lastTo === undefined) write('opening', 0, head.quantity, null, 'first server touch');
  else if (head.lastTo !== head.quantity) write('resync', head.lastTo, head.quantity, null, 'quantity changed outside the server ledger');
  const lastMovementId = write(kind, head.quantity, to, ref, reason);
  tx.update(`items/${head.id}`, { quantity: to, lastMovementId, movementSeq: seq, updatedAt: time });
  return lastMovementId;
}
