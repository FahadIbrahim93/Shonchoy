import assert from 'node:assert/strict';
import test from 'node:test';
import { Timestamp } from 'firebase-admin/firestore';
import { restoreLedger, RestoreConflict } from '../server/restoreLedger.ts';
import { createAdminLedger } from './admin-ledger-harness.mjs';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');

function backupFor(uid, suffix) {
  const date = '2026-12-01T00:00:00.000Z';
  const itemId = 'i' + suffix;
  const customerId = 'c' + suffix;
  const invoiceId = 'v' + suffix;
  return {
    version: 2,
    businessProfile: { uid },
    exportedAt: date,
    items: [{ id: itemId, name: 'Rice', sku: 'R-' + suffix, category: 'Grocery', quantity: 3, price: 250, lowStockThreshold: 1, updatedAt: date }],
    customers: [{ id: customerId, name: 'Fixture', phone: '', currentAddress: '', addressHistory: [], createdAt: date, updatedAt: date }],
    invoices: [{
      id: invoiceId, invoiceNumber: 'INV-2026-1001', customerId, customerName: 'Fixture',
      items: [{ itemId, name: 'Rice', sku: 'R-' + suffix, quantity: 4, price: 250 }],
      subtotal: 1000, vatRate: 0, vat: 0, total: 1000, amountPaid: 400, paid: false, createdAt: date,
    }],
    payments: [{
      id: 'p' + suffix, invoiceId, invoiceNumber: 'INV-2026-1001', customerName: 'Fixture',
      method: 'cash', transactionId: 'AUDIT-' + suffix, amount: 400, status: 'completed', createdAt: date,
    }],
    creditNotes: [],
  };
}

const auditEvents = async (db, uid) =>
  (await db.collection('auditEvents').where('ownerId', '==', uid).get()).docs;

test('a successful restore writes exactly one restore audit event in the same transaction', async () => {
  const admin = createAdminLedger('restore-audit');
  const db = admin.db;
  try {
    const suffix = crypto.randomUUID().replaceAll('-', '');
    const uid = 'restoreaudit' + suffix;
    const other = 'restoreother' + suffix;
    const raw = backupFor(uid, suffix);

    assert.deepEqual(await restoreLedger(db, uid, raw), { restored: true });
    const events = await auditEvents(db, uid);
    assert.equal(events.length, 1, 'a successful restore writes exactly one audit event');
    const event = events[0];
    assert.match(event.id, /^aud-/);
    assert.equal(event.get('ownerId'), uid);
    assert.equal(event.get('action'), 'restore');
    assert.match(event.get('ref'), /^[0-9a-f]{64}$/, 'ref is the restore fingerprint');
    const receipts = (await db.collection('users/' + uid + '/restores').get()).docs.map((d) => d.id);
    assert.deepEqual(receipts, [event.get('ref')],
      'the audit ref is the id of the restore receipt written by the same transaction');
    assert.equal(event.get('summary'), 'Restore v2: 1 items, 1 customers, 1 invoices, 1 payments, 0 credit notes');
    assert.equal(event.get('createdAt') instanceof Timestamp, true);
    assert.equal((await auditEvents(db, other)).length, 0);

    // Retrying the identical backup is answered from the receipt and adds no second event.
    assert.deepEqual(await restoreLedger(db, uid, raw), { restored: false });
    assert.equal((await auditEvents(db, uid)).length, 1, 'an identical retry writes no second audit event');
  } finally {
    await admin.dispose();
  }
});

test('a rejected restore writes no audit event', async () => {
  const admin = createAdminLedger('restore-audit-reject');
  const db = admin.db;
  try {
    const suffix = crypto.randomUUID().replaceAll('-', '');
    const uid = 'restorereject' + suffix;
    const stranger = 'restorestranger' + suffix;
    const raw = backupFor(uid, suffix);

    // Wrong shop.
    await assert.rejects(restoreLedger(db, stranger, raw), /belonging to this shop/);
    assert.equal((await auditEvents(db, stranger)).length, 0);

    // Invalid backup (totals do not match line items).
    const invalid = structuredClone(raw);
    invalid.invoices[0].total = 999;
    await assert.rejects(restoreLedger(db, uid, invalid));
    assert.equal((await auditEvents(db, uid)).length, 0);

    // Conflict inside the transaction: the shop ledger is not empty.
    assert.deepEqual(await restoreLedger(db, uid, raw), { restored: true });
    assert.equal((await auditEvents(db, uid)).length, 1);
    const changed = structuredClone(raw);
    changed.items[0].quantity = 4;
    await assert.rejects(
      restoreLedger(db, uid, changed),
      (error) => error instanceof RestoreConflict && /empty shop ledger/.test(error.message)
    );
    assert.equal((await auditEvents(db, uid)).length, 1, 'a restore rejected inside the transaction writes no audit event');
    assert.equal((await db.collection('items').doc(raw.items[0].id).get()).get('quantity'), 3);
  } finally {
    await admin.dispose();
  }
});
