// B7: stock count versus a sale, from the browser store (updateInventoryItem in
// services/entityWrites.ts), against the loopback Firestore emulator and the
// real Express ledger routes. Synthetic owners only.
//
// This pins CURRENT MAIN (82c0ac3): the client re-reads the item at save time
// and sends that quantity as expectedFrom, so a sale that landed while the
// count form was open is overwritten by the stale count instead of refused.
// Draft #108 (tests/stock-count-cas.integration.mjs) changes this so the client
// sends the quantity shown when the form opened and the server answers 409.
// When #108 lands, this file should be dropped in favour of #108's test.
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

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';
const port = Number(host.split(':')[1]);

test('stock count from the client after a sale: current main re-reads at save and overwrites the sale; #108 will return 409', async (t) => {
  const uid = 'count' + crypto.randomUUID().replace(/-/g, '');
  const adminApp = initAdminApp({ projectId }, `stock-count-main-${crypto.randomUUID()}`);
  const adminDb = getAdminFirestore(adminApp);
  const expressApp = await createApp({
    env: { ...process.env, NODE_ENV: 'test', FIRESTORE_EMULATOR_HOST: host },
    adminApp,
    database: adminDb,
    rateLimitStore: createMemoryRateLimitStore(),
    serveSpa: false,
    adminAuth: { verifyIdToken: async () => ({ uid, email_verified: true }) },
  });
  const server = expressApp.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  const clientApp = initClientApp({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
  const db = getFirestore(clientApp);
  connectFirestoreEmulator(db, '127.0.0.1', port, { mockUserToken: { sub: uid, email_verified: true } });

  const realFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = (input, init) => {
    const url = typeof input === 'string' && input.startsWith('/') ? base + input : input;
    if (typeof input === 'string' && input.includes('/stock-adjustments')) sent.push(JSON.parse(init.body));
    return realFetch(url, init);
  };
  t.after(async () => {
    globalThis.fetch = realFetch;
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    await terminate(db).catch(() => undefined);
    await deleteApp(adminApp).catch(() => undefined);
  });

  globalThis.b7StockCountFixture = {
    db,
    auth: { currentUser: { uid, getIdToken: async () => 'synthetic-token' } },
    OperationType: {},
    handleFirestoreError(e) { throw e; },
  };
  registerHooks({ resolve(spec, ctx, next) {
    if (spec === './firebase' && /\/(firestoreStore|entityWrites)\.ts$/.test(ctx.parentURL || '')) return {
      url: 'data:text/javascript,export const {db,auth,OperationType,handleFirestoreError}=globalThis.b7StockCountFixture',
      shortCircuit: true };
    return next(spec, ctx);
  } });
  await import('../services/firestoreStore.ts');
  const store = await import('../services/entityWrites.ts');

  await adminDb.doc(`users/${uid}`).set({ invoicePrefix: 'INV-2026' });
  const itemRef = adminDb.collection('items').doc();
  await itemRef.set({
    ownerId: uid, name: 'Count rice', sku: 'CNT-MAIN', category: 'Synthetic',
    quantity: 10, price: 100, lowStockThreshold: 1, archived: false,
    createdAt: new Date(), updatedAt: new Date(),
  });
  const itemId = itemRef.id;
  const storedQty = async () => Number((await itemRef.get()).data().quantity);
  const sell = (quantity, requestId) => realFetch(`${base}/api/v1/ledger/sales`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer synthetic' },
    body: JSON.stringify({ requestId, customerName: 'Walk-in', items: [{ itemId, quantity }], paid: true, paymentMethod: 'cash' }),
  });

  // 1. The owner opens the edit form, which shows 10.
  const openedQuantity = Number((await getDoc(doc(db, 'items', itemId))).data().quantity);
  assert.equal(openedQuantity, 10);

  // 2. A sale of 3 lands while the form is open: stored stock is now 7.
  const sale = await sell(3, 'main-sale-1');
  assert.equal(sale.status, 200, await sale.clone().text());
  assert.equal(await storedQty(), 7);

  // 3. The owner saves a count of 12 from the form that showed 10.
  await store.updateInventoryItem(itemId, { name: 'Count rice', quantity: 12 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].reason, 'count');
  assert.equal(sent[0].expectedFrom, 7, 'current main sends the re-read quantity (7), not the opened 10');
  assert.equal(await storedQty(), 12, 'current main: the stale count lands and the sale is no longer reflected (see #108)');

  // 4. The server itself does refuse a stale count when expectedFrom is the opened quantity.
  const stale = await realFetch(`${base}/api/v1/ledger/stock-adjustments`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer synthetic' },
    body: JSON.stringify({ requestId: 'main-stale-1', itemId, reason: 'count', expectedFrom: openedQuantity, quantity: 11 }),
  });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).code, 'shonchoy/stock-conflict');
  assert.equal(await storedQty(), 12);

  // 5. A count with no sale in between saves normally.
  await store.updateInventoryItem(itemId, { quantity: 15 });
  assert.equal(sent.at(-1).expectedFrom, 12);
  assert.equal(await storedQty(), 15);
});
