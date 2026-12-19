// Restore contract behind the Account restore control (A4), Firestore emulator.
// Calls the same restoreLedger the /api/v1/restore route calls, with the uid the
// server takes from the verified ID token. Synthetic owners only.
import assert from 'node:assert/strict';
import test from 'node:test';
import { restoreLedger, RestoreConflict } from '../server/restoreLedger.ts';
import { createAdminLedger } from './admin-ledger-harness.mjs';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');

const COLLECTIONS = ['items', 'customers', 'invoices', 'payments', 'creditNotes'];

function backupFor(uid, tag) {
  const at = '2026-12-01T04:00:00.000Z';
  return {
    version: 2,
    exportedAt: at,
    businessProfile: { uid },
    items: [{ id: `itm-${tag}`, name: 'Restore rice', sku: `SKU-${tag}`, category: 'Synthetic', quantity: 8, price: 100, lowStockThreshold: 1, updatedAt: at }],
    customers: [{ id: `cus-${tag}`, name: 'Restore Buyer', phone: '01700000000', currentAddress: 'Dhaka', addressHistory: [], createdAt: at, updatedAt: at }],
    invoices: [{
      id: `inv-${tag}`, invoiceNumber: 'INV-2026-1001', customerId: `cus-${tag}`, customerName: 'Restore Buyer',
      items: [{ itemId: `itm-${tag}`, name: 'Restore rice', sku: `SKU-${tag}`, quantity: 2, price: 100 }],
      subtotal: 200, vatRate: 0, vat: 0, total: 200, paid: true, amountPaid: 200, paymentMethod: 'cash', createdAt: at,
    }],
    payments: [{ id: `pay-${tag}`, invoiceId: `inv-${tag}`, invoiceNumber: 'INV-2026-1001', customerName: 'Restore Buyer', method: 'cash', transactionId: `TX-${tag}`, amount: 200, status: 'completed', createdAt: at }],
    creditNotes: [],
  };
}

async function ownerDocs(db, uid) {
  const out = {};
  for (const name of COLLECTIONS) {
    const snap = await db.collection(name).where('ownerId', '==', uid).get();
    out[name] = snap.docs.map((d) => d.id).sort();
  }
  out.restores = (await db.collection(`users/${uid}/restores`).get()).size;
  out.movements = (await db.collection('stockMovements').where('ownerId', '==', uid).get()).size;
  return out;
}

const empty = (docs) =>
  COLLECTIONS.every((name) => docs[name].length === 0) && docs.restores === 0 && docs.movements === 0;

test('Account restore: success, retried restore, wrong owner, non-empty shop, failed validation', async (t) => {
  const ledger = createAdminLedger('account-restore');
  const db = ledger.db;
  t.after(() => ledger.dispose());
  const uid = (label) => `restore-${label}-${crypto.randomUUID().slice(0, 8)}`;
  const tag = () => crypto.randomUUID().slice(0, 8);

  await t.test('successful restore writes the ledger; a duplicate or retried restore is a no-op', async () => {
    const owner = uid('ok');
    const id = tag();
    assert.deepEqual(await restoreLedger(db, owner, backupFor(owner, id)), { restored: true });
    const after = await ownerDocs(db, owner);
    assert.deepEqual(after.items, [`itm-${id}`]);
    assert.deepEqual(after.customers, [`cus-${id}`]);
    assert.deepEqual(after.invoices, [`inv-${id}`]);
    assert.equal(after.payments.length, 1);
    assert.equal(after.restores, 1);

    assert.deepEqual(await restoreLedger(db, owner, backupFor(owner, id)), { restored: false });
    assert.deepEqual(await ownerDocs(db, owner), after);
  });

  await t.test('wrong owner is refused with zero writes', async () => {
    const ownerA = uid('a');
    const ownerB = uid('b');
    await assert.rejects(
      restoreLedger(db, ownerB, backupFor(ownerA, tag())),
      (err) => err instanceof RestoreConflict && /belonging to this shop/.test(err.message)
    );
    assert.ok(empty(await ownerDocs(db, ownerA)));
    assert.ok(empty(await ownerDocs(db, ownerB)));
  });

  await t.test('non-empty destination is refused and keeps its records', async () => {
    const owner = uid('full');
    await db.collection('items').doc(`live-${owner}`).set({
      ownerId: owner, name: 'Live item', sku: 'LIVE-1', category: 'Synthetic', quantity: 1, price: 10, lowStockThreshold: 1,
    });
    const before = await ownerDocs(db, owner);
    await assert.rejects(
      restoreLedger(db, owner, backupFor(owner, tag())),
      (err) => err instanceof RestoreConflict && /empty shop ledger/.test(err.message)
    );
    assert.deepEqual(await ownerDocs(db, owner), before);
  });

  await t.test('failed validation writes nothing', async () => {
    const owner = uid('bad');
    const badTotals = backupFor(owner, tag());
    badTotals.invoices[0].total = 999;
    await assert.rejects(restoreLedger(db, owner, badTotals), RestoreConflict);

    const orphan = backupFor(owner, tag());
    orphan.invoices[0].customerId = 'missing-customer';
    await assert.rejects(restoreLedger(db, owner, orphan), RestoreConflict);

    await assert.rejects(restoreLedger(db, owner, { version: 2, items: 'nope' }));
    assert.ok(empty(await ownerDocs(db, owner)));
  });
});
