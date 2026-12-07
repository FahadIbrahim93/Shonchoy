import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { initializeApp, deleteApp } from 'firebase/app';
import { initializeApp as adminApp, deleteApp as deleteAdmin } from 'firebase-admin/app';
import {
  getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs, query, where, terminate,
} from 'firebase/firestore';

import { startEmulatorLedger } from './emulator-ledger.mjs';

// B-2: numbering is the server ledger's (Admin transaction on the emulator),
// reached through the browser store's API calls; same assertions.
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
  const admin = adminApp({ projectId }, 'admin' + uid);
  let ledger;
  try {
    globalThis.ownerFixture = { db, auth: {}, OperationType: {}, handleFirestoreError(e) { throw e; } };
    registerHooks({ resolve(spec, ctx, next) {
      if (spec === './firebase' && ctx.parentURL?.endsWith('firestoreStore.ts')) return {
        url: 'data:text/javascript,export const {db,auth,OperationType,handleFirestoreError}=globalThis.ownerFixture',
        shortCircuit: true };
      return next(spec, ctx);
    } });
    const store = await import('../services/firestoreStore.ts');
    ledger = await startEmulatorLedger('numbering');
    await store.ensureUserProfile({ uid, email: 'counter@example.invalid' });
    await store.updateUserBusinessProfile(uid, { defaultVatRate: 0 });

    await store.createInventoryItem(uid, [], {
      name: 'Counter fixture', sku: 'CNT-1', category: 'Hardware', quantity: 12, price: 100, lowStockThreshold: 1,
    });
    const items = await getDocs(query(collection(db, 'items'), where('ownerId', '==', uid)));
    assert.equal(items.size, 1);
    const item = { id: items.docs[0].id, ...items.docs[0].data() };
    // Both callers hold the same pre-sale snapshot, which is exactly the case
    // that used to mint the same number twice.
    const staleState = { items: [item], customers: [], invoices: [], payments: [], invoicePrefix: 'INV-2026' };
    // Distinct buyers: a repeated name without a phone asks the owner to
    // choose instead of merging customers.
    let buyer = 0;
    const sell = () => store.createInvoiceAtomic(uid, staleState, {
      customerName: `Counter fixture ${++buyer}`, items: [{ itemId: item.id, quantity: 1 }], vatRate: 0, paid: false,
      requestId: crypto.randomUUID(),
    });

    const [first, second] = await Promise.all([sell(), sell()]);
    assert.notEqual(first.id, second.id, 'both sales must persist their own invoice');
    assert.notEqual(first.invoiceNumber, second.invoiceNumber, 'invoice numbers must not collide');
    const minted = [first.invoiceNumber, second.invoiceNumber].sort((a, b) => sequenceOf(a) - sequenceOf(b));
    assert.deepEqual(minted.map(sequenceOf), [1001, 1002], 'numbers must be consecutive from a fresh shop');
    for (const number of minted) assert.match(number, /^INV-2026-\d{4}$/);

    const counter = await getDoc(doc(db, 'users', uid, 'counters', 'invoice'));
    assert.equal(counter.exists(), true);
    assert.equal(counter.data().value, 2);

    // A retried submission must return the invoice it already created.
    const body = {
      customerName: 'Retry fixture', items: [{ itemId: item.id, quantity: 1 }], vatRate: 0, paid: false,
      requestId: crypto.randomUUID(),
    };
    const created = await store.createInvoiceAtomic(uid, staleState, body);
    const retried = await store.createInvoiceAtomic(uid, staleState, body);
    assert.equal(retried.id, created.id, 'a retry must reuse the original invoice');
    assert.equal(retried.invoiceNumber, created.invoiceNumber);
    assert.equal(retried.total, created.total);

    const invoices = await getDocs(query(collection(db, 'invoices'), where('ownerId', '==', uid)));
    assert.equal(invoices.size, 3, 'the retry must not persist a second invoice');
    const numbers = invoices.docs.map((d) => d.data().invoiceNumber).map(sequenceOf).sort((a, b) => a - b);
    assert.deepEqual(numbers, [1001, 1002, 1003], 'the retry must not consume a number');
    const afterRetry = await getDoc(doc(db, 'users', uid, 'counters', 'invoice'));
    assert.equal(afterRetry.data().value, 3);
  } finally {
    await ledger?.close();
    await terminate(db);
    await deleteApp(app);
    await deleteAdmin(admin);
  }
});
