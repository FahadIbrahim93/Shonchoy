// B1: restore must refuse an incomplete backup before touching Firestore.
import test from 'node:test';
import assert from 'node:assert/strict';
import { restoreLedger, RestoreConflict } from '../server/restoreLedger.ts';

const date = '2026-12-11T00:00:00.000Z';

function shopBackup(invoiceCount, overrides = {}) {
  const invoices = Array.from({ length: invoiceCount }, (_, i) => ({
    id: `inv-${i}`, invoiceNumber: `INV-2026-${1001 + i}`, customerId: 'cus-1',
    customerName: 'Buyer', customerPhone: '', customerAddress: '',
    items: [{ itemId: 'itm-1', name: 'Rice', sku: 'RICE', quantity: 1, price: 100 }],
    subtotal: 100, vatRate: 0, vat: 0, total: 100, paid: false, amountPaid: 0,
    paymentMethod: '', createdAt: date,
  }));
  return {
    version: 2,
    businessProfile: { uid: 'owner-a' },
    exportedAt: date,
    summary: {
      itemsCount: 1, customersCount: 1, invoicesCount: invoiceCount,
      paymentsCount: 0, creditNotesCount: 0,
    },
    items: [{ id: 'itm-1', name: 'Rice', sku: 'RICE', category: 'Grocery', quantity: 5, price: 100, lowStockThreshold: 1, updatedAt: date }],
    customers: [{ id: 'cus-1', name: 'Buyer', phone: '', currentAddress: '', addressHistory: [], createdAt: date, updatedAt: date }],
    invoices,
    payments: [],
    creditNotes: [],
    ...overrides,
  };
}

function guardDb() {
  const state = { touched: false };
  const hit = () => { state.touched = true; throw new Error('REACHED_FIRESTORE'); };
  return { state, doc: hit, runTransaction: hit, collection: hit };
}

test('legacy window export with 400 invoices and a matching summary is refused with no Firestore access', async () => {
  const db = guardDb();
  await assert.rejects(
    restoreLedger(db, 'owner-a', shopBackup(400)),
    (error) => error instanceof RestoreConflict && /may be missing older records/.test(error.message)
  );
  assert.equal(db.state.touched, false);
});

test('legacy export with 600 invoices (400 recent + 200 open) is refused', async () => {
  const db = guardDb();
  await assert.rejects(restoreLedger(db, 'owner-a', shopBackup(600)), /may be missing older records/);
  assert.equal(db.state.touched, false);
});

test('legacy export with 400 payments is refused', async () => {
  const db = guardDb();
  const backup = shopBackup(3);
  backup.payments = Array.from({ length: 400 }, (_, i) => ({
    id: `pay-${i}`, invoiceId: 'inv-0', invoiceNumber: 'INV-2026-1001', customerName: 'Buyer',
    method: 'cash', transactionId: `TX-${i}`, amount: 1, status: 'pending', createdAt: date,
  }));
  backup.summary.paymentsCount = 400;
  await assert.rejects(restoreLedger(db, 'owner-a', backup), /may be missing older records/);
  assert.equal(db.state.touched, false);
});

test('small legacy export below the listener window still reaches Firestore', async () => {
  const db = guardDb();
  await assert.rejects(restoreLedger(db, 'owner-a', shopBackup(399)), /REACHED_FIRESTORE/);
});

test('summary that disagrees with the rows is refused', async () => {
  const db = guardDb();
  const backup = shopBackup(3);
  backup.summary.invoicesCount = 10;
  await assert.rejects(restoreLedger(db, 'owner-a', backup), /summary lists 10 invoices but the file contains 3/);
  assert.equal(db.state.touched, false);
});

test('full v3 export with more than 400 invoices reaches Firestore', async () => {
  const db = guardDb();
  const backup = shopBackup(450, { version: 3, complete: true });
  await assert.rejects(restoreLedger(db, 'owner-a', backup), /REACHED_FIRESTORE/);
});

test('full v3 export that lost rows but kept its true counts is refused', async () => {
  const db = guardDb();
  const backup = shopBackup(450, { version: 3, complete: true });
  backup.invoices = backup.invoices.slice(0, 400);
  await assert.rejects(restoreLedger(db, 'owner-a', backup), /summary lists 450 invoices but the file contains 400/);
  assert.equal(db.state.touched, false);
});

test('v3 file without the complete marker, or without summary counts, is refused', async () => {
  const db = guardDb();
  await assert.rejects(restoreLedger(db, 'owner-a', shopBackup(5, { version: 3 })), /not marked as a complete export/);
  const noSummary = shopBackup(5, { version: 3, complete: true });
  delete noSummary.summary;
  await assert.rejects(restoreLedger(db, 'owner-a', noSummary), /missing its summary counts/);
  const partialSummary = shopBackup(5, { version: 3, complete: true });
  delete partialSummary.summary.paymentsCount;
  await assert.rejects(restoreLedger(db, 'owner-a', partialSummary), /missing its payments count/);
  assert.equal(db.state.touched, false);
});
