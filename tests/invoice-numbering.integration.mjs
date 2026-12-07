import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs, query, where, terminate,
} from 'firebase/firestore';
import { createAdminLedger, seedOwnerProfile, seedItem } from './admin-ledger-harness.mjs';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';

const sequenceOf = (invoiceNumber) => {
  const match = /(\d+)$/.exec(invoiceNumber || '');
  return match ? Number(match[1]) : Number.NaN;
};

test('concurrent first sales mint distinct invoice numbers and a retry reuses its invoice', async () => {
  const uid = 'counter' + crypto.randomUUID();
  const app = initializeApp({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', Number(host.split(':')[1]), {
    mockUserToken: { sub: uid, email_verified: true },
  });
  const admin = createAdminLedger('invoice-numbering');
  try {
    await seedOwnerProfile(admin.db, uid);
    const item = await seedItem(admin.db, uid, {
      name: 'Counter fixture', sku: 'CNT-1', category: 'Hardware', quantity: 12, price: 100, lowStockThreshold: 1,
    });
    // Distinct buyers: a repeated name without a phone asks the owner to
    // choose instead of merging customers.
    let buyer = 0;
    const sell = () => admin.store.createSale(uid, {
      requestId: crypto.randomUUID(),
      customerName: `Counter fixture ${++buyer}`,
      items: [{ itemId: item.id, quantity: 1 }],
      paid: false,
    });

    const [first, second] = await Promise.all([sell(), sell()]);
    assert.notEqual(first.invoiceId, second.invoiceId, 'both sales must persist their own invoice');
    assert.notEqual(first.invoiceNumber, second.invoiceNumber, 'invoice numbers must not collide');
    const minted = [first.invoiceNumber, second.invoiceNumber].sort((a, b) => sequenceOf(a) - sequenceOf(b));
    assert.deepEqual(minted.map(sequenceOf), [1001, 1002], 'numbers must be consecutive from a fresh shop');
    for (const number of minted) assert.match(number, /^INV-2026-\d{4}$/);

    const counter = await getDoc(doc(db, 'users', uid, 'counters', 'invoice'));
    assert.equal(counter.exists(), true);
    assert.equal(counter.data().value, 2);

    // A retried submission must return the invoice it already created.
    const body = {
      requestId: crypto.randomUUID(),
      customerName: 'Retry fixture',
      items: [{ itemId: item.id, quantity: 1 }],
      paid: false,
    };
    const created = await admin.store.createSale(uid, body);
    const retried = await admin.store.createSale(uid, body);
    assert.equal(retried.invoiceId, created.invoiceId, 'a retry must reuse the original invoice');
    assert.equal(retried.invoiceNumber, created.invoiceNumber);
    assert.equal(retried.total, created.total);
    assert.equal(retried.replayed, true);

    const invoices = await getDocs(query(collection(db, 'invoices'), where('ownerId', '==', uid)));
    assert.equal(invoices.size, 3, 'the retry must not persist a second invoice');
    const numbers = invoices.docs.map((d) => d.data().invoiceNumber).map(sequenceOf).sort((a, b) => a - b);
    assert.deepEqual(numbers, [1001, 1002, 1003], 'the retry must not consume a number');
    const afterRetry = await getDoc(doc(db, 'users', uid, 'counters', 'invoice'));
    assert.equal(afterRetry.data().value, 3);
  } finally {
    await terminate(db);
    await deleteApp(app);
    await admin.dispose();
  }
});
