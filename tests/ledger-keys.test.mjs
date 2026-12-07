import test from 'node:test';
import assert from 'node:assert/strict';
import {
  invoiceRequestKey,
  normalizeTransactionId,
  paymentTransactionKey,
  sha256Hex,
} from '../domain/ledgerKeys.ts';

/** Browser-style hex digest used by firestoreStore.ts (subtle.digest). */
async function clientSha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

test('sha256Hex matches the browser subtle.digest hex pattern', async () => {
  for (const value of ['', 'a', 'request-1', '  padded  ', '৳']) {
    assert.equal(sha256Hex(value), await clientSha256Hex(value));
  }
});

test('invoice request keys match createInvoiceAtomic hashing', async () => {
  const samples = [
    'sale-1',
    '  sale-1  ',
    'x'.repeat(200),
    'req/' + 'n'.repeat(140),
  ];
  for (const requestId of samples) {
    const expected = await clientSha256Hex(requestId.trim().slice(0, 128));
    assert.equal(invoiceRequestKey(requestId), expected);
  }
});

test('payment keys match recordPaymentAtomic hashing', async () => {
  const samples = [
    'bk-123',
    '  bk-123  ',
    'nagad-abc',
    'a'.repeat(80),
    'mixedCaseTxn',
  ];
  for (const transactionId of samples) {
    const clean = transactionId.trim().slice(0, 64).toUpperCase();
    const expected = await clientSha256Hex(clean);
    assert.equal(normalizeTransactionId(transactionId), clean);
    assert.equal(paymentTransactionKey(transactionId), expected);
  }
});
