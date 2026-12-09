import {
  FieldValue,
  type DocumentData,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from 'firebase-admin/firestore';
import { LedgerError } from './errors.ts';
import { makeId } from './recordHelpers.ts';
import type { AuditAction, StockMovementKind } from './types.ts';

export function writeMovement(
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
export function seedOpeningIfNeeded(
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

export async function itemHasMovement(
  tx: Transaction,
  db: Firestore,
  itemId: string
): Promise<boolean> {
  const snap = await tx.get(
    db.collection('stockMovements').where('itemId', '==', itemId).limit(1)
  );
  return !snap.empty;
}

export function writeAudit(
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

export function requireOwnerDoc(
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

export function checkKeyReplay(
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
