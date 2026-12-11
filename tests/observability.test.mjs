import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {
  buildSentryEnvelope,
  clientErrorIntake,
  clientIp,
  cspReportIntake,
  createErrorReporter,
  createIntakeLimiter,
  errorHandler,
  parseClientErrorPayload,
  parseCspReports,
  parseSentryDsn,
  requestContext,
  resolveObservabilityConfig,
  scrubText,
  scrubUrl,
  setErrorReporter,
  toErrorReport,
} from '../server/observability.ts';

const DSN = 'https://abc123@o42.ingest.sentry.io/4507';

async function listen(app) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  return { base: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) };
}

function capture() {
  const lines = [];
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200 };
  };
  return { lines, calls, fetch, write: (line) => lines.push(JSON.parse(line)) };
}

test('parseSentryDsn builds the envelope URL and rejects bad values', () => {
  assert.deepEqual(parseSentryDsn(DSN), {
    envelopeUrl: 'https://o42.ingest.sentry.io/api/4507/envelope/',
    publicKey: 'abc123',
    dsn: DSN,
  });
  assert.equal(
    parseSentryDsn('https://k@sentry.example.com/sub/path/9').envelopeUrl,
    'https://sentry.example.com/sub/path/api/9/envelope/'
  );
  for (const bad of [undefined, '', 'not a url', 'https://sentry.io/1', 'https://k@sentry.io/notnum', 'ftp://k@h/1']) {
    assert.equal(parseSentryDsn(bad), null, String(bad));
  }
});

test('config picks release and environment from Vercel and clamps the sample rate', () => {
  const cfg = resolveObservabilityConfig({
    VERCEL_GIT_COMMIT_SHA: '0123456789abcdef0123',
    VERCEL_ENV: 'preview',
    SHONCHOY_CLIENT_ERROR_SAMPLE_RATE: '7',
  });
  assert.equal(cfg.release, '0123456789ab');
  assert.equal(cfg.environment, 'preview');
  assert.equal(cfg.clientSampleRate, 1);
  assert.equal(cfg.sentry, null);
  assert.equal(resolveObservabilityConfig({ NODE_ENV: 'production' }).environment, 'production');
  assert.equal(resolveObservabilityConfig({ SHONCHOY_CLIENT_ERROR_SAMPLE_RATE: 'x' }).clientSampleRate, 1);
  assert.equal(resolveObservabilityConfig({ SHONCHOY_CLIENT_ERROR_SAMPLE_RATE: '-1' }).clientSampleRate, 0);
});

test('scrubbing removes tokens, emails, phone numbers and query strings', () => {
  const text = scrubText(
    'Bearer abc.def.ghi failed for rahim@example.com on 01712-345678 at /x?token=secret&ok=1 eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghij',
    1000
  );
  assert.doesNotMatch(text, /abc\.def\.ghi|rahim@example\.com|01712|secret|eyJhbGci/);
  assert.match(text, /\[email\]/);
  assert.match(text, /\[number\]/);
  assert.equal(scrubUrl('/invoices/INV-1?customer=Rahim#top'), '/invoices/INV-1');
  assert.equal(scrubText('x'.repeat(20), 5), 'xxxxx…');
});

test('toErrorReport accepts non-Error values', () => {
  const report = toErrorReport('plain string', { source: 'server', route: '/api/x?y=1' });
  assert.equal(report.message, 'plain string');
  assert.equal(report.route, '/api/x');
  assert.equal(toErrorReport(42, { source: 'server' }).message, 'Non-error value thrown');
});

test('without a DSN, reports are logged as JSON and nothing is sent', async () => {
  const c = capture();
  const reporter = createErrorReporter({ config: resolveObservabilityConfig({}), fetch: c.fetch, write: c.write });
  await reporter.captureException(new TypeError('boom'), { source: 'server', route: '/api/v1/ledger/sales', status: 500, uid: 'u1' });
  assert.equal(c.calls.length, 0);
  assert.equal(c.lines.length, 1);
  assert.equal(c.lines[0].type, 'shonchoy.error');
  assert.equal(c.lines[0].name, 'TypeError');
  assert.equal(c.lines[0].route, '/api/v1/ledger/sales');
  assert.match(c.lines[0].eventId, /^[0-9a-f]{32}$/);
});

test('with a DSN, server errors are sent to Sentry as an envelope with auth', async () => {
  const c = capture();
  const reporter = createErrorReporter({
    config: resolveObservabilityConfig({ SENTRY_DSN: DSN, SHONCHOY_RELEASE: 'r1' }),
    fetch: c.fetch,
    write: c.write,
  });
  await reporter.captureException(new Error('db down'), { source: 'server', route: '/api/health/ready', status: 503, requestId: 'req-12345678' });
  assert.equal(c.calls.length, 1);
  const { url, init } = c.calls[0];
  assert.equal(url, 'https://o42.ingest.sentry.io/api/4507/envelope/');
  assert.match(init.headers['x-sentry-auth'], /sentry_key=abc123/);
  const [header, item, event] = init.body.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(header.dsn, DSN);
  assert.equal(item.type, 'event');
  assert.equal(event.release, 'r1');
  assert.equal(event.platform, 'node');
  assert.equal(event.tags.request_id, 'req-12345678');
  assert.equal(event.exception.values[0].value, 'db down');
  assert.ok(event.exception.values[0].stacktrace.frames.length > 0);
});

test('client reports respect the sample rate; delivery failures never throw', async () => {
  const c = capture();
  const reporter = createErrorReporter({
    config: resolveObservabilityConfig({ SENTRY_DSN: DSN, SHONCHOY_CLIENT_ERROR_SAMPLE_RATE: '0.5' }),
    fetch: c.fetch,
    write: c.write,
    random: () => 0.9,
  });
  await reporter.report({ source: 'client', name: 'Error', message: 'x' });
  assert.equal(c.calls.length, 0, 'sampled out');

  const failing = createErrorReporter({
    config: resolveObservabilityConfig({ SENTRY_DSN: DSN }),
    fetch: async () => { throw new Error('network'); },
    write: c.write,
  });
  await failing.report({ source: 'server', name: 'Error', message: 'y' });
  assert.equal(c.lines.at(-1).type, 'shonchoy.error-forward');
  assert.equal(c.lines.at(-1).ok, false);
});

test('envelope carries only the opaque uid, never other user fields', () => {
  const body = buildSentryEnvelope(
    { source: 'client', name: 'Error', message: 'm', uid: 'abc', stack: 'Error: m\n    at fn (https://app/x.js?v=1:10:5)' },
    resolveObservabilityConfig({ SENTRY_DSN: DSN }),
    'e'.repeat(32),
    new Date(0)
  );
  const event = JSON.parse(body.trim().split('\n')[2]);
  assert.deepEqual(event.user, { id: 'abc' });
  assert.equal(event.platform, 'javascript');
  assert.deepEqual(event.exception.values[0].stacktrace.frames[0], {
    function: 'fn',
    filename: 'https://app/x.js',
    lineno: 10,
    colno: 5,
  });
});

test('parseClientErrorPayload validates, scrubs and drops noise', () => {
  assert.equal(parseClientErrorPayload(null), null);
  assert.equal(parseClientErrorPayload([]), null);
  assert.equal(parseClientErrorPayload({ message: '   ' }), null);
  assert.equal(parseClientErrorPayload({ message: 'ResizeObserver loop limit exceeded' }), null);
  assert.equal(parseClientErrorPayload({ message: 'x', stack: 'at chrome-extension://abc/x.js:1:1' }), null);
  const p = parseClientErrorPayload({ kind: 'nonsense', message: 'Call 01811223344', url: '/customers?id=1', release: 'r' });
  assert.equal(p.kind, 'error');
  assert.equal(p.message, 'Call [number]');
  assert.equal(p.url, '/customers');
});

test('intake limiter caps reports per key per window', () => {
  let now = 0;
  const allow = createIntakeLimiter({ windowMs: 1000, max: 2, now: () => now });
  assert.equal(allow('a'), true);
  assert.equal(allow('a'), true);
  assert.equal(allow('a'), false);
  assert.equal(allow('b'), true);
  now = 1000;
  assert.equal(allow('a'), true);
});

test('HTTP: request ids, access log, client intake and the error handler', async () => {
  const c = capture();
  const access = [];
  const reporter = createErrorReporter({ config: resolveObservabilityConfig({}), fetch: c.fetch, write: c.write });
  setErrorReporter(reporter);
  const app = express();
  app.use(requestContext({ write: (l) => access.push(JSON.parse(l)) }));
  app.post('/api/v1/client-errors', express.json({ limit: '16kb' }), clientErrorIntake({ allow: createIntakeLimiter({ windowMs: 60_000, max: 2 }) }));
  app.get('/api/boom', () => { throw new Error('kaboom for 01712345678'); });
  app.post('/api/json', express.json(), (_req, res) => res.json({ ok: true }));
  app.use(errorHandler());
  const srv = await listen(app);
  try {
    const keep = await fetch(`${srv.base}/api/boom`, { headers: { 'x-request-id': 'caller-req-0001' } });
    assert.equal(keep.status, 500);
    assert.equal(keep.headers.get('x-request-id'), 'caller-req-0001');
    const body = await keep.json();
    assert.equal(body.requestId, 'caller-req-0001');
    assert.doesNotMatch(JSON.stringify(body), /kaboom/);
    const reported = c.lines.find((l) => l.source === 'server');
    assert.equal(reported.message, 'kaboom for [number]');
    assert.equal(reported.status, 500);
    assert.equal(reported.requestId, 'caller-req-0001');

    const bad = await fetch(`${srv.base}/api/boom`, { headers: { 'x-request-id': 'bad id with spaces' } });
    assert.match(bad.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);

    const malformed = await fetch(`${srv.base}/api/json`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops' });
    assert.equal(malformed.status, 400);
    assert.equal(c.lines.filter((l) => l.source === 'server').length, 2, '4xx body errors are not reported');

    const post = (b) => fetch(`${srv.base}/api/v1/client-errors`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    assert.equal((await post({ kind: 'react', name: 'TypeError', message: 'x is undefined', url: '/a?b=c' })).status, 202);
    assert.equal((await post({ message: '' })).status, 202);
    assert.equal((await post({ message: 'third' })).status, 429);
    const client = c.lines.filter((l) => l.source === 'client');
    assert.equal(client.length, 1);
    assert.equal(client[0].route, '/a');

    assert.ok(access.some((a) => a.path === '/api/boom' && a.status === 500 && a.type === 'shonchoy.http'));
    assert.ok(access.every((a) => !String(a.path).includes('?')));
  } finally {
    await srv.close();
  }
});

test('clientIp prefers platform-set headers over a caller-supplied x-forwarded-for', () => {
  const req = (headers, remoteAddress = '10.0.0.1') => ({ headers, socket: { remoteAddress } });
  assert.equal(clientIp(req({ 'x-vercel-forwarded-for': '203.0.113.7, 10.1.1.1', 'x-forwarded-for': '1.2.3.4' })), '203.0.113.7');
  assert.equal(clientIp(req({ 'x-real-ip': '198.51.100.2', 'x-forwarded-for': '1.2.3.4' })), '198.51.100.2');
  assert.equal(clientIp(req({ 'x-forwarded-for': '1.2.3.4' })), '10.0.0.1');
  assert.equal(clientIp({ headers: { 'x-forwarded-for': '1.2.3.4' }, socket: {} }), '1.2.3.4');
  assert.equal(clientIp({ headers: {} }), 'unknown');
});

test('parseCspReports reads both report formats and keeps only directive, origin and path', () => {
  const legacy = parseCspReports({
    'csp-report': {
      'document-uri': 'https://shop.example/sales?customer=01712345678',
      'violated-directive': 'script-src-elem',
      'effective-directive': 'script-src-elem',
      'blocked-uri': 'https://evil.example/x.js?token=abc',
      disposition: 'report',
    },
  });
  assert.deepEqual(legacy, [{ directive: 'script-src-elem', blocked: 'https://evil.example', page: '/sales', disposition: 'report' }]);
  const modern = parseCspReports([
    { type: 'csp-violation', body: { documentURL: 'https://shop.example/', effectiveDirective: 'connect-src', blockedURL: 'inline', disposition: 'enforce' } },
    { type: 'deprecation', body: { id: 'x' } },
  ]);
  assert.deepEqual(modern, [{ directive: 'connect-src', blocked: 'inline', page: '/', disposition: 'enforce' }]);
  assert.deepEqual(parseCspReports('nope'), []);
  assert.deepEqual(parseCspReports({ 'csp-report': {} }), []);
});

test('HTTP: CSP reports are accepted in both content types, logged and rate limited', async () => {
  const lines = [];
  const app = express();
  app.post(
    '/api/v1/csp-reports',
    express.json({ limit: '16kb', type: ['application/csp-report', 'application/reports+json', 'application/json'] }),
    cspReportIntake({ write: (l) => lines.push(JSON.parse(l)), allow: createIntakeLimiter({ windowMs: 60_000, max: 2 }) })
  );
  const srv = await listen(app);
  try {
    const send = (type, body) => fetch(`${srv.base}/api/v1/csp-reports`, { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(body) });
    assert.equal((await send('application/csp-report', { 'csp-report': { 'effective-directive': 'img-src', 'blocked-uri': 'https://a.example/i.png', 'document-uri': 'https://s/x' } })).status, 204);
    assert.equal((await send('application/reports+json', [{ type: 'csp-violation', body: { effectiveDirective: 'frame-src', blockedURL: 'https://b.example/', documentURL: 'https://s/' } }])).status, 204);
    assert.equal((await send('application/csp-report', { 'csp-report': { 'effective-directive': 'img-src' } })).status, 204);
    assert.equal(lines.length, 2, 'the third report is over the per-IP limit and is dropped');
    assert.deepEqual(lines.map((l) => [l.type, l.directive, l.blocked]), [
      ['shonchoy.csp', 'img-src', 'https://a.example'],
      ['shonchoy.csp', 'frame-src', 'https://b.example'],
    ]);
  } finally {
    await srv.close();
  }
});
