// B7: limiter counting and limiter stall/failure on the loopback Firestore
// emulator. Synthetic owners only.
//
// Restores two checks from the unmerged feat/ledger-b2-followups branch
// (a6feabc, tests/rate-limit.integration.mjs): concurrent calls are counted
// exactly, and the limiter write is its own transaction that counts a sale the
// ledger then refuses. tests/rate-limit.integration.mjs on main stays as is.
//
// Stall: main has no timeout around the shared limiter store (draft B3 adds a
// 1.5 s timeout). The stall test pins CURRENT MAIN: a sale waits for a hanging
// store instead of falling back. When B3 lands, it must change to expect the
// fallback within about 1.5 s.
process.env.TZ = 'Asia/Dhaka';
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { once } from 'node:events';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { createFirestoreRateLimitStore, createRateLimiter } from '../server/httpGuards.ts';
import { createApp } from '../server/app.ts';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';
const admin = initializeApp({ projectId }, `rate-limit-extra-${crypto.randomUUID()}`);
const db = getFirestore(admin);
after(() => deleteApp(admin));

function response() {
  const res = { headers: {}, statusCode: 200, body: undefined };
  res.setHeader = (name, value) => { res.headers[name] = value; };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.body = body; res.done?.(); return res; };
  return res;
}
const run = (mw, uid) => new Promise((resolve) => {
  const res = response();
  res.done = () => resolve({ passed: false, res });
  mw({ uid }, res, () => resolve({ passed: true, res }));
});
const rand = () => 'rlx-' + crypto.randomUUID().slice(0, 8);

async function serve(options) {
  const app = await createApp({ env: { ...process.env, NODE_ENV: 'test' }, serveSpa: false, ...options });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}
const postSale = (base, body) => fetch(`${base}/api/v1/ledger/sales`, {
  method: 'POST', headers: { authorization: 'Bearer synthetic', 'content-type': 'application/json' }, body: JSON.stringify(body),
});

test('concurrent calls are counted exactly: 10 at once against a limit of 5 let 5 through', async () => {
  const uid = rand();
  const now = 5_000_000;
  const limiter = createRateLimiter({
    windowMs: 60_000, max: 5, scope: 'sale', onStoreError: 'fail-open',
    store: createFirestoreRateLimitStore(db), key: (req) => req.uid, now: () => now,
  });
  const results = await Promise.all(Array.from({ length: 10 }, () => run(limiter, uid)));
  assert.equal(results.filter((r) => r.passed).length, 5);
  assert.equal(results.filter((r) => !r.passed && r.res.statusCode === 429).length, 5);
  const buckets = (await db.collection('rateLimits').get()).docs.filter((d) => d.id.startsWith(`${uid}_sale_`));
  assert.equal(buckets.length, 1);
  assert.equal(buckets[0].get('count'), 5);
  assert.ok(buckets[0].get('expiresAt') instanceof Timestamp);
});

test('the limiter write is its own transaction: it counts a sale the ledger then refuses, and leaves no trace in the ledger', async () => {
  const uid = rand();
  const now = 9_000_000;
  const { server, base } = await serve({
    adminApp: admin, database: db, rateLimitNow: () => now,
    adminAuth: { verifyIdToken: async () => ({ uid, email_verified: true }) },
  });
  try {
    const res = await postSale(base, { requestId: 'rlx-missing-item-1', customerName: 'Nobody', items: [{ itemId: 'missing-item', quantity: 1 }], paid: false });
    assert.equal(res.status, 404, await res.clone().text());
    const bucket = await db.collection('rateLimits').doc(`${uid}_sale_${Math.floor(now / 60_000)}`).get();
    assert.equal(bucket.get('count'), 1, 'counted even though the ledger transaction wrote nothing');
    assert.equal((await db.collection('invoices').where('ownerId', '==', uid).get()).size, 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('limiter store failure through the sale route: the till keeps selling on the bounded local fallback', async () => {
  const uid = rand();
  const failing = { async consume() { throw new Error('synthetic Firestore outage'); } };
  const { server, base } = await serve({
    adminApp: admin, database: db, rateLimitStore: failing,
    adminAuth: { verifyIdToken: async () => ({ uid, email_verified: true }) },
  });
  try {
    const res = await postSale(base, { requestId: 'rlx-outage-1', customerName: 'Nobody', items: [{ itemId: 'missing-item', quantity: 1 }], paid: false });
    assert.equal(res.status, 404, 'fail-open sale reaches the ledger during a limiter outage');
    const restore = await fetch(`${base}/api/v1/restore`, {
      method: 'POST', headers: { authorization: 'Bearer synthetic', 'content-type': 'application/json' }, body: '{}',
    });
    assert.equal(restore.status, 503, 'fail-closed restore is refused during a limiter outage');
    assert.equal((await restore.json()).code, 'shonchoy/rate-limit-unavailable');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('limiter store stall on the sale route: current main waits for the store; B3 will time out after about 1.5 s', { timeout: 30_000 }, async () => {
  const uid = rand();
  let release;
  const hanging = { consume: () => new Promise((resolve) => { release = () => resolve({ ok: true }); }) };
  const { server, base } = await serve({
    adminApp: admin, database: db, rateLimitStore: hanging,
    adminAuth: { verifyIdToken: async () => ({ uid, email_verified: true }) },
  });
  try {
    let settled = false;
    const pending = postSale(base, { requestId: 'rlx-stall-1', customerName: 'Nobody', items: [{ itemId: 'missing-item', quantity: 1 }], paid: false })
      .then((res) => { settled = true; return res; });
    await new Promise((resolve) => setTimeout(resolve, 3000));
    assert.equal(settled, false, 'current main: the sale is still waiting after 3 s while the limiter store hangs (see B3)');
    release();
    const res = await pending;
    assert.equal(res.status, 404, 'once the store answers, the sale reaches the ledger');
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});
