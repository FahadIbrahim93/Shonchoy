import test from 'node:test';
import assert from 'node:assert/strict';
import { restoreLedger, RestoreConflict } from '../server/restoreLedger.ts';

function backup(itemCount) {
  return {
    version: 2,
    businessProfile: { uid: 'owner-a' },
    exportedAt: '2026-01-01T00:00:00.000Z',
    items: Array.from({ length: itemCount }, (_, index) => ({
      id: `itm-${index}`,
      name: `Item ${index}`,
      sku: `SKU-${index}`,
      category: 'General',
      quantity: 1,
      price: 100,
      lowStockThreshold: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
    })),
    customers: [],
    invoices: [],
    payments: [],
    creditNotes: [],
  };
}

test('restore refuses a backup that would exceed the 500-write transaction limit', async () => {
  let touched = false;
  const db = {
    doc: () => {
      touched = true;
      throw new Error('db.doc must not be called for an oversized restore');
    },
    runTransaction: () => {
      touched = true;
      throw new Error('runTransaction must not be called for an oversized restore');
    },
  };

  await assert.rejects(
    restoreLedger(db, 'owner-a', backup(250)),
    (error) =>
      error instanceof RestoreConflict &&
      /500-write transaction limit/.test(error.message)
  );
  assert.equal(touched, false);
});

test('restore at the limit still reaches the Firestore transaction', async () => {
  const db = {
    doc: () => ({}),
    runTransaction: () => {
      throw new Error('REACHED_TRANSACTION');
    },
  };

  await assert.rejects(
    restoreLedger(db, 'owner-a', backup(249)),
    /REACHED_TRANSACTION/
  );
});
