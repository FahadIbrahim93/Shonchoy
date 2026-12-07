// The signed-out route must not download the Firestore SDK, so App imports the
// store through `services/store.ts`, which loads `services/firestoreStore.ts` on
// demand. This exercises that gateway end to end against the loopback emulator:
// nothing loads at import time, profile bootstrap works, a live subscription
// receives data, and an authenticated sale plus receipt is written.
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs, query, where, terminate,
} from 'firebase/firestore';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';

test('the store gateway defers the Firestore client, then reads and writes', async () => {
  const uid = 'lazy' + crypto.randomUUID().replace(/-/g, '');
  const app = initializeApp({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', Number(host.split(':')[1]), {
    mockUserToken: { sub: uid, email_verified: true },
  });

  globalThis.lazyFixture = { db, auth: {}, OperationType: {}, handleFirestoreError(e) { throw e; } };
  registerHooks({ resolve(spec, ctx, next) {
    if (ctx.parentURL?.endsWith('firestoreStore.ts') && spec === './firebase') return {
      url: 'data:text/javascript,export const {auth,OperationType,handleFirestoreError}=globalThis.lazyFixture',
      shortCircuit: true };
    if (ctx.parentURL?.endsWith('firestoreStore.ts') && spec === './firestoreDb') return {
      url: 'data:text/javascript,export const {db}=globalThis.lazyFixture',
      shortCircuit: true };
    return next(spec, ctx);
  } });

  const waitFor = async (predicate) => {
    for (let i = 0; i < 100; i += 1) {
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('timed out waiting for store data');
  };

  try {
    const store = await import('../services/store.ts');
    assert.equal(store.isStoreLoaded(), false, 'importing the gateway must not load the Firestore SDK');

    await store.ensureUserProfile({ uid, email: 'lazy@example.invalid' });
    assert.equal(store.isStoreLoaded(), true, 'the first authenticated call loads the store');
    assert.equal((await getDoc(doc(db, 'users', uid))).data().onboardingCompleted, false);

    const seen = { profiles: 0, items: [], errors: [] };
    const unsubscribe = store.subscribeOwnerStore(uid, {
      onProfile: () => { seen.profiles += 1; },
      onItems: (items) => { seen.items = items; },
      onCustomers() {},
      onInvoices() {},
      onPayments() {},
      onError: (error) => seen.errors.push(error),
    });
    await waitFor(() => seen.profiles >= 1);

    await store.createInventoryItem(uid, [], {
      name: 'Lazy rice', sku: 'LAZY', category: 'Test', quantity: 5, price: 100, lowStockThreshold: 1,
    });
    await waitFor(() => seen.items.length === 1);
    const [item] = seen.items;
    assert.equal(item.sku, 'LAZY', 'the live subscription received the new item');

    const invoice = await store.createInvoiceAtomic(uid, { items: [item], customers: [], invoices: [], payments: [] }, {
      customerName: 'Lazy customer', customerPhone: '01700000009',
      items: [{ itemId: item.id, quantity: 2 }], vatRate: 0, paid: false, requestId: crypto.randomUUID(),
    });
    await store.recordPaymentAtomic(uid, { items: [item], customers: [], invoices: [invoice], payments: [] }, {
      invoiceId: invoice.id, method: 'cash', transactionId: 'LAZY-1', amount: 200,
    });

    const settled = (await getDoc(doc(db, 'invoices', invoice.id))).data();
    assert.equal(settled.amountPaid, 200);
    assert.equal(settled.paid, true);
    const receipts = (await getDocs(query(collection(db, 'payments'), where('ownerId', '==', uid))))
      .docs.map((row) => row.data());
    assert.deepEqual(receipts.map((row) => row.amount), [200]);
    assert.equal(seen.errors.length, 0, seen.errors.map(String).join('; '));

    unsubscribe();
  } finally {
    await terminate(db);
    await deleteApp(app);
  }
});
