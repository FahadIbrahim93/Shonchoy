// The ledger HTTP surface on the exported app (createApp, no listen), with an
// injected token verifier, an in-memory ledger store and limiter store.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApp, RATE_LIMITS } from '../server/app.ts';
import { createMemoryRateLimitStore } from '../server/httpGuards.ts';
import { MemoryLedgerStore } from '../server/ledger/memoryStore.ts';

const users = {
  'tok-a': { uid: 'shopA', email_verified: true },
  'tok-b': { uid: 'shopB', email_verified: true },
  'tok-unverified': { uid: 'shopC', email_verified: false },
};

async function serve({ store = new MemoryLedgerStore(), rateLimitStore = createMemoryRateLimitStore(), now } = {}) {
  const logs = [];
  const app = await createApp({
    env: { NODE_ENV: 'production' },
    deps: {
      verifyIdToken: async (token) => { if (!users[token]) throw Object.assign(new Error('bad'), { code: 'auth/argument-error' }); return users[token]; },
      db: () => { throw new Error('no Firestore in this unit test'); },
      ledgerStore: () => store,
      rateLimitStore,
      now,
      log: (entry) => logs.push(entry),
    },
  });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path, { token, body, raw, method = 'POST' } = {}) => fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: method === 'GET' ? undefined : raw ?? JSON.stringify(body ?? {}),
  });
  return { call, logs, store, close: () => new Promise((resolve) => server.close(resolve)) };
}

function seedShop(store) {
  store.seed('users/shopA', { defaultVatRate: 0 });
  store.seed('items/rice', { ownerId: 'shopA', name: 'Rice', sku: 'RICE', category: 'General', quantity: 5, price: 250, lowStockThreshold: 1 });
}

test('health needs no auth and reads nothing; ledger routes need a verified token', async () => {
  const { call, close } = await serve();
  try {
    const health = await call('/api/health', { method: 'GET' });
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true });
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.equal((await call('/api/v1/ledger/sales')).status, 401);
    assert.equal((await call('/api/v1/ledger/sales', { token: 'forged' })).status, 401);
    const unverified = await call('/api/v1/ledger/sales', { token: 'tok-unverified', body: {} });
    assert.equal(unverified.status, 403);
  } finally { await close(); }
});

test('a sale over HTTP succeeds; a body naming another owner is 400; another shop sees not-found', async () => {
  const ctx = await serve();
  seedShop(ctx.store);
  try {
    const ok = await ctx.call('/api/v1/ledger/sales', { token: 'tok-a', body: { customerName: 'Buyer 1', items: [{ itemId: 'rice', quantity: 1 }], paid: false } });
    assert.equal(ok.status, 200);
    const invoice = await ok.json();
    assert.equal(invoice.invoiceNumber, 'INV-2026-1001');
    const owner = await ctx.call('/api/v1/ledger/sales', { token: 'tok-a', body: { ownerId: 'shopB', customerName: 'Buyer 2', items: [{ itemId: 'rice', quantity: 1 }], paid: false } });
    assert.equal(owner.status, 400);
    assert.equal((await owner.json()).code, 'shonchoy/invalid-request');
    const cross = await ctx.call(`/api/v1/ledger/invoices/${invoice.id}/cancel`, { token: 'tok-b', body: { requestId: 'x', reason: 'not mine' } });
    assert.equal(cross.status, 404);
    assert.equal((await cross.json()).code, 'shonchoy/not-found');
    assert.equal(ctx.store.read(`invoices/${invoice.id}`).cancelled, undefined);
    assert.ok(ctx.logs.every((entry) => !JSON.stringify(entry).includes('shopA')), 'logs carry a uid hash, not the uid');
  } finally { await ctx.close(); }
});

test('C8: oversized bodies get 413 and malformed JSON gets 400, before any ledger work', async () => {
  const ctx = await serve();
  seedShop(ctx.store);
  try {
    const huge = { customerName: 'x'.repeat(40_000), items: [{ itemId: 'rice', quantity: 1 }], paid: false };
    const big = await ctx.call('/api/v1/ledger/sales', { token: 'tok-a', body: huge });
    assert.equal(big.status, 413);
    assert.equal((await big.json()).code, 'shonchoy/payload-too-large');
    const payment = await ctx.call('/api/v1/ledger/payments', { token: 'tok-a', body: { pad: 'p'.repeat(5_000) } });
    assert.equal(payment.status, 413);
    const bad = await ctx.call('/api/v1/ledger/sales', { token: 'tok-a', raw: '{"customerName":' });
    assert.equal(bad.status, 400);
    const lines = Array.from({ length: 51 }, () => ({ itemId: 'rice', quantity: 1 }));
    const many = await ctx.call('/api/v1/ledger/sales', { token: 'tok-a', body: { customerName: 'B', items: lines, paid: false } });
    assert.equal(many.status, 400);
    assert.equal(ctx.store.list('invoices').length, 0);
  } finally { await ctx.close(); }
});

test('the sale limit answers 429 with Retry-After after 120 a minute', async () => {
  const ctx = await serve({ now: () => 0 });
  try {
    for (let i = 0; i < RATE_LIMITS.sale.max; i++) {
      const res = await ctx.call('/api/v1/ledger/sales', { token: 'tok-a', body: {} });
      assert.equal(res.status, 400, 'counted, then refused by validation');
    }
    const limited = await ctx.call('/api/v1/ledger/sales', { token: 'tok-a', body: {} });
    assert.equal(limited.status, 429);
    assert.equal((await limited.json()).code, 'shonchoy/rate-limited');
    assert.ok(Number(limited.headers.get('retry-after')) >= 1);
    assert.equal((await ctx.call('/api/v1/ledger/sales', { token: 'tok-b', body: {} })).status, 400, 'per owner');
  } finally { await ctx.close(); }
});

test('C7: a sale still succeeds when the limiter store fails (fail open, logged); restore fails closed with 503', async () => {
  const broken = { consume: async () => { throw new Error('firestore unavailable'); } };
  const ctx = await serve({ rateLimitStore: broken });
  seedShop(ctx.store);
  try {
    const sale = await ctx.call('/api/v1/ledger/sales', { token: 'tok-a', body: { customerName: 'B', items: [{ itemId: 'rice', quantity: 1 }], paid: false } });
    assert.equal(sale.status, 200);
    const restore = await ctx.call('/api/v1/restore', { token: 'tok-a', body: {} });
    assert.equal(restore.status, 503);
    const advisorOff = await ctx.call('/api/v1/assistant', { token: 'tok-a', body: {} });
    assert.equal(advisorOff.status, 503, 'the advisor is off before any limiter call');
    const lines = ctx.logs.filter((e) => e.event === 'ratelimit-unavailable');
    assert.deepEqual(lines.map((e) => [e.scope, e.failPolicy]), [['sale', 'open'], ['restore', 'closed']]);
    for (const line of lines) {
      assert.match(line.uidHash, /^[0-9a-f]{16}$/);
      assert.ok(!JSON.stringify(line).includes('shopA'));
    }
  } finally { await ctx.close(); }
});

test('C7: restore stays limited by the shared store; the 6th in the window is refused after a restart', async () => {
  const rateLimitStore = createMemoryRateLimitStore();
  const first = await serve({ rateLimitStore, now: () => 1_000 });
  try {
    for (let i = 0; i < 5; i++) {
      const res = await first.call('/api/v1/restore', { token: 'tok-a', body: {} });
      assert.equal(res.status, 409, 'counted, then refused (no database in this unit test)');
    }
  } finally { await first.close(); }
  const restarted = await serve({ rateLimitStore, now: () => 2_000 });
  try {
    const sixth = await restarted.call('/api/v1/restore', { token: 'tok-a', body: {} });
    assert.equal(sixth.status, 429);
    assert.equal((await restarted.call('/api/v1/restore', { token: 'tok-b', body: {} })).status, 409, 'per owner');
  } finally { await restarted.close(); }
});
