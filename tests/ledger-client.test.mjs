// The browser's ledger client (B2-10): a slow, down or failing server becomes
// one "Not recorded yet" error the screens show with Retry. Nothing is queued.
// Also the browser-side log redaction (B2-5) and the v2 backup export (B2-9).
import test from 'node:test';
import assert from 'node:assert/strict';
import { configureLedgerApi, ledgerPost, LEDGER_TIMEOUT_MS } from '../services/ledgerApi.ts';
import { errorMessage, isRetryable, SERVER_DOWN } from '../services/ledgerErrors.ts';
import { describeFirestoreError, UPDATE_APP_MESSAGE } from '../services/firestoreErrors.ts';
import { buildBackupExport, BACKUP_SCHEMA_VERSION } from '../services/backupExport.ts';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
function client(fetchImpl, timeoutMs = 50) {
  const calls = [];
  configureLedgerApi({ baseUrl: 'http://ledger.test', timeoutMs, getToken: async (uid) => `tok-${uid}`,
    fetch: async (url, init) => { calls.push({ url, init }); return fetchImpl(url, init); } });
  return calls;
}

test('the client timeout is 10 s by default', () => {
  assert.equal(LEDGER_TIMEOUT_MS, 10_000);
});

test('a hung server times out as server-unavailable, with the en/bn "Not recorded yet" message', async () => {
  client((_, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))));
  const started = Date.now();
  const error = await ledgerPost('shopA', '/sales', { requestId: 'r1' }).catch((e) => e);
  assert.ok(Date.now() - started < 2_000);
  assert.equal(error.code, 'shonchoy/server-unavailable');
  assert.equal(error.details.cause, 'timeout');
  assert.ok(isRetryable(error));
  assert.equal(errorMessage(error, 'en'), 'Not recorded yet. Nothing was saved. Check the connection and press Retry.');
  assert.equal(errorMessage(error, 'bn'), SERVER_DOWN.bn);
});

test('network failure, 5xx and a non-JSON 200 are all server-unavailable; nothing is retried or queued', async () => {
  for (const respond of [
    () => { throw new TypeError('fetch failed'); },
    () => json(503, { error: 'Service temporarily unavailable.', code: 'shonchoy/rate-limit-unavailable' }),
    () => json(500, { error: 'Internal error' }),
    () => new Response('<html>', { status: 200 }),
  ]) {
    const calls = client(respond);
    const error = await ledgerPost('shopA', '/payments', { invoiceId: 'i' }).catch((e) => e);
    assert.equal(error.code, 'shonchoy/server-unavailable');
    assert.equal(calls.length, 1, 'one attempt: the owner presses Retry');
  }
});

test('the client sends the bearer token and the JSON body; 401 is session-expired; 4xx codes pass through', async () => {
  const calls = client(() => json(409, { error: 'This invoice is already marked as paid.', code: 'shonchoy/invoice-settled' }));
  const settled = await ledgerPost('shopA', '/payments', { invoiceId: 'i' }).catch((e) => e);
  assert.equal(calls[0].url, 'http://ledger.test/api/v1/ledger/payments');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok-shopA');
  assert.deepEqual(JSON.parse(calls[0].init.body), { invoiceId: 'i' });
  assert.equal(settled.code, 'shonchoy/invoice-settled');
  assert.equal(isRetryable(settled), false);
  client(() => json(401, { error: 'Unauthorized' }));
  assert.equal((await ledgerPost('shopA', '/sales', {}).catch((e) => e)).code, 'shonchoy/session-expired');
  client(() => json(200, { id: 'inv-1' }));
  assert.deepEqual(await ledgerPost('shopA', '/sales', {}), { id: 'inv-1' });
});

test('B2-5 (browser): a Firestore error log carries no uid, email or document path; a refused write says update the app', () => {
  const raw = Object.assign(new Error('Missing or insufficient permissions. users/uid-secret-123/counters/invoice'), { code: 'permission-denied' });
  const { logEntry, error } = describeFirestoreError(raw, 'update');
  const line = JSON.stringify(logEntry);
  assert.deepEqual(logEntry, { event: 'firestore-error', operationType: 'update', code: 'permission-denied' });
  assert.doesNotMatch(line, /uid-secret|users\/|counters|@/);
  assert.equal(error.message, UPDATE_APP_MESSAGE);
  assert.equal(error.code, 'permission-denied');
  assert.match(errorMessage(error, 'en'), /out of date/);
  // A refused read is not an outdated app; an odd code is reduced to "unknown".
  assert.doesNotMatch(describeFirestoreError(raw, 'get').error.message, /out of date/);
  assert.equal(describeFirestoreError({ code: 'users/abc/def' }, 'get').logEntry.code, 'unknown');
});

test('B2-9: the backup is schema v2 with credit notes, cancelled and archived rows, and the credit-note counter', () => {
  const profile = { uid: 'shopA' };
  const payload = buildBackupExport({
    profile,
    items: [{ id: 'a', archived: true }, { id: 'b' }],
    customers: [{ id: 'c', archived: true }],
    invoices: [{ id: 'i1', cancelled: true, creditNoteId: 'cn1', creditNoteNumber: 'CN-1002' }, { id: 'i2' }],
    payments: [],
    creditNotes: [{ id: 'cn1', number: 'CN-1002', invoiceId: 'i1' }],
    counters: { invoice: 2, creditNote: 1 },
    exportedAt: '2026-12-07T00:00:00.000Z',
  });
  assert.equal(payload.schemaVersion, BACKUP_SCHEMA_VERSION);
  assert.equal(payload.schemaVersion, 2);
  assert.equal(payload.creditNotes.length, 1);
  assert.equal(payload.invoices.length, 2, 'cancelled invoices are exported, not dropped');
  assert.equal(payload.items.length, 2, 'archived items are exported');
  assert.deepEqual(payload.counters, { invoice: 2, creditNote: 2 }, 'the counter never trails the highest CN number');
  assert.deepEqual(payload.summary, {
    itemsCount: 2, customersCount: 1, invoicesCount: 2, paymentsCount: 0, creditNotesCount: 1,
    cancelledInvoicesCount: 1, archivedItemsCount: 1, archivedCustomersCount: 1,
  });
});
