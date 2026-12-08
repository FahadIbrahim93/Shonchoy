import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { invoiceRequestKey } from '../../domain/ledgerKeys.ts';
import { fingerprint, movementKindForAdjust, safeInt } from './recordHelpers.ts';
import { LedgerError, assertNever } from './errors.ts';
import {
  checkKeyReplay,
  itemHasMovement,
  requireOwnerDoc,
  seedOpeningIfNeeded,
  writeAudit,
  writeMovement,
} from './txHelpers.ts';
import type { AdjustStockInput, AdjustStockResult } from './types.ts';

export async function adjustStock(
  db: Firestore,
  uid: string,
  input: AdjustStockInput
): Promise<AdjustStockResult> {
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
}
