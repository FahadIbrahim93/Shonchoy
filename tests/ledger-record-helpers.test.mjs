import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CREDIT_NOTE_SEQUENCE_BASE,
  INVOICE_SEQUENCE_BASE,
  customerFromSnap,
  fingerprint,
  makeId,
  maxCreditNoteSequence,
  maxInvoiceSequence,
  movementKindForAdjust,
  remapCustomerError,
  safeInt,
  sanitizeInvoicePrefix,
} from '../server/ledger/recordHelpers.ts';
import { LedgerError } from '../server/ledger/errors.ts';

test('sanitizeInvoicePrefix trims, dashes whitespace and caps length', () => {
  assert.equal(sanitizeInvoicePrefix('  My Shop  '), 'My-Shop');
  assert.equal(sanitizeInvoicePrefix('a   b'), 'a-b');
  assert.equal(sanitizeInvoicePrefix('x'.repeat(40)), 'x'.repeat(24));
  assert.equal(sanitizeInvoicePrefix(undefined), 'INV-2026');
  assert.equal(sanitizeInvoicePrefix('   '), 'INV-2026');
});

test('safeInt truncates, clamps and falls back to the minimum', () => {
  assert.equal(safeInt(3.9, 0, 10), 3);
  assert.equal(safeInt(-4, 0, 10), 0);
  assert.equal(safeInt(99, 0, 10), 10);
  assert.equal(safeInt(Number.NaN, 2, 10), 2);
  assert.equal(safeInt(Number('7'), 0, 10), 7);
});

test('maxInvoiceSequence reads trailing digits and falls back to length', () => {
  assert.equal(maxInvoiceSequence([]), 0);
  assert.equal(
    maxInvoiceSequence(['INV-2026-1001', 'invoice 1003', 'junk']),
    3
  );
  assert.equal(maxInvoiceSequence(['NO-NUMBER']), 1);
  assert.equal(maxInvoiceSequence(['A-1002', 'B-1001']), 2);
});

test('maxCreditNoteSequence only trusts CN- numbers and falls back to length', () => {
  assert.equal(CREDIT_NOTE_SEQUENCE_BASE, 1000);
  assert.equal(maxCreditNoteSequence([]), 0);
  assert.equal(maxCreditNoteSequence(['CN-1002', 'CN-1005', 'INV-9999']), 5);
  assert.equal(maxCreditNoteSequence(['cn-1004']), 4);
  assert.equal(maxCreditNoteSequence(['notes', 'other']), 2);
  assert.equal(INVOICE_SEQUENCE_BASE, 1000);
});

test('customerFromSnap maps fields, trims email and defaults history', () => {
  const customer = customerFromSnap('cust-1', {
    name: 'Rahim',
    phone: '01700000000',
    email: '  rahim@example.test ',
    currentAddress: 'Dhanmondi',
    addressHistory: [{ address: 'Old', recordedAt: '2026-01-01T00:00:00.000Z' }],
    createdAt: 'c',
    updatedAt: 'u',
  });
  assert.deepEqual(customer, {
    id: 'cust-1',
    name: 'Rahim',
    phone: '01700000000',
    email: 'rahim@example.test',
    currentAddress: 'Dhanmondi',
    addressHistory: [
      { address: 'Old', recordedAt: '2026-01-01T00:00:00.000Z', note: undefined },
    ],
    createdAt: 'c',
    updatedAt: 'u',
  });

  const sparse = customerFromSnap('cust-2', { email: '   ' });
  assert.equal(sparse.email, undefined);
  assert.deepEqual(sparse.addressHistory, []);
  assert.equal(sparse.name, '');
  const history = customerFromSnap('c', { addressHistory: [{ address: 'A' }] });
  assert.ok(Number.isFinite(Date.parse(history.addressHistory[0].recordedAt)));
});

test('makeId keeps the prefix and stays unique', () => {
  const a = makeId('inv');
  const b = makeId('inv');
  assert.match(a, /^inv-[0-9a-f-]{36}$/);
  assert.notEqual(a, b);
});

test('fingerprint is stable and input-sensitive', () => {
  const one = fingerprint({ a: 1, b: [2] });
  assert.equal(one, fingerprint({ a: 1, b: [2] }));
  assert.notEqual(one, fingerprint({ a: 2, b: [2] }));
});

test('movementKindForAdjust maps reasons and rejects unknown members', () => {
  assert.equal(movementKindForAdjust('opening'), 'opening');
  for (const reason of ['count', 'damage', 'received']) {
    assert.equal(movementKindForAdjust(reason), 'adjust');
  }
  assert.throws(() => movementKindForAdjust('mystery'), /Unhandled union member/);
});

test('remapCustomerError converts customer conflicts and rethrows anything else', () => {
  const conflict = new Error('Phone already used');
  conflict.code = 'shonchoy/customer-phone-conflict';
  conflict.customerId = 'cust-9';
  assert.throws(
    () => remapCustomerError(conflict),
    (err) =>
      err instanceof LedgerError &&
      err.code === 'shonchoy/customer-phone-conflict' &&
      err.status === 409 &&
      err.message === 'Phone already used' &&
      err.details?.customerId === 'cust-9'
  );

  const bare = new Error('boom');
  assert.throws(
    () => remapCustomerError(bare),
    (err) => err === bare
  );

  const other = new Error('other');
  other.code = 'shonchoy/not-found';
  assert.throws(
    () => remapCustomerError(other),
    (err) => err === other
  );
});
