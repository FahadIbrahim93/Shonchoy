import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RESTORE_MAX_BYTES,
  postRestore,
  readRestoreFile,
  restoreConfirmText,
} from '../services/accountRestore.ts';

const file = (text, size = Buffer.byteLength(text)) => ({ size, text: async () => text });
const backup = { version: 2, businessProfile: { uid: 'shop-a' }, items: [{}], customers: [], invoices: [{}, {}], payments: [] };

test('malformed JSON is refused before any request', async () => {
  const result = await readRestoreFile(file('{not json'), 'en');
  assert.equal(result.ok, false);
  assert.match(result.message, /not valid JSON/);
  for (const text of ['null', '[]', '"text"', '42']) {
    assert.equal((await readRestoreFile(file(text), 'en')).ok, false, text);
  }
  assert.match((await readRestoreFile(file('{'), 'bn')).message, /JSON/);
});

test('a file over 4 MB is refused without reading it', async () => {
  let read = false;
  const result = await readRestoreFile({ size: RESTORE_MAX_BYTES + 1, text: async () => { read = true; return '{}'; } }, 'en');
  assert.equal(result.ok, false);
  assert.match(result.message, /4 MB/);
  assert.equal(read, false);
});

test('valid JSON objects pass through unchanged, including v1 backups and other owners', async () => {
  const other = { businessProfile: { uid: 'someone-else' }, items: [] };
  const result = await readRestoreFile(file(JSON.stringify(other)), 'en');
  assert.equal(result.ok, true);
  assert.deepEqual(result.payload, other);
  assert.match(restoreConfirmText(backup, 'en'), /1 items, 0 customers, 2 invoices and 0 receipts/);
  assert.match(restoreConfirmText(backup, 'bn'), /চালিয়ে যাবেন/);
});

function fakeFetch(status, body) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  return { calls, impl };
}
const user = { getIdToken: async () => 'synthetic-token' };

test('the backup is posted unchanged with the bearer token', async () => {
  const { calls, impl } = fakeFetch(200, { restored: true });
  const outcome = await postRestore(backup, user, 'en', impl);
  assert.deepEqual(outcome, { ok: true, restored: true, message: 'Ledger restored from backup.' });
  assert.equal(calls[0].url, '/api/v1/restore');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer synthetic-token');
  assert.deepEqual(JSON.parse(calls[0].init.body), backup);
});

test('a retried restore reports already restored', async () => {
  const { impl } = fakeFetch(200, { restored: false });
  const outcome = await postRestore(backup, user, 'en', impl);
  assert.equal(outcome.ok, true);
  assert.equal(outcome.restored, false);
  assert.equal(outcome.message, 'This backup was already restored.');
});

test('server rejections surface the server message', async () => {
  for (const [status, error] of [[409, 'Choose a backup belonging to this shop.'], [409, 'Full restore requires an empty shop ledger.'], [400, 'Invalid backup at items.0.price'], [403, 'A verified owner account is required.']]) {
    const { impl } = fakeFetch(status, { error });
    const outcome = await postRestore(backup, user, 'en', impl);
    assert.deepEqual(outcome, { ok: false, status, message: error });
  }
});

test('expired auth asks the owner to sign in again and sends nothing without a user', async () => {
  const expired = fakeFetch(401, { error: 'Unauthorized: Invalid or expired session.' });
  const outcome = await postRestore(backup, user, 'en', expired.impl);
  assert.equal(outcome.ok, false);
  assert.match(outcome.message, /sign in again/);

  const none = fakeFetch(200, { restored: true });
  assert.equal((await postRestore(backup, null, 'en', none.impl)).status, 401);
  const refreshFails = { getIdToken: async () => { throw new Error('refresh failed'); } };
  assert.equal((await postRestore(backup, refreshFails, 'bn', none.impl)).ok, false);
  assert.equal(none.calls.length, 0);
});

test('an oversized body rejected by the server (413) is reported as too large', async () => {
  const { impl } = fakeFetch(413, {});
  const outcome = await postRestore(backup, user, 'en', impl);
  assert.equal(outcome.status, 413);
  assert.match(outcome.message, /4 MB/);
});
