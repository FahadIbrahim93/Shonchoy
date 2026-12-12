// Real Auth-emulator ID tokens against createApp ledger routes (design D5).
process.env.TZ = 'Asia/Dhaka';
import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { createApp } from '../server/app.ts';
import { createMemoryRateLimitStore } from '../server/httpGuards.ts';
import { dhakaDay } from '../services/dayEndReport.ts';
import { LEGAL_VERSION } from '../domain/legal.ts';

const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
assert.match(firestoreHost ?? '', /^127\.0\.0\.1:\d+$/, 'Firestore emulator required.');
assert.match(authHost ?? '', /^127\.0\.0\.1:\d+$/, 'Auth emulator required.');
const projectId = 'demo-shonchoy';

async function signIn(email, password) {
  const base = `http://${authHost}/identitytoolkit.googleapis.com/v1`;
  const signedIn = await fetch(`${base}/accounts:signInWithPassword?key=demo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  }).then((r) => r.json());
  assert.ok(signedIn.idToken, 'Auth emulator sign-in failed: ' + JSON.stringify(signedIn.error || signedIn));
  return signedIn;
}

async function createVerifiedUser(email, password) {
  const base = `http://${authHost}/identitytoolkit.googleapis.com/v1`;
  const signUp = await fetch(`${base}/accounts:signUp?key=demo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  }).then((r) => r.json());
  assert.ok(signUp.localId, 'Auth emulator sign-up failed: ' + JSON.stringify(signUp.error || signUp));
  const verified = await fetch(`${base}/projects/${projectId}/accounts:update`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
    body: JSON.stringify({ localId: signUp.localId, emailVerified: true }),
  });
  assert.equal(verified.status, 200);
  // Re-sign in so the ID token carries email_verified=true.
  const signedIn = await signIn(email, password);
  return { uid: signUp.localId, idToken: signedIn.idToken, email, password };
}

async function createUnverifiedUser(email, password) {
  const base = `http://${authHost}/identitytoolkit.googleapis.com/v1`;
  const signUp = await fetch(`${base}/accounts:signUp?key=demo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  }).then((r) => r.json());
  assert.ok(signUp.localId);
  return { uid: signUp.localId, idToken: signUp.idToken };
}

async function listen(app) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

test('Auth emulator tokens: valid sale, 401/403 cases, and cross-owner not-found', async (t) => {
  const adminApp = initializeApp({ projectId }, `auth-token-${crypto.randomUUID()}`);
  const adminAuth = getAuth(adminApp);
  const database = getFirestore(adminApp);
  const expressApp = await createApp({
    env: {
      ...process.env,
      NODE_ENV: 'test',
      FIRESTORE_EMULATOR_HOST: firestoreHost,
      FIREBASE_AUTH_EMULATOR_HOST: authHost,
    },
    adminApp,
    adminAuth,
    database,
    rateLimitStore: createMemoryRateLimitStore(),
    serveSpa: false,
  });
  const http = await listen(expressApp);
  t.after(async () => {
    await http.close();
    await deleteApp(adminApp).catch(() => undefined);
  });

  const ownerA = await createVerifiedUser(
    `a-${crypto.randomUUID()}@shonchoy.test`,
    'synthetic-pass-a'
  );
  const ownerB = await createVerifiedUser(
    `b-${crypto.randomUUID()}@shonchoy.test`,
    'synthetic-pass-b'
  );
  const unverified = await createUnverifiedUser(
    `u-${crypto.randomUUID()}@shonchoy.test`,
    'synthetic-pass-u'
  );

  const itemRef = database.collection('items').doc();
  await itemRef.set({
    ownerId: ownerA.uid,
    name: 'Auth widget',
    sku: 'AUTH-1',
    category: 'Synthetic',
    quantity: 5,
    price: 25,
    lowStockThreshold: 1,
    archived: false,
  });
  await database.doc(`users/${ownerA.uid}`).set({ invoicePrefix: 'INV-2026' });

  const saleBody = {
    requestId: `auth-sale-${crypto.randomUUID()}`,
    customerName: 'Token Buyer',
    items: [{ itemId: itemRef.id, quantity: 1 }],
    paid: false,
  };

  const missing = await fetch(`${http.url}/api/v1/ledger/sales`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(saleBody),
  });
  assert.equal(missing.status, 401);

  const forged = await fetch(`${http.url}/api/v1/ledger/sales`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: 'Bearer not-a-real-token',
    },
    body: JSON.stringify(saleBody),
  });
  assert.equal(forged.status, 401);

  const unverifiedRes = await fetch(`${http.url}/api/v1/ledger/sales`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${unverified.idToken}`,
    },
    body: JSON.stringify(saleBody),
  });
  assert.equal(unverifiedRes.status, 403);

  // A verified owner who has not accepted the current legal version cannot write,
  // and cannot restore a backup, but can still read reports.
  const json = (token) => ({ 'content-type': 'application/json', authorization: `Bearer ${token}` });
  const refused = await fetch(`${http.url}/api/v1/ledger/sales`, {
    method: 'POST',
    headers: json(ownerA.idToken),
    body: JSON.stringify(saleBody),
  });
  assert.equal(refused.status, 403);
  const refusedBody = await refused.json();
  assert.equal(refusedBody.code, 'shonchoy/consent-required');
  assert.equal(refusedBody.version, LEGAL_VERSION);
  const refusedRestore = await fetch(`${http.url}/api/v1/restore`, {
    method: 'POST',
    headers: json(ownerA.idToken),
    body: '{}',
  });
  assert.equal((await refusedRestore.json()).code, 'shonchoy/consent-required');
  assert.equal(refusedRestore.status, 403);
  const openRead = await fetch(`${http.url}/api/v1/ledger/reports/collections`, {
    headers: { authorization: `Bearer ${ownerA.idToken}` },
  });
  assert.equal(openRead.status, 200);

  for (const owner of [ownerA, ownerB]) {
    const accepted = await fetch(`${http.url}/api/v1/legal/consent`, {
      method: 'POST',
      headers: json(owner.idToken),
      body: JSON.stringify({ version: LEGAL_VERSION, locale: 'en' }),
    });
    assert.equal(accepted.status, 200, await accepted.text());
  }

  const ok = await fetch(`${http.url}/api/v1/ledger/sales`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${ownerA.idToken}`,
    },
    body: JSON.stringify(saleBody),
  });
  const salePayload = await ok.text();
  assert.equal(ok.status, 200, salePayload);
  const sale = JSON.parse(salePayload);
  assert.ok(sale.invoiceId);
  assert.match(sale.invoiceNumber, /^INV-2026-1001$/);

  const cross = await fetch(`${http.url}/api/v1/ledger/sales`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${ownerB.idToken}`,
    },
    body: JSON.stringify({
      requestId: `auth-cross-${crypto.randomUUID()}`,
      customerName: 'Intruder',
      items: [{ itemId: itemRef.id, quantity: 1 }],
      paid: false,
    }),
  });
  assert.equal(cross.status, 404);
  const crossBody = await cross.json();
  assert.equal(crossBody.code, 'shonchoy/not-found');

  const invoicesForB = await database
    .collection('invoices')
    .where('ownerId', '==', ownerB.uid)
    .get();
  assert.equal(invoicesForB.size, 0);

  const reportUrl = `${http.url}/api/v1/ledger/reports/day-end?day=${dhakaDay(new Date())}`;
  const anonymous = await fetch(reportUrl);
  assert.equal(anonymous.status, 401);

  const impossibleDay = await fetch(
    `${http.url}/api/v1/ledger/reports/day-end?day=2026-02-30`,
    { headers: { authorization: `Bearer ${ownerA.idToken}` } }
  );
  assert.equal(impossibleDay.status, 400);

  const ownerReport = await fetch(reportUrl, {
    headers: { authorization: `Bearer ${ownerA.idToken}` },
  });
  assert.equal(ownerReport.status, 200);
  const report = await ownerReport.json();
  assert.equal(report.day, dhakaDay(new Date()));
  assert.equal(report.invoiceCount, 1);
  assert.equal(report.salesTotal, 25);
  assert.equal(report.remainingOnDayInvoices, 25);

  const otherReport = await fetch(reportUrl, {
    headers: { authorization: `Bearer ${ownerB.idToken}` },
  });
  assert.equal(otherReport.status, 200);
  assert.equal((await otherReport.json()).invoiceCount, 0);

  const collectionsUrl = `${http.url}/api/v1/ledger/reports/collections`;
  const anonymousCollections = await fetch(collectionsUrl);
  assert.equal(anonymousCollections.status, 401);

  const ownerCollections = await fetch(collectionsUrl, {
    headers: { authorization: `Bearer ${ownerA.idToken}` },
  });
  assert.equal(ownerCollections.status, 200);
  const collections = await ownerCollections.json();
  // The unpaid sale above recorded no receipt.
  assert.deepEqual(collections.collectedByMethod, { cash: 0, bkash: 0, nagad: 0 });
  assert.deepEqual(collections.refundedByMethod, { cash: 0, bkash: 0, nagad: 0 });
  assert.equal(collections.netTotal, 0);
});

test('report endpoints share a per-owner rate limit', async (t) => {
  const adminApp = initializeApp({ projectId }, `report-limit-${crypto.randomUUID()}`);
  const adminAuth = getAuth(adminApp);
  const database = getFirestore(adminApp);
  const expressApp = await createApp({
    env: {
      ...process.env,
      NODE_ENV: 'test',
      FIRESTORE_EMULATOR_HOST: firestoreHost,
      FIREBASE_AUTH_EMULATOR_HOST: authHost,
    },
    adminApp,
    adminAuth,
    database,
    rateLimitStore: createMemoryRateLimitStore(),
    rateLimitNow: () => 1_700_000_000_000,
    serveSpa: false,
  });
  const http = await listen(expressApp);
  t.after(async () => {
    await http.close();
    await deleteApp(adminApp).catch(() => undefined);
  });

  const owner = await createVerifiedUser(
    `limit-${crypto.randomUUID()}@shonchoy.test`,
    'synthetic-pass-limit'
  );
  const headers = { authorization: `Bearer ${owner.idToken}` };
  const collectionsUrl = `${http.url}/api/v1/ledger/reports/collections`;
  for (let call = 1; call <= 60; call += 1) {
    const allowed = await fetch(collectionsUrl, { headers });
    assert.equal(allowed.status, 200, `collections call ${call}`);
  }

  // The second report route shares the same bucket, so it is refused too.
  const refused = await fetch(
    `${http.url}/api/v1/ledger/reports/day-end?day=${dhakaDay(new Date())}`,
    { headers }
  );
  assert.equal(refused.status, 429);
  assert.equal((await refused.json()).code, 'shonchoy/rate-limited');
  assert.ok(refused.headers.get('retry-after'));
});
