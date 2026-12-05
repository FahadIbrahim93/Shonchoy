import test from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter, securityHeaders } from '../server/httpGuards.ts';

function response() {
  const res = { headers: {}, statusCode: 200, body: undefined };
  res.setHeader = (name, value) => { res.headers[name] = value; };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.body = body; return res; };
  return res;
}
const run = (middleware, req) => {
  const res = response();
  let passed = false;
  middleware(req, res, () => { passed = true; });
  return { res, passed };
};

test('the limiter allows max requests per key per window, then answers 429', () => {
  let now = 0;
  const limit = createRateLimiter({ windowMs: 1000, max: 2, key: (req) => req.key, now: () => now });
  assert.equal(run(limit, { key: 'a' }).passed, true);
  assert.equal(run(limit, { key: 'a' }).passed, true);
  const third = run(limit, { key: 'a' });
  assert.equal(third.passed, false);
  assert.equal(third.res.statusCode, 429);
  assert.equal(third.res.headers['Retry-After'], '1');
  assert.equal(run(limit, { key: 'b' }).passed, true, 'keys are counted separately');
  assert.equal(run(limit, { key: undefined }).passed, true, 'an unkeyed request is not limited');
  now = 1000;
  assert.equal(run(limit, { key: 'a' }).passed, true, 'a new window starts fresh');
});

test('security headers: CSP is report-only unless enforcement is switched on', () => {
  const dev = run(securityHeaders({ production: false, enforceCsp: false }), {}).res.headers;
  assert.equal(dev['X-Frame-Options'], 'DENY');
  assert.equal(dev['Content-Security-Policy-Report-Only'], undefined);
  const prod = run(securityHeaders({ production: true, enforceCsp: false }), {}).res.headers;
  assert.match(prod['Content-Security-Policy-Report-Only'], /object-src 'none'/);
  assert.equal(prod['Content-Security-Policy'], undefined);
  assert.match(prod['Strict-Transport-Security'], /max-age=31536000/);
  const enforced = run(securityHeaders({ production: true, enforceCsp: true }), {}).res.headers;
  assert.match(enforced['Content-Security-Policy'], /frame-ancestors 'none'/);
});
