import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMemoryRateLimitStore,
  createRateLimiter,
  RATE_LIMIT_STORE_TIMEOUT_MS,
  securityHeaders,
} from '../server/httpGuards.ts';

function response() {
  const res = { headers: {}, statusCode: 200, body: undefined };
  res.setHeader = (name, value) => { res.headers[name] = value; };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.body = body; return res; };
  return res;
}
const run = async (middleware, req) => {
  const res = response();
  let passed = false;
  let err;
  await new Promise((resolve) => {
    const finish = () => resolve();
    const json = res.json;
    res.json = (body) => {
      json(body);
      finish();
      return res;
    };
    middleware(req, res, (error) => {
      err = error;
      passed = !error;
      finish();
    });
  });
  return { res, passed, err };
};

test('the limiter allows max requests per key per window, then answers 429', async () => {
  let now = 0;
  const limit = createRateLimiter({
    windowMs: 1000,
    max: 2,
    scope: 'restore',
    key: (req) => req.key,
    now: () => now,
  });
  assert.equal((await run(limit, { key: 'a' })).passed, true);
  assert.equal((await run(limit, { key: 'a' })).passed, true);
  const third = await run(limit, { key: 'a' });
  assert.equal(third.passed, false);
  assert.equal(third.res.statusCode, 429);
  assert.equal(third.res.headers['Retry-After'], '1');
  assert.equal((await run(limit, { key: 'b' })).passed, true, 'keys are counted separately');
  assert.equal((await run(limit, { key: undefined })).passed, true, 'an unkeyed request is not limited');
  now = 1000;
  assert.equal((await run(limit, { key: 'a' })).passed, true, 'a new window starts fresh');
});

test('a shared store keeps the restore limit across two limiter instances (process restart)', async () => {
  let now = 0;
  const store = createMemoryRateLimitStore();
  const first = createRateLimiter({
    windowMs: 10 * 60_000,
    max: 5,
    scope: 'restore',
    store,
    key: (req) => req.key,
    now: () => now,
  });
  const restarted = createRateLimiter({
    windowMs: 10 * 60_000,
    max: 5,
    scope: 'restore',
    store,
    key: (req) => req.key,
    now: () => now,
  });
  for (let i = 0; i < 5; i += 1) {
    assert.equal((await run(first, { key: 'owner-1' })).passed, true);
  }
  const sixth = await run(restarted, { key: 'owner-1' });
  assert.equal(sixth.passed, false, 'the 6th restore is refused after an instance restart');
  assert.equal(sixth.res.statusCode, 429);
  assert.equal((await run(restarted, { key: 'owner-2' })).passed, true, 'limits stay per verified owner');
});

test('limiter store errors fail closed with 503 by default, or fail open when configured', async () => {
  const failingStore = {
    async consume() {
      throw new Error('firestore unavailable');
    },
  };
  const closed = createRateLimiter({
    windowMs: 1000,
    max: 1,
    scope: 'restore',
    store: failingStore,
    key: (req) => req.key,
  });
  const closedResult = await run(closed, { key: 'owner' });
  assert.equal(closedResult.passed, false);
  assert.equal(closedResult.res.statusCode, 503);
  assert.equal(closedResult.res.body.code, 'shonchoy/rate-limit-unavailable');

  const failures = [];
  const opened = createRateLimiter({
    windowMs: 1000,
    max: 1,
    scope: 'sale',
    store: failingStore,
    onStoreError: 'fail-open',
    onStoreFailure: (_err, meta) => failures.push(meta),
    key: (req) => req.key,
  });
  const openResult = await run(opened, { key: 'owner' });
  assert.equal(openResult.passed, true);
  assert.deepEqual(failures, [{ uid: 'owner', scope: 'sale' }]);
});

test('security headers: CSP is report-only unless enforcement is switched on', async () => {
  const dev = (await run(securityHeaders({ production: false, enforceCsp: false }), {})).res.headers;
  assert.equal(dev['X-Frame-Options'], 'DENY');
  assert.equal(dev['Content-Security-Policy-Report-Only'], undefined);
  const prod = (await run(securityHeaders({ production: true, enforceCsp: false }), {})).res.headers;
  assert.match(prod['Content-Security-Policy-Report-Only'], /object-src 'none'/);
  assert.equal(prod['Content-Security-Policy'], undefined);
  assert.match(prod['Strict-Transport-Security'], /max-age=31536000/);
  const enforced = (await run(securityHeaders({ production: true, enforceCsp: true }), {})).res.headers;
  assert.match(enforced['Content-Security-Policy'], /frame-ancestors 'none'/);
});


test('fail-open remains bounded by the per-instance counter when the shared store fails', async () => {
  const failures = [];
  const localStore = createMemoryRateLimitStore();
  const brokenSharedStore = {
    async consume() {
      throw new Error('firestore unavailable');
    },
  };
  const limit = createRateLimiter({
    windowMs: 1000,
    max: 2,
    scope: 'sale',
    now: () => 0,
    store: brokenSharedStore,
    localStore,
    onStoreError: 'fail-open',
    onStoreFailure: (_error, meta) => failures.push(meta.scope),
    key: () => 'owner-1',
  });

  assert.equal((await run(limit, {})).passed, true);
  assert.equal((await run(limit, {})).passed, true);
  const third = await run(limit, {});
  assert.equal(third.passed, false);
  assert.equal(third.res.statusCode, 429);
  assert.equal(third.res.headers['Retry-After'], '1');
  assert.deepEqual(failures, ['sale', 'sale']);
});


test('fallback store failure fails closed even when the shared-store policy is fail-open', async () => {
  let sharedCalls = 0;
  const failures = [];
  const brokenLocalStore = {
    async consume() {
      throw new Error('local fallback unavailable');
    },
  };
  const sharedStore = {
    async consume() {
      sharedCalls += 1;
      throw new Error('firestore unavailable');
    },
  };
  const limit = createRateLimiter({
    windowMs: 1000,
    max: 1,
    scope: 'sale',
    now: () => 0,
    store: sharedStore,
    localStore: brokenLocalStore,
    onStoreError: 'fail-open',
    onStoreFailure: (_error, meta) => failures.push(meta.scope),
    key: () => 'owner-1',
  });

  const result = await run(limit, {});
  assert.equal(result.passed, false);
  assert.equal(result.res.statusCode, 503);
  assert.equal(result.res.body.code, 'shonchoy/rate-limit-unavailable');
  assert.equal(sharedCalls, 0, 'the shared fail-open path must not bypass a failed fallback');
  assert.deepEqual(failures, ['sale']);
});


test('the in-memory rate-limit store has a hard cap for active keys', async () => {
  const store = createMemoryRateLimitStore();
  const input = (uid) => ({
    uid,
    scope: 'sale',
    windowMs: 60_000,
    max: 5,
    now: 0,
  });
  for (let i = 0; i < 10_000; i += 1) {
    assert.deepEqual(await store.consume(input(`owner-${i}`)), { ok: true });
  }
  await assert.rejects(
    store.consume(input('owner-over-capacity')),
    /Rate limit memory store capacity exceeded/
  );
  const afterWindow = { ...input('owner-after-expiry'), now: 60_000 };
  assert.deepEqual(await store.consume(afterWindow), { ok: true }, 'expired keys free capacity');
});


test('a hanging shared limiter store times out after about 1.5 s and uses the existing #76 policy', { timeout: 10_000 }, async () => {
  assert.equal(RATE_LIMIT_STORE_TIMEOUT_MS, 1500);
  const hangingStore = { consume: () => new Promise(() => {}) };
  const timed = async (limit) => {
    const started = Date.now();
    const result = await run(limit, { key: 'owner' });
    return { ...result, elapsed: Date.now() - started };
  };

  // fail-closed (default; restore and advisor): 503, as for a rejected store.
  const closed = await timed(createRateLimiter({
    windowMs: 1000, max: 1, scope: 'restore', store: hangingStore, key: (req) => req.key,
  }));
  assert.equal(closed.passed, false);
  assert.equal(closed.res.statusCode, 503);
  assert.equal(closed.res.body.code, 'shonchoy/rate-limit-unavailable');
  assert.ok(closed.elapsed >= 1400, 'waits for the timeout, got ' + closed.elapsed + ' ms');
  assert.ok(closed.elapsed < 3500, 'does not stall past the timeout, got ' + closed.elapsed + ' ms');

  // fail-open (sale/payment/correction/item-create/report): logged and allowed,
  // still bounded by the per-instance fallback counter.
  const failures = [];
  const openLimit = createRateLimiter({
    windowMs: 1000, max: 2, scope: 'sale', now: () => 0, store: hangingStore,
    localStore: createMemoryRateLimitStore(), onStoreError: 'fail-open',
    onStoreFailure: (error, meta) => failures.push([error.name, meta.scope]),
    key: (req) => req.key,
  });
  const first = await timed(openLimit);
  assert.equal(first.passed, true);
  assert.ok(first.elapsed >= 1400 && first.elapsed < 3500, 'got ' + first.elapsed + ' ms');
  assert.equal((await timed(openLimit)).passed, true);
  const third = await timed(openLimit);
  assert.equal(third.passed, false, 'the local fallback still caps fail-open routes');
  assert.equal(third.res.statusCode, 429);
  assert.deepEqual(failures, [['RateLimitStoreTimeoutError', 'sale'], ['RateLimitStoreTimeoutError', 'sale']]);

  // fail-open, but the fallback itself fails: 503, as #76 requires.
  const brokenFallback = await timed(createRateLimiter({
    windowMs: 1000, max: 1, scope: 'sale', store: hangingStore, onStoreError: 'fail-open',
    localStore: { async consume() { throw new Error('local fallback unavailable'); } },
    onStoreFailure: () => {}, key: (req) => req.key,
  }));
  assert.equal(brokenFallback.res.statusCode, 503);
});

test('a shared store that answers late or rejects late after the timeout is ignored', { timeout: 10_000 }, async () => {
  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    let calls = 0;
    const lateStore = {
      consume: () => new Promise((resolve, reject) => {
        calls += 1;
        if (calls === 1) setTimeout(() => resolve({ ok: false, retryAfterSec: 9 }), 1700);
        else setTimeout(() => reject(new Error('late firestore failure')), 1700);
      }),
    };
    for (let i = 0; i < 2; i += 1) {
      const res = response();
      const statuses = [];
      res.status = (code) => { statuses.push(code); res.statusCode = code; return res; };
      let nextCalls = 0;
      await new Promise((resolve) => {
        const json = res.json;
        res.json = (body) => { json(body); resolve(); return res; };
        createRateLimiter({
          windowMs: 1000, max: 1, scope: 'restore', store: lateStore, storeTimeoutMs: 200,
          key: (req) => req.key,
        })({ key: 'owner' }, res, () => { nextCalls += 1; resolve(); });
      });
      await new Promise((resolve) => setTimeout(resolve, 1900));
      assert.deepEqual(statuses, [503], 'late answer must not change the response');
      assert.equal(nextCalls, 0, 'late answer must not continue the request');
    }
    assert.deepEqual(unhandled, []);
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});
