// Shared Firestore rate-limit store against a disposable loopback emulator.
process.env.TZ = 'Asia/Dhaka';
import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import {
  createFirestoreRateLimitStore,
  createRateLimiter,
} from '../server/httpGuards.ts';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';

function response() {
  const res = { headers: {}, statusCode: 200, body: undefined };
  res.setHeader = (name, value) => {
    res.headers[name] = value;
  };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body) => {
    res.body = body;
    return res;
  };
  return res;
}

const run = async (middleware, req) => {
  const res = response();
  let passed = false;
  await new Promise((resolve) => {
    const finish = () => resolve();
    const json = res.json;
    res.json = (body) => {
      json(body);
      finish();
      return res;
    };
    middleware(req, res, () => {
      passed = true;
      finish();
    });
  });
  return { res, passed };
};

test('Firestore rate limits survive a simulated restart and honor fail policies', async (t) => {
  // Independent Admin apps and store wrappers model separate server instances.
  const firstApp = initializeApp({ projectId }, `rate-limit-first-${crypto.randomUUID()}`);
  const restartedApp = initializeApp({ projectId }, `rate-limit-restarted-${crypto.randomUUID()}`);
  t.after(async () => {
    await Promise.all([
      deleteApp(firstApp).catch(() => undefined),
      deleteApp(restartedApp).catch(() => undefined),
    ]);
  });
  const firstStore = createFirestoreRateLimitStore(getFirestore(firstApp));
  const restartedStore = createFirestoreRateLimitStore(getFirestore(restartedApp));
  let now = 1_700_000_000_000;

  const first = createRateLimiter({
    windowMs: 10 * 60_000,
    max: 5,
    scope: 'restore',
    store: firstStore,
    now: () => now,
    key: (req) => req.key,
  });
  const restarted = createRateLimiter({
    windowMs: 10 * 60_000,
    max: 5,
    scope: 'restore',
    store: restartedStore,
    now: () => now,
    key: (req) => req.key,
  });

  for (let i = 0; i < 5; i += 1) {
    assert.equal((await run(first, { key: 'owner-1' })).passed, true);
  }
  const sixth = await run(restarted, { key: 'owner-1' });
  assert.equal(sixth.passed, false, 'the 6th restore is refused after a simulated restart');
  assert.equal(sixth.res.statusCode, 429);
  assert.equal((await run(restarted, { key: 'owner-2' })).passed, true);

  const failingStore = {
    async consume() {
      throw new Error('firestore unavailable');
    },
  };
  const saleOpen = createRateLimiter({
    windowMs: 60_000,
    max: 1,
    scope: 'sale',
    store: failingStore,
    onStoreError: 'fail-open',
    key: (req) => req.key,
  });
  assert.equal((await run(saleOpen, { key: 'till' })).passed, true);

  const restoreClosed = createRateLimiter({
    windowMs: 10 * 60_000,
    max: 1,
    scope: 'restore',
    store: failingStore,
    onStoreError: 'fail-closed',
    key: (req) => req.key,
  });
  const closed = await run(restoreClosed, { key: 'till' });
  assert.equal(closed.passed, false);
  assert.equal(closed.res.statusCode, 503);
  assert.equal(closed.res.body.code, 'shonchoy/rate-limit-unavailable');
});
