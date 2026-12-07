// Runs the real server app (createApp) on an ephemeral loopback port and
// points the browser's ledger client (services/ledgerApi.ts) at it, so tests
// drive the browser store functions through the same HTTP path as the app.
// The token verifier is injected: the bearer token `test:<uid>` is that uid.
import { createServer } from 'node:http';
import { createApp } from '../server/app.ts';
import { createMemoryRateLimitStore } from '../server/httpGuards.ts';
import { configureLedgerApi } from '../services/ledgerApi.ts';

export async function startLedgerServer({ ledgerStore, db, rateLimitStore = createMemoryRateLimitStore() } = {}) {
  const logs = [];
  const app = await createApp({
    env: { NODE_ENV: 'production' },
    deps: {
      verifyIdToken: async (token) => {
        if (!token.startsWith('test:')) throw Object.assign(new Error('bad token'), { code: 'auth/argument-error' });
        return { uid: token.slice(5), email_verified: true };
      },
      db: () => { if (!db) throw new Error('no Firestore in this test'); return db; },
      ...(ledgerStore ? { ledgerStore: () => ledgerStore } : {}),
      rateLimitStore,
      log: (entry) => logs.push(entry),
    },
  });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const bind = () => configureLedgerApi({ baseUrl, timeoutMs: 10_000, getToken: async (uid) => `test:${uid}` });
  bind();
  return {
    baseUrl,
    logs,
    /** Point the browser client at this server again (after another store import or server). */
    bind,
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(resolve); }),
  };
}
