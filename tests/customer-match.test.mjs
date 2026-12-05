import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhone, resolveInvoiceCustomer } from '../services/customerMatch.ts';

const at = '2026-12-05T00:00:00.000Z';
const customer = (id, name, phone = '', email) => ({
  id, name, phone, email, currentAddress: '', addressHistory: [], createdAt: at, updatedAt: at,
});
const book = [customer('c1', 'Rahim', '01711000001'), customer('c2', 'Karim', '', 'karim@example.invalid'), customer('c3', 'Salma')];
const input = (overrides) => ({ name: '', phone: '', email: '', ...overrides });

test('Bangladeshi phone formats compare equal', () => {
  for (const form of ['01711000001', '+8801711000001', '8801711000001', '+880 1711-000001', '017 1100 0001'])
    assert.equal(normalizePhone(form), '01711000001');
  assert.equal(normalizePhone(''), '');
});

test('an explicit choice wins, and a missing choice is an error', () => {
  assert.equal(resolveInvoiceCustomer(book, input({ customerId: 'c3', name: 'Salma B.' }))?.id, 'c3');
  assert.throws(() => resolveInvoiceCustomer(book, input({ customerId: 'gone', name: 'Rahim' })),
    { code: 'shonchoy/customer-missing' });
});

test('phone or email links a customer only when the name agrees', () => {
  assert.equal(resolveInvoiceCustomer(book, input({ name: 'rahim', phone: '+880 1711-000001' }))?.id, 'c1');
  assert.throws(() => resolveInvoiceCustomer(book, input({ name: 'Jamal', phone: '01711000001' })),
    { code: 'shonchoy/customer-phone-conflict', customerId: 'c1' });
  assert.equal(resolveInvoiceCustomer(book, input({ name: 'Karim', email: 'KARIM@example.invalid' }))?.id, 'c2');
  assert.throws(() => resolveInvoiceCustomer(book, input({ name: 'Other', email: 'karim@example.invalid' })),
    { code: 'shonchoy/customer-email-conflict' });
});

test('a name alone never merges two customers', () => {
  assert.throws(() => resolveInvoiceCustomer(book, input({ name: 'RAHIM' })), { code: 'shonchoy/customer-name-ambiguous' });
  assert.throws(() => resolveInvoiceCustomer(book, input({ name: 'Salma', phone: '01800000000' })),
    { code: 'shonchoy/customer-name-ambiguous' });
  // Same name, but both have different phones: a different person, so a new customer.
  assert.equal(resolveInvoiceCustomer(book, input({ name: 'Rahim', phone: '01900000000' })), undefined);
  assert.equal(resolveInvoiceCustomer(book, input({ name: 'New buyer' })), undefined);
});

test('walk-in sales share the one walk-in record', () => {
  const walkIn = customer('w', 'Walk-in cash sale (Quick Sale)');
  assert.equal(resolveInvoiceCustomer([...book, walkIn], input({ name: 'Walk-in cash sale (Quick Sale)' }))?.id, 'w');
  assert.equal(resolveInvoiceCustomer(book, input({ name: 'Walk-in cash sale (Quick Sale)' })), undefined);
});
