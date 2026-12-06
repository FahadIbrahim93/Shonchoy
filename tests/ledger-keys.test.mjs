// The server's retry keys are byte-for-byte main's browser keys, so a retry
// that straddles the B-2 cutover cannot duplicate an invoice or a receipt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { paymentKey, requestKey } from '../server/ledger/shared.ts';

// main @ 6bd3355, services/firestoreStore.ts sha256Hex (WebCrypto).
async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
const mainInvoiceKey = (requestId) => sha256Hex(requestId.trim().slice(0, 128));
const mainPaymentKey = (transactionId) => sha256Hex(transactionId.trim().slice(0, 64).toUpperCase());

test('invoice keys match main: sha256(requestId.trim().slice(0, 128))', async () => {
  for (const id of ['req-1', '  padded-req  ', 'x'.repeat(200), ' ' + 'y'.repeat(130), 'বাংলা-অনুরোধ', crypto.randomUUID()]) {
    assert.equal(requestKey(id), await mainInvoiceKey(id), JSON.stringify(id));
  }
});

test('payment keys match main: sha256(transactionId.trim().slice(0, 64).toUpperCase())', async () => {
  for (const id of ['bkash-8xk2', '  TrX 99  ', 'n'.repeat(80), 'Cash-abc']) {
    assert.equal(paymentKey(id), await mainPaymentKey(id), JSON.stringify(id));
  }
});
