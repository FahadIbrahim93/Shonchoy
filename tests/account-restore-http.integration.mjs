// HTTP restore route checks for the Account restore control (A4), run by
// scripts/test-auth-ci.sh with real Auth-emulator ID tokens. Synthetic owners only.
process.env.TZ = 'Asia/Dhaka';
import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { createApp } from '../server/app.ts';
import { createMemoryRateLimitStore } from '../server/httpGuards.ts';

const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
assert.match(firestoreHost ?? '', /^127\.0\.0\.1:\d+$/, 'Firestore emulator required.');
assert.match(authHost ?? '', /^127\.0\.0\.1:\d+$/, 'Auth emulator required.');
const projectId = 'demo-shonchoy';
const COLLECTIONS = ['items', 'customers', 'invoices', 'payments', 'creditNotes'];

async function createVerifiedUser() {
  const base = `http://${authHost}/identitytoolkit.googleapis.com/v1`;
  const email = `restore-http-${crypto.randomUUID()}@shonchoy.test`;
  const body = JSON.stringify({ email, password: 'synthetic-pass', returnSecureToken: true });
  const headers = { 'content-type': 'application/json' };
  const signUp = await fetch(`${base}/accounts:signUp?key=demo`, { method: 'POST', headers, body }).then((r) => r.json());
  assert.ok(signUp.localId, JSON.stringify(signUp.error || signUp));
  const verified = await fetch(`${base}/projects/${projectId}/accounts:update`, {
    method: 'POST', headers: { ...headers, authorization: 'Bearer owner' },
    body: JSON.stringify({ localId: signUp.localId, emailVerified: true }),
  });
  assert.equal(verified.status, 200);
  const signedIn = await fetch(`${base}/accounts:signInWithPassword?key=demo`, { method: 'POST', headers, body }).then((r) => r.json());
  assert.ok(signedIn.idToken);
  return { uid: signUp.localId, idToken: signedIn.idToken };
}

function backupFor(uid, tag) {
  const at = '2026-12-01T04:00:00.000Z';
  return {
    version: 2, exportedAt: at, businessProfile: { uid },
    items: [{ id: `itm-${tag}`, name: 'Restore rice', sku: `SKU-${tag}`, category: 'Synthetic', quantity: 8, price: 100, lowStockThreshold: 1, updatedAt: at }],
    customers: [{ id: `cus-${tag}`, name: 'Restore Buyer', phone: '01700000000', currentAddress: 'Dhaka', addressHistory: [], createdAt: at, updatedAt: at }],
    invoices: [{
      id: `inv-${tag}`, invoiceNumber: 'INV-2026-1001', customerId: `cus-${tag}`, customerName: 'Restore Buyer',
      items: [{ itemId: `itm-${tag}`, name: 'Restore rice', sku: `SKU-${tag}`, quantity: 2, price: 100 }],
      subtotal: 200, vatRate: 0, vat: 0, total: 200, paid: true, amountPaid: 200, paymentMethod: 'cash', createdAt: at,
    }],
    payments: [], creditNotes: [],
  };
}

async function ownerState(db, uid) {
  const out = {};
  for (const name of COLLECTIONS) out[name] = (await db.collection(name).where('ownerId', '==', uid).get()).size;
  out.restores = (await db.collection(`users/${uid}/restores`).get()).size;
  return out;
}
const NOTHING = { items: 0, customers: 0, invoices: 0, payments: 0, creditNotes: 0, restores: 0 };

test('restore route: success, retry, wrong owner, non-empty, validation, malformed, oversized, expired auth', async (t) => {
  const adminApp = initializeApp({ projectId }, `restore-http-${crypto.randomUUID()}`);
  const database = getFirestore(adminApp);
  const expressApp = await createApp({
    env: { ...process.env, NODE_ENV: 'test', FIRESTORE_EMULATOR_HOST: firestoreHost, FIREBASE_AUTH_EMULATOR_HOST: authHost },
    adminApp, adminAuth: getAuth(adminApp), database,
    rateLimitStore: createMemoryRateLimitStore(), serveSpa: false,
  });
  const server = expressApp.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}/api/v1/restore`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await deleteApp(adminApp).catch(() => undefined);
  });
  const post = (token, body, raw) => fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: raw ?? JSON.stringify(body),
  });
  const tag = () => crypto.randomUUID().slice(0, 8);

  await t.test('successful restore, then a retried restore is a no-op', async () => {
    const owner = await createVerifiedUser();
    const backup = backupFor(owner.uid, tag());
    const first = await post(owner.idToken, backup);
    assert.equal(first.status, 200, await first.clone().text());
    assert.deepEqual(await first.json(), { restored: true });
    const after = await ownerState(database, owner.uid);
    assert.deepEqual(after, { ...NOTHING, items: 1, customers: 1, invoices: 1, restores: 1 });
    const retry = await post(owner.idToken, backup);
    assert.equal(retry.status, 200);
    assert.deepEqual(await retry.json(), { restored: false });
    assert.deepEqual(await ownerState(database, owner.uid), after);
  });

  await t.test('wrong owner: the token owner decides, not the file', async () => {
    const a = await createVerifiedUser();
    const b = await createVerifiedUser();
    const res = await post(b.idToken, backupFor(a.uid, tag()));
    assert.equal(res.status, 409);
    assert.match((await res.json()).error, /belonging to this shop/);
    assert.deepEqual(await ownerState(database, a.uid), NOTHING);
    assert.deepEqual(await ownerState(database, b.uid), NOTHING);
  });

  await t.test('non-empty destination is refused', async () => {
    const owner = await createVerifiedUser();
    await database.collection('customers').doc(`live-${owner.uid}`).set({ ownerId: owner.uid, name: 'Live', phone: '', currentAddress: '', addressHistory: [] });
    const before = await ownerState(database, owner.uid);
    const res = await post(owner.idToken, backupFor(owner.uid, tag()));
    assert.equal(res.status, 409);
    assert.match((await res.json()).error, /empty shop ledger/);
    assert.deepEqual(await ownerState(database, owner.uid), before);
  });

  await t.test('failed validation and malformed JSON write nothing', async () => {
    const owner = await createVerifiedUser();
    const bad = backupFor(owner.uid, tag());
    bad.invoices[0].total = 999;
    assert.equal((await post(owner.idToken, bad)).status, 409);
    assert.equal((await post(owner.idToken, null, '{not json')).status, 400);
    assert.deepEqual(await ownerState(database, owner.uid), NOTHING);
  });

  await t.test('oversized body is refused with 413 and writes nothing', async () => {
    const owner = await createVerifiedUser();
    const raw = JSON.stringify({ ...backupFor(owner.uid, tag()), padding: 'a'.repeat(4 * 1024 * 1024) });
    assert.equal((await post(owner.idToken, null, raw)).status, 413);
    assert.deepEqual(await ownerState(database, owner.uid), NOTHING);
  });

  await t.test('missing or invalid (expired) session is refused with 401 and writes nothing', async () => {
    const owner = await createVerifiedUser();
    const backup = backupFor(owner.uid, tag());
    assert.equal((await post(null, backup)).status, 401);
    const forged = await post('expired.or.forged.token', backup);
    assert.equal(forged.status, 401);
    assert.match((await forged.json()).error, /expired/);
    assert.deepEqual(await ownerState(database, owner.uid), NOTHING);
  });
});
