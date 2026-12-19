// Stock-count compare-and-set through the browser store (updateInventoryItem in
// services/entityWrites.ts) against the loopback Firestore emulator and the
// real Express ledger routes. Synthetic owners only.
process.env.TZ = 'Asia/Dhaka';
import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { registerHooks } from 'node:module';
import { initializeApp as initClientApp } from 'firebase/app';
import { getFirestore, connectFirestoreEmulator, doc, getDoc, terminate } from 'firebase/firestore';
import { initializeApp as initAdminApp, deleteApp } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { createApp } from '../server/app.ts';
import { createMemoryRateLimitStore } from '../server/httpGuards.ts';
import { errorMessage } from '../services/ledgerErrors.ts';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';
const port = Number(host.split(':')[1]);

test('stock count: a sale between opening the count and saving returns 409 and keeps the sale', async (t) => {
  const uid = 'count' + crypto.randomUUID().replace(/-/g, '');
  const adminApp = initAdminApp({ projectId }, `stock-count-${crypto.randomUUID()}`);
  const adminDb = getAdminFirestore(adminApp);
  const expressApp = await createApp({
    env: { ...process.env, NODE_ENV: 'test', FIRESTORE_EMULATOR_HOST: host },
    adminApp,
    database: adminDb,
    rateLimitStore: createMemoryRateLimitStore(),
    serveSpa: false,
    // Synthetic verified owner; real token verification is covered by auth-token.integration.mjs.
    adminAuth: { verifyIdToken: async () => ({ uid, email_verified: true }) },
  });
  const server = expressApp.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  const clientApp = initClientApp({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
  const db = getFirestore(clientApp);
  connectFirestoreEmulator(db, '127.0.0.1', port, {
    mockUserToken: { sub: uid, email_verified: true },
  });

  // Route the browser ledger client to the local Express server and record
  // every stock adjustment the client sends.
  const realFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = (input, init) => {
    const url = typeof input === 'string' && input.startsWith('/') ? base + input : input;
    if (typeof input === 'string' && input.includes('/stock-adjustments')) {
      sent.push(JSON.parse(init.body));
    }
    return realFetch(url, init);
  };

  t.after(async () => {
    globalThis.fetch = realFetch;
    await new Promise((resolve) => server.close(resolve));
    await terminate(db).catch(() => undefined);
    await deleteApp(adminApp).catch(() => undefined);
  });

  globalThis.stockCountFixture = {
    db,
    auth: { currentUser: { uid, getIdToken: async () => 'synthetic-token' } },
    OperationType: {},
    handleFirestoreError(e) { throw e; },
  };
  registerHooks({ resolve(spec, ctx, next) {
    if (spec === './firebase' && /\/(firestoreStore|entityWrites)\.ts$/.test(ctx.parentURL || '')) return {
      url: 'data:text/javascript,export const {db,auth,OperationType,handleFirestoreError}=globalThis.stockCountFixture',
      shortCircuit: true };
    return next(spec, ctx);
  } });
  // firestoreStore binds the ledger API to the (fixture) auth on import.
  await import('../services/firestoreStore.ts');
  const store = await import('../services/entityWrites.ts');

  await adminDb.doc(`users/${uid}`).set({ invoicePrefix: 'INV-2026' });
  const itemRef = adminDb.collection('items').doc();
  await itemRef.set({
    ownerId: uid, name: 'Count rice', sku: 'CNT-CAS', category: 'Synthetic',
    quantity: 10, price: 100, lowStockThreshold: 1, archived: false,
    createdAt: new Date(), updatedAt: new Date(),
  });
  const itemId = itemRef.id;
  const storedQty = async () => Number((await itemRef.get()).data().quantity);
  const sell = (quantity, requestId) =>
    realFetch(`${base}/api/v1/ledger/sales`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer synthetic' },
      body: JSON.stringify({ requestId, customerName: 'Walk-in', items: [{ itemId, quantity }], paid: true, paymentMethod: 'cash' }),
    });

  // 1. Owner opens the edit form: the form shows 10 and captures it.
  const openedQuantity = Number((await getDoc(doc(db, 'items', itemId))).data().quantity);
  assert.equal(openedQuantity, 10);

  // 2. A sale of 3 lands while the form is open: stored stock is now 7.
  const sale = await sell(3, 'cas-sale-1');
  assert.equal(sale.status, 200, await sale.clone().text());
  assert.equal(await storedQty(), 7);

  // 3. Owner saves a count of 12. The client must send expectedFrom = 10.
  await assert.rejects(
    () => store.updateInventoryItem(itemId, { name: 'Count rice', quantity: 12 }, { openedQuantity }),
    (err) => err.code === 'shonchoy/stock-conflict' && err.status === 409
  );
  assert.equal(sent.at(-1).expectedFrom, 10, 'client sends the opened quantity, not a re-read');
  assert.equal(sent.at(-1).reason, 'count');
  assert.equal(await storedQty(), 7, 'the sale is not overwritten by the stale count');

  // 3b. Metadata-only save (quantity field unchanged at 10) sends no count and
  // leaves the sale's stock alone.
  const sentBefore = sent.length;
  await store.updateInventoryItem(itemId, { name: 'Count rice 5kg', quantity: 10 }, { openedQuantity });
  assert.equal(sent.length, sentBefore, 'no stock adjustment for an unchanged quantity');
  assert.equal(await storedQty(), 7);
  assert.equal((await itemRef.get()).data().name, 'Count rice 5kg');

  // 3c. The +/- control on a row that showed 10, clicked after the sale, also
  // conflicts instead of overwriting.
  await assert.rejects(
    () => store.updateInventoryItem(itemId, { quantity: 11 }, { openedQuantity: 10 }),
    (err) => err.code === 'shonchoy/stock-conflict' && err.status === 409
  );
  assert.equal(await storedQty(), 7);

  // Conflict text asks the owner to count again, in both languages.
  const conflict = Object.assign(new Error('x'), { code: 'shonchoy/stock-conflict' });
  assert.match(errorMessage(conflict, 'en'), /count again/i);
  assert.match(errorMessage(conflict, 'bn'), /আবার গণনা/);

  // 4. Recount: owner reopens the form, which now shows 7, and saves 12.
  const reopened = await storedQty();
  await store.updateInventoryItem(itemId, { quantity: 12 }, { openedQuantity: reopened });
  assert.equal(sent.at(-1).expectedFrom, 7);
  assert.equal(await storedQty(), 12);

  // 5. Normal path, no sale in between: opened 12, save 15.
  await store.updateInventoryItem(itemId, { quantity: 15 }, { openedQuantity: 12 });
  assert.equal(await storedQty(), 15);

  // 6. +/- control on a row showing 15: +1 with no sale in between.
  await store.updateInventoryItem(itemId, { quantity: 16 }, { openedQuantity: 15 });
  assert.equal(await storedQty(), 16);

  // 7. Missing opened quantity fails closed and writes nothing.
  const before = sent.length;
  await assert.rejects(
    () => store.updateInventoryItem(itemId, { quantity: 20 }),
    (err) => err.code === 'shonchoy/stock-count-missing-opened'
  );
  assert.equal(sent.length, before);
  assert.equal(await storedQty(), 16);

  const movements = await adminDb.collection('stockMovements').where('ownerId', '==', uid).get();
  const counts = movements.docs.map((d) => d.data()).filter((m) => m.reason === 'count');
  assert.equal(counts.length, 3, 'only the three successful counts are recorded');
});
