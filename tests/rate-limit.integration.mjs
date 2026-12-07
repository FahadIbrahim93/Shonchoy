import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createServer } from 'node:http';
import { initializeApp as adminApp, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getFirestore as adminStore, Timestamp } from 'firebase-admin/firestore';
import { createFirestoreRateLimitStore, createRateLimiter } from '../server/httpGuards.ts';
import { createApp } from '../server/app.ts';

// Design §7 / C7 on the emulator: the Firestore fixed-window limiter is shared
// across instances and restarts, counts exactly under concurrency, and runs in
// its own short transaction outside the ledger transaction.
const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const admin = adminApp({ projectId: 'demo-shonchoy' }, 'admin-rate-limit');
const db = adminStore(admin);
after(() => deleteAdmin(admin));

function response() {
  const res = { headers: {}, statusCode: 200 };
  res.setHeader = (k, v) => { res.headers[k] = v; };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (b) => { res.body = b; res.done?.(); return res; };
  return res;
}
// These checks are about counting, not the store timeout (tested in
// http-guards.test.mjs). The emulator's first Admin call and 10-way contention
// on one bucket can exceed the 1.5 s production default, which would turn
// "counted" into "timed out", so the limiter gets a generous timeout here.
const COUNTING_TIMEOUT_MS = 30_000;
const run = (mw, uid) => new Promise((resolve) => {
  const res = response();
  res.done = () => resolve({ passed: false, res });
  mw({ uid }, res, () => resolve({ passed: true, res }));
});

test('the 6th restore in the window is refused after a simulated restart (two limiter instances, one Firestore)', async () => {
  const uid = 'rl-' + crypto.randomUUID().slice(0, 8);
  const make = () => createRateLimiter({ windowMs: 10 * 60_000, max: 5, scope: 'restore', failPolicy: 'closed',
    store: createFirestoreRateLimitStore(db), key: (req) => req.uid, now: () => 1_000_000, timeoutMs: COUNTING_TIMEOUT_MS });
  const first = make();
  for (let i = 0; i < 5; i++) assert.equal((await run(first, uid)).passed, true);
  const restarted = make();
  const sixth = await run(restarted, uid);
  assert.equal(sixth.passed, false);
  assert.equal(sixth.res.statusCode, 429);
  assert.equal((await run(restarted, uid + 'x')).passed, true, 'per owner');
});

test('concurrent calls are counted exactly: 10 at once against a limit of 5 let 5 through', async () => {
  const uid = 'rl-' + crypto.randomUUID().slice(0, 8);
  const limiter = createRateLimiter({ windowMs: 60_000, max: 5, scope: 'sale', failPolicy: 'open',
    store: createFirestoreRateLimitStore(db), key: (req) => req.uid, now: () => 5_000_000, timeoutMs: COUNTING_TIMEOUT_MS });
  const results = await Promise.all(Array.from({ length: 10 }, () => run(limiter, uid)));
  assert.equal(results.filter((r) => r.passed).length, 5);
  const bucket = await db.collection('rateLimits').doc(`${uid}_sale_${Math.floor(5_000_000 / 60_000)}`).get();
  assert.equal(bucket.get('count'), 5);
  assert.ok(bucket.get('expiresAt') instanceof Timestamp);
});

test('the limiter write is its own transaction: it counts a sale the ledger then refuses, and leaves no trace in the ledger', async () => {
  const uid = 'rl-' + crypto.randomUUID().slice(0, 8);
  const app = await createApp({
    env: { NODE_ENV: 'production' },
    deps: { verifyIdToken: async () => ({ uid, email_verified: true }), db: () => db, now: () => 9_000_000, rateLimitTimeoutMs: COUNTING_TIMEOUT_MS },
  });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/ledger/sales`, {
      method: 'POST', headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
      body: JSON.stringify({ requestId: 'rl-missing-item-1', customerName: 'Nobody', items: [{ itemId: 'missing-item', quantity: 1 }], paid: false }),
    });
    assert.equal(res.status, 404);
    const bucket = await db.collection('rateLimits').doc(`${uid}_sale_${Math.floor(9_000_000 / 60_000)}`).get();
    assert.equal(bucket.get('count'), 1, 'counted even though the ledger transaction wrote nothing');
    assert.equal((await db.collection('invoices').where('ownerId', '==', uid).get()).size, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
