import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMemoryRateLimitStore,
  createRateLimiter,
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

test('fail policy: open lets the request through with a structured log; closed answers 503', async () => {
  const broken = { consume: async () => { throw new Error('unavailable'); } };
  const logs = [];
  const open = createRateLimiter({ windowMs: 1000, max: 1, scope: 'sale', store: broken, failPolicy: 'open', key: (req) => req.key, log: (e) => logs.push(e) });
  const closed = createRateLimiter({ windowMs: 1000, max: 1, scope: 'restore', store: broken, failPolicy: 'closed', key: (req) => req.key, log: (e) => logs.push(e) });
  assert.equal((await run(open, { key: 'owner-1' })).passed, true);
  const refused = await run(closed, { key: 'owner-1' });
  assert.equal(refused.passed, false);
  assert.equal(refused.res.statusCode, 503);
  assert.deepEqual(logs.map((e) => [e.event, e.scope, e.failPolicy]), [
    ['ratelimit-unavailable', 'sale', 'open'], ['ratelimit-unavailable', 'restore', 'closed'],
  ]);
  assert.ok(logs.every((e) => /^[0-9a-f]{16}$/.test(e.uidHash) && !JSON.stringify(e).includes('owner-1')));
});
