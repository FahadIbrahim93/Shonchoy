import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { LEGAL_VERSION, initialLegalLocale, isLegalLocale } from '../domain/legal.ts';
import {
  createMemoryConsentStore,
  mountLegalRoutes,
  requireLegalConsent,
} from '../server/legal.ts';
import { createErrorReporter, resolveObservabilityConfig, setErrorReporter } from '../server/observability.ts';
import { createConsentClient, consentCacheKey, gateStateAfterCheck } from '../services/legalConsent.ts';
import { consentSummary, privacyPolicy, termsOfService } from '../components/legal/legalContent.ts';

setErrorReporter(createErrorReporter({ config: resolveObservabilityConfig({}), write: () => {}, fetch: async () => new Response('') }));

async function listen(app) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  return { base: `http://127.0.0.1:${port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}

function appWith(store, now = () => new Date('2026-12-11T06:00:00Z'), withWrite = false) {
  const app = express();
  app.use(express.json());
  // Synthetic auth: the bearer token is "<uid>" or "<uid>:unverified".
  const requireAuth = (req, res, next) => {
    const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
    if (!token) return res.status(401).json({ error: 'Unauthorized' });
    const [uid, flag] = token.split(':');
    req.user = { uid, email_verified: flag !== 'unverified' };
    return next();
  };
  mountLegalRoutes({ app, requireAuth, limiter: (_req, _res, next) => next(), store, now });
  if (withWrite) {
    // Stands in for a ledger write route: auth, then consent, then the handler.
    app.post('/write', requireAuth, requireLegalConsent(store), (_req, res) => res.json({ ok: true }));
    app.get('/read', requireAuth, (_req, res) => res.json({ ok: true }));
  }
  return app;
}

test('a write is refused until the owner accepted the current legal version', async () => {
  const store = createMemoryConsentStore();
  const srv = await listen(appWith(store, undefined, true));
  const write = (token) =>
    fetch(`${srv.base}/write`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: '{}',
    });
  try {
    const refused = await write('owner-a');
    assert.equal(refused.status, 403);
    assert.deepEqual(await refused.json(), {
      error: 'Please read and accept the Terms of Service and Privacy Policy before continuing.',
      code: 'shonchoy/consent-required',
      version: LEGAL_VERSION,
    });
    assert.equal((await fetch(`${srv.base}/read`, { headers: { authorization: 'Bearer owner-a' } })).status, 200);

    await store.accept('owner-a', LEGAL_VERSION, 'en', new Date('2026-12-11T06:00:00Z'));
    assert.equal((await write('owner-a')).status, 200);
    assert.equal((await write('owner-b')).status, 403, 'acceptance is per owner');
    // A record for an older version does not count once the documents change.
    await store.accept('owner-b', 'older-version', 'en', new Date('2026-12-11T06:00:00Z'));
    assert.equal((await write('owner-b')).status, 403);
  } finally {
    await srv.close();
  }
});

test('a write fails closed with 503 when the consent store cannot answer', async () => {
  const srv = await listen(
    appWith({ get: async () => { throw new Error('firestore down'); }, accept: async () => { throw new Error('firestore down'); } }, undefined, true)
  );
  try {
    const res = await fetch(`${srv.base}/write`, {
      method: 'POST',
      headers: { authorization: 'Bearer owner-a', 'content-type': 'application/json' },
      body: '{}',
    });
    assert.equal(res.status, 503);
    assert.equal((await res.json()).code, 'shonchoy/unavailable');
  } finally {
    await srv.close();
  }
});

test('the API reports, records and repeats an acceptance for the current version only', async () => {
  const store = createMemoryConsentStore();
  const srv = await listen(appWith(store));
  const call = (method, token, body) =>
    fetch(`${srv.base}/api/v1/legal/consent`, {
      method,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
  try {
    assert.equal((await call('GET')).status, 401);
    assert.equal((await call('GET', 'owner-a:unverified')).status, 403);

    const before = await call('GET', 'owner-a');
    assert.equal(before.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await before.json(), { version: LEGAL_VERSION, accepted: false, acceptedAt: null });

    assert.equal((await call('POST', 'owner-a', { version: LEGAL_VERSION, locale: 'fr' })).status, 400);
    assert.equal((await call('POST', 'owner-a', { locale: 'bn' })).status, 400);
    const stale = await call('POST', 'owner-a', { version: 'old-version', locale: 'bn' });
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).code, 'shonchoy/legal-version-changed');

    const accepted = await call('POST', 'owner-a', { version: LEGAL_VERSION, locale: 'bn' });
    assert.equal(accepted.status, 200);
    assert.deepEqual(await accepted.json(), { version: LEGAL_VERSION, accepted: true, acceptedAt: '2026-12-11T06:00:00.000Z' });

    assert.equal((await (await call('GET', 'owner-a')).json()).accepted, true);
    assert.equal((await (await call('GET', 'owner-b')).json()).accepted, false, 'acceptance is per owner');
    assert.deepEqual(await store.get('owner-a', LEGAL_VERSION), { version: LEGAL_VERSION, locale: 'bn', acceptedAt: '2026-12-11T06:00:00.000Z' });
  } finally {
    await srv.close();
  }
});

test('a second acceptance keeps the first record, and store failures answer 503', async () => {
  let clock = new Date('2026-12-11T06:00:00Z');
  const store = createMemoryConsentStore();
  const srv = await listen(appWith(store, () => clock));
  const broken = await listen(
    appWith({
      get: async () => { throw new Error('firestore down'); },
      accept: async () => { throw new Error('firestore down'); },
    })
  );
  const post = (base) =>
    fetch(`${base}/api/v1/legal/consent`, {
      method: 'POST',
      headers: { authorization: 'Bearer owner-a', 'content-type': 'application/json' },
      body: JSON.stringify({ version: LEGAL_VERSION, locale: 'en' }),
    });
  try {
    const first = await (await post(srv.base)).json();
    clock = new Date('2026-12-12T06:00:00Z');
    const second = await (await post(srv.base)).json();
    assert.equal(second.acceptedAt, first.acceptedAt);

    const failed = await post(broken.base);
    assert.equal(failed.status, 503);
    assert.equal((await failed.json()).code, 'shonchoy/unavailable');
    const failedGet = await fetch(`${broken.base}/api/v1/legal/consent`, { headers: { authorization: 'Bearer owner-a' } });
    assert.equal(failedGet.status, 503);
  } finally {
    await srv.close();
    await broken.close();
  }
});

function memoryStorage() {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), data };
}

test('the browser client sends the token, remembers acceptance and maps errors', async () => {
  const calls = [];
  const replies = [];
  const storage = memoryStorage();
  const client = createConsentClient({
    getIdToken: async () => 'token-1',
    storage,
    fetch: async (url, init) => {
      calls.push({ url, init });
      const next = replies.shift();
      if (next instanceof Error) throw next;
      return new Response(JSON.stringify(next.body), { status: next.status });
    },
  });

  replies.push({ status: 200, body: { version: LEGAL_VERSION, accepted: false, acceptedAt: null } });
  assert.deepEqual(await client.status('owner-a'), { version: LEGAL_VERSION, accepted: false, acceptedAt: null });
  assert.equal(calls[0].url, '/api/v1/legal/consent');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer token-1');
  assert.equal(client.acceptedOnThisDevice('owner-a', LEGAL_VERSION), false);

  replies.push({ status: 200, body: { version: LEGAL_VERSION, accepted: true, acceptedAt: '2026-12-11T06:00:00.000Z' } });
  await client.accept('owner-a', LEGAL_VERSION, 'bn');
  assert.deepEqual(JSON.parse(calls[1].init.body), { version: LEGAL_VERSION, locale: 'bn' });
  assert.equal(storage.data.get(consentCacheKey('owner-a', LEGAL_VERSION)), '2026-12-11T06:00:00.000Z');
  assert.equal(client.acceptedOnThisDevice('owner-a', LEGAL_VERSION), true);
  assert.equal(client.acceptedOnThisDevice('owner-b', LEGAL_VERSION), false);

  replies.push({ status: 409, body: { code: 'shonchoy/legal-version-changed' } });
  await assert.rejects(client.accept('owner-a', 'old', 'en'), { code: 'shonchoy/legal-version-changed' });
  replies.push({ status: 503, body: { error: 'down' } });
  await assert.rejects(client.status('owner-a'), { code: 'shonchoy/consent-unavailable', status: 503 });
  replies.push(new TypeError('Failed to fetch'));
  await assert.rejects(client.status('owner-a'), { code: 'shonchoy/consent-unavailable' });
});

test('the gate lets a device that already accepted through when offline, nobody else', () => {
  const status = (accepted, version = LEGAL_VERSION) => ({ status: { version, accepted, acceptedAt: null } });
  assert.equal(gateStateAfterCheck(status(true), LEGAL_VERSION, false).kind, 'accepted');
  assert.equal(gateStateAfterCheck(status(false), LEGAL_VERSION, true).kind, 'needs-acceptance');
  assert.equal(gateStateAfterCheck(status(false, 'newer'), LEGAL_VERSION, true).kind, 'outdated');
  const offline = { error: { code: 'shonchoy/consent-unavailable' } };
  assert.equal(gateStateAfterCheck(offline, LEGAL_VERSION, true).kind, 'accepted');
  assert.equal(gateStateAfterCheck(offline, LEGAL_VERSION, false).kind, 'unavailable');
  assert.equal(gateStateAfterCheck({ error: { code: 'shonchoy/legal-version-changed' } }, LEGAL_VERSION, true).kind, 'outdated');
});

test('legal text exists in both languages with matching structure and the agreed facts', () => {
  for (const build of [privacyPolicy, termsOfService]) {
    const en = build('en');
    const bn = build('bn');
    assert.equal(en.sections.length, bn.sections.length);
    en.sections.forEach((section, i) => assert.equal(section.paragraphs.length, bn.sections[i].paragraphs.length, section.heading));
    const bnText = JSON.stringify(bn);
    assert.match(bnText, /[ঀ-৿]/);
    assert.doesNotMatch(bnText.replace(/hopetheorylabs@gmail\.com|TrxID|Google|Firebase|Vercel|Sentry|Hope Theory Labs|Shonchoy/g, ''), /[0-9]/, 'Bangla text uses Bangla digits');
  }
  const terms = JSON.stringify(termsOfService('en'));
  assert.match(terms, /free for 7 days/);
  assert.match(terms, /view-only/);
  assert.match(terms, /01670944800/);
  assert.match(terms, /৳500 a month or ৳5,000 a year/);
  assert.match(terms, /not open-source/);
  assert.match(JSON.stringify(termsOfService('bn')), /০১৬৭০৯৪৪৮০০/);
  const privacy = JSON.stringify(privacyPolicy('en'));
  for (const fact of ['hopetheorylabs@gmail.com', '01718463471', 'Firebase', 'Vercel', 'Sentry', 'do not sell']) {
    assert.ok(privacy.includes(fact), fact);
  }
  assert.equal(consentSummary('en').length, consentSummary('bn').length);
});

test('legal pages pick their language from ?lang, then the saved choice, then Bangla', () => {
  assert.equal(initialLegalLocale('?lang=en', 'bn'), 'en');
  assert.equal(initialLegalLocale('?lang=xx', 'en'), 'en');
  assert.equal(initialLegalLocale('', null), 'bn');
  assert.equal(isLegalLocale('bn'), true);
  assert.equal(isLegalLocale('BN'), false);
  assert.match(LEGAL_VERSION, /^[A-Za-z0-9-]{1,64}$/, 'the version doubles as a Firestore document id');
});
