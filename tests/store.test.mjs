import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { rows } from './store-fixture.mjs';
registerHooks({ resolve(spec, ctx, next) {
  if (['firebase/firestore', 'firebase/auth', './firebase'].includes(spec))
    return { url: new URL('./store-fixture.mjs', import.meta.url).href, shortCircuit: true };
  return next(spec, ctx);
} });
const { recordPaymentAtomic, createInvoiceAtomic } = await import('../services/firestoreStore.ts');
test('two installments and concurrent retries against a stale UI snapshot', async () => {
  rows.clear();
  const invoice = { id: 'inv', ownerId: 'merchant', invoiceNumber: 'INV-1', customerName: 'Fixture', total: 1000, paid: false };
  rows.set('invoices/inv', invoice);
  const pay = (transactionId, amount) => recordPaymentAtomic('merchant', { invoices: [invoice], payments: [] },
    { invoiceId: 'inv', method: 'cash', transactionId, amount });
  const receipts = () => [...rows].filter(([key]) => key.startsWith('payments/')).map(([, p]) => p.amount);
  await Promise.all([pay('first', 400), pay('first', 400)]);
  assert.equal(rows.get('invoices/inv').paid, false);
  assert.equal(1000 - rows.get('invoices/inv').amountPaid, 600);
  assert.deepEqual(receipts(), [400]);
  await pay('second', 600);
  await pay('first', 400);
  assert.equal(rows.get('invoices/inv').paid, true);
  assert.equal(rows.get('invoices/inv').amountPaid, 1000);
  assert.deepEqual(receipts(), [400, 600]);
});

test('two sessions selling four of five units commit exactly one complete sale', async () => {
  rows.clear();
  const item = { id: 'item', name: 'Fixture', sku: 'F', quantity: 5, price: 250, ownerId: 'merchant' };
  rows.set('items/item', item);
  const state = { items: [item], invoices: [], customers: [], payments: [] };
  const sell = () => createInvoiceAtomic('merchant', state, { customerName: 'Synthetic',
    items: [{ itemId: 'item', quantity: 4 }], paid: true, vatRate: 0, paymentMethod: 'cash' });
  const attempts = await Promise.allSettled([sell(), sell()]);
  assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 1);
  assert.match(attempts.find((a) => a.status === 'rejected').reason.message, /Insufficient stock.*available: 1/);
  assert.equal(rows.get('items/item').quantity, 1);
  for (const collection of ['customers', 'invoices', 'payments'])
    assert.equal([...rows.keys()].filter((key) => key.startsWith(collection + '/')).length, 1);
});
