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

test('known server rejections are shown in English and Bangla', async () => {
  const cases = [
    [409, 'Choose a backup belonging to this shop.', 'Choose a backup belonging to this shop.', 'এই দোকানের ব্যাকআপ বেছে নিন।'],
    [409, 'Full restore requires an empty shop ledger.', 'Full restore requires an empty shop ledger.', 'সম্পূর্ণ ফেরানোর জন্য দোকানের হিসাব খালি থাকতে হবে।'],
    [400, 'Invalid backup at items.0.price', 'This backup is not valid. Choose a Shonchoy JSON backup.', 'এই ব্যাকআপটি বৈধ নয়। একটি সঞ্চয় JSON ব্যাকআপ বেছে নিন।'],
    [403, 'A verified owner account is required.', 'A verified owner account is required.', 'যাচাই করা মালিক অ্যাকাউন্ট লাগবে।'],
    [409, 'Invoice 1001 totals do not match its line items.', 'This backup failed the server checks. No records were restored.', 'এই ব্যাকআপ সার্ভারের যাচাইয়ে উত্তীর্ণ হয়নি। কোনো রেকর্ড ফেরানো হয়নি।'],
    [429, 'Too many requests. Please wait and try again.', 'Too many restore attempts. Please wait and try again.', 'ফেরানোর চেষ্টা অনেকবার হয়েছে। কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।'],
    [503, 'Rate limit service unavailable. Please try again.', 'Restore is temporarily unavailable. Please try again later.', 'ফেরানো সাময়িকভাবে করা যাচ্ছে না। কিছুক্ষণ পরে আবার চেষ্টা করুন।'],
  ];
  for (const [status, error, en, bn] of cases) {
    const english = await postRestore(backup, user, 'en', fakeFetch(status, { error }).impl);
    assert.deepEqual(english, { ok: false, status, message: en });
    const bangla = await postRestore(backup, user, 'bn', fakeFetch(status, { error }).impl);
    assert.deepEqual(bangla, { ok: false, status, message: bn });
    assert.notEqual(bangla.message, error);
  }
});

test('a 503 with no JSON body is shown in English and Bangla', async () => {
  const impl = async () => new Response('', { status: 503 });
  const english = await postRestore(backup, user, 'en', impl);
  assert.deepEqual(english, { ok: false, status: 503, message: 'Restore is temporarily unavailable. Please try again later.' });
  const bangla = await postRestore(backup, user, 'bn', impl);
  assert.deepEqual(bangla, { ok: false, status: 503, message: 'ফেরানো সাময়িকভাবে করা যাচ্ছে না। কিছুক্ষণ পরে আবার চেষ্টা করুন।' });
});

test('an unknown server rejection keeps the server text as a fallback', async () => {
  const error = 'Unexpected restore refusal from a newer server.';
  const outcome = await postRestore(backup, user, 'bn', fakeFetch(409, { error }).impl);
  assert.deepEqual(outcome, { ok: false, status: 409, message: error });
});

test('a lost response asks the owner to check the ledger, in both languages', async () => {
  const impl = async () => { throw new TypeError('network'); };
  const english = await postRestore(backup, user, 'en', impl);
  assert.equal(english.ok, false);
  assert.equal(english.status, 0);
  assert.equal(english.message, 'Restore could not reach the server. Check the ledger before trying again.');
  assert.doesNotMatch(english.message, /Nothing was changed/);
  const bangla = await postRestore(backup, user, 'bn', impl);
  assert.equal(bangla.message, 'সার্ভারে পৌঁছানো যায়নি। আবার চেষ্টা করার আগে হিসাব দেখে নিন।');
  assert.doesNotMatch(bangla.message, /কিছুই বদলায়নি/);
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
