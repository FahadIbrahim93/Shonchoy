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
