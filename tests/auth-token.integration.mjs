import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { createServer } from 'node:http';
import { initializeApp as adminApp, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { createApp } from '../server/app.ts';

// Real ID tokens from the Auth emulator (pinned firebase-tools@15.38.1,
// loopback, demo-shonchoy), verified by the exported app's own guard and
// verifyIdToken path: createApp() with no injected dependencies. Run by
// scripts/test-auth-ci.sh, not by test:emulator.
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const fsHost = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(authHost ?? '', /^127\.0\.0\.1:\d+$/, 'A loopback Auth emulator is required.');
assert.match(fsHost ?? '', /^127\.0\.0\.1:\d+$/, 'A loopback Firestore emulator is required.');
const projectId = 'demo-shonchoy';
const fixture = adminApp({ projectId }, 'auth-token-fixture');
const adminAuth = getAuth(fixture);
const db = getFirestore(fixture);
let server;
let base;

async function identity(path, body) {
  const res = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/${path}?key=demo-api-key`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const json = await res.json();
  assert.equal(res.status, 200, JSON.stringify(json));
  return json;
}
async function user(label, { verified = true } = {}) {
  const email = `${label}-${crypto.randomUUID().slice(0, 8)}@example.invalid`;
  const password = 'synthetic-' + crypto.randomUUID();
  const created = await identity('accounts:signUp', { email, password, returnSecureToken: true });
  if (verified) await adminAuth.updateUser(created.localId, { emailVerified: true });
  const signedIn = await identity('accounts:signInWithPassword', { email, password, returnSecureToken: true });
  return { uid: created.localId, token: signedIn.idToken };
}
function reforge(token, claims) {
  const [header, payload, signature] = token.split('.');
  const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  return [header, Buffer.from(JSON.stringify({ ...decoded, ...claims })).toString('base64url'), signature ?? ''].join('.');
}
const post = (path, token, body) => fetch(base + path, {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body ?? {}),
});

before(async () => {
  // No deps: createApp runs the #25 guard (emulator target) and real verifyIdToken.
  const app = await createApp();
  server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await deleteAdmin(fixture);
});

async function shopFor(owner) {
  const now = Timestamp.now();
  await db.doc(`users/${owner.uid}`).set({ uid: owner.uid, invoicePrefix: 'INV-2026', defaultVatRate: 0, createdAt: now, updatedAt: now });
  const itemId = `rice-${owner.uid}`;
  await db.doc(`items/${itemId}`).set({ ownerId: owner.uid, name: 'Rice', sku: 'RICE', category: 'General', quantity: 5, price: 250, lowStockThreshold: 1, createdAt: now, updatedAt: now });
  return itemId;
}

test('real tokens: valid 200; missing, forged, expired and wrong-project 401; unverified 403', async () => {
  const a = await user('owner-a');
  const itemId = await shopFor(a);
  const body = { requestId: 'token-sale-1', customerName: 'Token Buyer', items: [{ itemId, quantity: 1 }], paid: false };
  const ok = await post('/api/v1/ledger/sales', a.token, body);
  assert.equal(ok.status, 200, await ok.clone().text());
  assert.equal((await ok.json()).invoiceNumber, 'INV-2026-1001');

  assert.equal((await post('/api/v1/ledger/sales', null, body)).status, 401);
  assert.equal((await post('/api/v1/ledger/sales', 'not-a-token', body)).status, 401);
  const now = Math.floor(Date.now() / 1000);
  assert.equal((await post('/api/v1/ledger/sales', reforge(a.token, { exp: now - 3600, iat: now - 7200, auth_time: now - 7200 }), body)).status, 401, 'expired');
  assert.equal((await post('/api/v1/ledger/sales', reforge(a.token, { aud: 'other-project', iss: 'https://securetoken.google.com/other-project' }), body)).status, 401, 'wrong project');
  assert.equal((await post('/api/v1/ledger/sales', reforge(a.token, { email_verified: true, sub: 'someone-else', user_id: 'someone-else' }), body)).status, 401, 'tampered claims');

  const unverified = await user('owner-u', { verified: false });
  const refused = await post('/api/v1/ledger/sales', unverified.token, body);
  assert.equal(refused.status, 403);
  assert.equal((await db.doc(`items/${itemId}`).get()).get('quantity'), 4, 'only the valid sale moved stock');
});

test("owner B's real token cannot sell A's item, pay A's invoice or cancel A's invoice; nothing is written", async () => {
  const a = await user('owner-a2');
  const b = await user('owner-b2');
  const itemId = await shopFor(a);
  await shopFor(b);
  const invoice = await (await post('/api/v1/ledger/sales', a.token, { requestId: 'a-sale-1', customerName: 'A Buyer', items: [{ itemId, quantity: 1 }], paid: false })).json();

  const sell = await post('/api/v1/ledger/sales', b.token, { requestId: 'b-steal-sale', customerName: 'B Buyer', items: [{ itemId, quantity: 1 }], paid: false });
  const pay = await post('/api/v1/ledger/payments', b.token, { invoiceId: invoice.id, method: 'cash', transactionId: 'B-STEAL-1', amount: 1 });
  const cancel = await post(`/api/v1/ledger/invoices/${invoice.id}/cancel`, b.token, { requestId: 'b-cancel', reason: 'Not mine' });
  for (const res of [sell, pay, cancel]) {
    assert.equal(res.status, 404);
    assert.equal((await res.json()).code, 'shonchoy/not-found');
  }
  const naming = await post('/api/v1/ledger/sales', b.token, { requestId: 'b-naming-sale', ownerId: a.uid, customerName: 'B Buyer', items: [{ itemId, quantity: 1 }], paid: false });
  assert.equal(naming.status, 400, 'a body ownerId is refused');
  assert.equal((await db.doc(`items/${itemId}`).get()).get('quantity'), 4);
  const stored = await db.doc(`invoices/${invoice.id}`).get();
  assert.equal(stored.get('cancelled'), undefined);
  assert.equal(stored.get('amountPaid'), undefined);
  assert.equal((await db.collection('payments').where('ownerId', '==', b.uid).get()).size, 0);
  assert.equal((await db.collection('invoices').where('ownerId', '==', b.uid).get()).size, 0);
});
