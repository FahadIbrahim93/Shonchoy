// Logs must not contain a raw owner uid or a raw error object. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import express from 'express';
import { createLedgerLogger } from '../server/ledger/log.ts';
import { mountLedgerRoutes } from '../server/ledger/routes.ts';
import { createRateLimiter } from '../server/httpGuards.ts';
import { hashOwnerId, safeErrorLabel } from '../server/safeLog.ts';
import { createApp } from '../server/app.ts';

const UID = 'syntheticOwnerUid1234567890AB';
const SECRET_TEXT = 'raw-detail-for-' + UID;

function captureConsole() {
  const lines = [];
  const originals = {};
  for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
    originals[method] = console[method];
    console[method] = (...args) => {
      lines.push(
        args
          .map((arg) =>
            typeof arg === 'string'
              ? arg
              : arg instanceof Error
                ? 'RAW_ERROR_OBJECT ' + arg.name + ' ' + arg.message + ' ' + (arg.stack ?? '')
                : 'RAW_OBJECT ' + safeStringify(arg)
          )
          .join(' ')
      );
      if (args.some((arg) => typeof arg !== 'string')) lines.push('NON_STRING_LOG_ARGUMENT');
    };
  }
  return {
    lines,
    restore() {
      for (const method of Object.keys(originals)) console[method] = originals[method];
    },
  };
}

function safeStringify(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function assertClean(lines, label) {
  const text = lines.join('\n');
  assert.ok(!text.includes(UID), label + ': raw uid leaked into logs:\n' + text);
  assert.ok(!text.includes(SECRET_TEXT), label + ': raw error detail leaked into logs:\n' + text);
  assert.ok(!text.includes('RAW_ERROR_OBJECT'), label + ': raw error object logged:\n' + text);
  assert.ok(!text.includes('NON_STRING_LOG_ARGUMENT'), label + ': non-string log argument:\n' + text);
  return text;
}

async function listen(app) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

const expectedHash = createHash('sha256').update('shonchoy-log:' + UID).digest('hex').slice(0, 16);

test('hashOwnerId is stable, short, and not the uid', () => {
  assert.equal(hashOwnerId(UID), expectedHash);
  assert.equal(hashOwnerId(UID), hashOwnerId(UID));
  assert.notEqual(hashOwnerId(UID), hashOwnerId(UID + 'x'));
  assert.match(hashOwnerId(UID), /^[0-9a-f]{16}$/);
  assert.equal(hashOwnerId(undefined), null);
  assert.equal(hashOwnerId(''), null);
});

test('safeErrorLabel returns a code or name, never the message', () => {
  const withCode = Object.assign(new Error(SECRET_TEXT), { code: 'firestore/unavailable' });
  assert.equal(safeErrorLabel(withCode), 'firestore/unavailable');
  assert.equal(safeErrorLabel(new TypeError(SECRET_TEXT)), 'TypeError');
  assert.equal(safeErrorLabel({ message: SECRET_TEXT }), 'unknown');
  assert.equal(safeErrorLabel(SECRET_TEXT), 'string');
  const leakyCode = Object.assign(new Error('x'), { code: 'bad code ' + SECRET_TEXT });
  assert.equal(safeErrorLabel(leakyCode), 'Error');
});

test('the ledger request log writes a hashed owner id, not the raw uid', () => {
  const lines = [];
  const log = createLedgerLogger((line) => lines.push(line));
  log({ route: '/api/v1/ledger/sales', uid: UID, requestId: 'r1', outcome: 'ok', ms: 3 });
  log({ route: '/api/v1/ledger/sales', outcome: 'unauthorized', ms: 1 });
  const entry = JSON.parse(lines[0]);
  assert.equal(entry.uidHash, expectedHash);
  assert.equal('uid' in entry, false);
  assert.equal(JSON.parse(lines[1]).uidHash, null);
  assertClean(lines, 'ledger log');
});

test('the rate-limit failure log writes a hashed owner id, not the raw uid', async () => {
  const capture = captureConsole();
  try {
    const limiter = createRateLimiter({
      windowMs: 1000,
      max: 1,
      scope: 'sale',
      store: { async consume() { throw new Error(SECRET_TEXT); } },
      onStoreError: 'fail-open',
      key: () => UID,
    });
    await new Promise((resolve) => limiter({}, { setHeader() {}, status() { return this; }, json() { resolve(); } }, () => resolve()));
  } finally {
    capture.restore();
  }
  const text = assertClean(capture.lines, 'rate-limit log');
  const line = capture.lines.find((l) => l.includes('ratelimit-unavailable'));
  assert.ok(line, 'expected the rate-limit failure log, got:\n' + text);
  const entry = JSON.parse(line);
  assert.equal(entry.uidHash, expectedHash);
  assert.equal('uid' in entry, false);
});

test('an unexpected ledger route failure logs a safe label, and the request log hashes the uid', async () => {
  const app = express();
  app.use(express.json());
  const requireAuth = (req, _res, next) => {
    req.user = { uid: UID, email_verified: true };
    next();
  };
  const pass = (_req, _res, next) => next();
  const boom = async () => {
    throw Object.assign(new Error(SECRET_TEXT), { detail: { uid: UID } });
  };
  mountLedgerRoutes({
    app,
    requireAuth,
    store: { createSale: boom },
    limiters: { sale: pass, payment: pass, correction: pass, itemCreate: pass, report: pass },
  });
  const http = await listen(app);
  const capture = captureConsole();
  let status;
  try {
    const res = await fetch(http.url + '/api/v1/ledger/sales', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        requestId: 'safe-log-1',
        customerName: 'Synthetic Buyer',
        items: [{ itemId: 'item1', quantity: 1 }],
        paid: false,
      }),
    });
    status = res.status;
    await res.text();
  } finally {
    capture.restore();
    await http.close();
  }
  assert.equal(status, 500);
  const text = assertClean(capture.lines, 'ledger route');
  assert.ok(text.includes('Ledger route failed (Error).'), 'expected safe failure log, got:\n' + text);
  const ledgerLine = capture.lines.find((l) => l.includes('shonchoy.ledger'));
  assert.ok(ledgerLine, 'expected the structured ledger log, got:\n' + text);
  assert.equal(JSON.parse(ledgerLine).uidHash, expectedHash);
});

test('a Gemini assistant failure logs a safe label instead of the raw error object', async () => {
  const originalFetch = globalThis.fetch;
  const adminAuth = {
    async verifyIdToken() {
      return { uid: UID, email_verified: true };
    },
  };
  const app = await createApp({
    env: { NODE_ENV: 'test', SHONCHOY_ENABLE_ADVISOR: '1', GEMINI_API_KEY: 'synthetic-not-a-real-key' },
    adminApp: {},
    adminAuth,
    database: {},
    rateLimitStore: { async consume() { return { ok: true }; } },
    serveSpa: false,
  });
  const http = await listen(app);
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url ?? String(input);
    if (url.startsWith(http.url)) return originalFetch(input, init);
    throw Object.assign(new Error(SECRET_TEXT), { code: 'gemini/unavailable' });
  };
  const capture = captureConsole();
  let status;
  try {
    const res = await originalFetch(http.url + '/api/v1/assistant', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer synthetic' },
      body: JSON.stringify({ question: 'How are sales?', locale: 'en', snapshot: {} }),
    });
    status = res.status;
    await res.text();
  } finally {
    capture.restore();
    globalThis.fetch = originalFetch;
    await http.close();
  }
  assert.equal(status, 502, 'the Gemini call should have failed; logs:\n' + capture.lines.join('\n'));
  const text = assertClean(capture.lines, 'gemini');
  assert.ok(text.includes('Gemini assistant error ('), 'expected safe Gemini log, got:\n' + text);
});

test('the browser Firestore error log omits the owner uid, email and path', async () => {
  const auth = { currentUser: { uid: UID, email: 'owner-' + UID + '@shonchoy.test', providerData: [] } };
  globalThis.shonchoySafeLogFixture = {
    initializeApp() { return {}; },
    getFirestore() { return {}; },
    getAuth: () => auth,
    GoogleAuthProvider: class { addScope() {} },
    onAuthStateChanged() { return () => {}; },
    connectAuthEmulator() {},
    connectFirestoreEmulator() {},
    signInWithPopup() {},
    reauthenticateWithPopup() {},
    signOut() {},
  };
  const mock = 'data:text/javascript,' + encodeURIComponent(
    'export const {' + Object.keys(globalThis.shonchoySafeLogFixture).join(',') + '} = globalThis.shonchoySafeLogFixture;');
  registerHooks({
    resolve(spec, ctx, next) {
      if (spec.startsWith('firebase/')) return { url: mock, shortCircuit: true };
      if (spec.startsWith('.') && !spec.endsWith('.ts') && !spec.endsWith('.json')) return next(spec + '.ts', ctx);
      return next(spec, ctx);
    },
    load(url, ctx, next) {
      if (url.endsWith('.ts')) return { format: 'module', shortCircuit: true,
        source: transformSync(readFileSync(new URL(url), 'utf8'), { loader: 'ts' }).code };
      return next(url, ctx);
    },
  });
  const api = await import('../services/firebase.ts');
  const capture = captureConsole();
  let thrown;
  try {
    api.handleFirestoreError(
      Object.assign(new Error(SECRET_TEXT), { code: 'permission-denied' }),
      'get',
      'users/' + UID
    );
  } catch (error) {
    thrown = error;
  } finally {
    capture.restore();
  }
  assert.ok(thrown instanceof Error, 'handleFirestoreError must still throw');
  const text = capture.lines.join('\n');
  assert.ok(!text.includes(UID), 'browser Firestore log leaked the raw uid:\n' + text);
  assert.ok(!text.includes(SECRET_TEXT), 'browser Firestore log leaked the raw error message:\n' + text);
  assert.ok(text.includes('permission-denied'), 'expected the safe code, got:\n' + text);
});
