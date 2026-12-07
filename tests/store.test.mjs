import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { rows } from './store-fixture.mjs';
registerHooks({ resolve(spec, ctx, next) {
  if (['firebase/firestore', 'firebase/auth', './firebase', './firestoreDb'].includes(spec))
    return { url: new URL('./store-fixture.mjs', import.meta.url).href, shortCircuit: true };
  return next(spec, ctx);
} });
const { recordPaymentAtomic, createInvoiceAtomic, deleteInvoiceWithoutPayments } = await import('../services/firestoreStore.ts');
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

test('a sale for an existing name without a phone asks instead of merging, even from a stale snapshot', async () => {
  rows.clear();
  const at = '2026-12-05T00:00:00.000Z';
  const item = { id: 'item', name: 'Fixture', sku: 'F', quantity: 5, price: 250, ownerId: 'merchant' };
  rows.set('items/item', item);
  rows.set('customers/c1', { ownerId: 'merchant', name: 'Rahim', phone: '01711000001', currentAddress: '', addressHistory: [], createdAt: at, updatedAt: at });
  // The caller's snapshot has not loaded any customers.
  const stale = { items: [item], invoices: [], customers: [], payments: [] };
  await assert.rejects(createInvoiceAtomic('merchant', stale, { customerName: 'rahim',
    items: [{ itemId: 'item', quantity: 1 }], paid: false, vatRate: 0 }), { code: 'shonchoy/customer-name-ambiguous' });
  assert.equal(rows.get('items/item').quantity, 5, 'a refused sale changes no stock');
  const sale = await createInvoiceAtomic('merchant', stale, { customerName: 'Rahim', customerPhone: '+880 1711-000001',
    items: [{ itemId: 'item', quantity: 1 }], paid: false, vatRate: 0 });
  assert.equal(sale.customerId, 'c1');
  assert.equal([...rows.keys()].filter((key) => key.startsWith('customers/')).length, 1);
});

test('a payment above the remaining due is refused and changes nothing', async () => {
  rows.clear();
  const invoice = { id: 'inv', ownerId: 'merchant', invoiceNumber: 'INV-1', customerName: 'Fixture', total: 1000, paid: false, amountPaid: 400 };
  rows.set('invoices/inv', invoice);
  const pay = (transactionId, amount) => recordPaymentAtomic('merchant', { invoices: [invoice], payments: [] },
    { invoiceId: 'inv', method: 'cash', transactionId, amount });
  await assert.rejects(pay('over', 600.01), { code: 'shonchoy/payment-exceeds-due', details: { due: 600 } });
  assert.equal(rows.get('invoices/inv').amountPaid, 400);
  assert.equal([...rows.keys()].filter((key) => key.startsWith('payments/')).length, 0);
  await pay('exact', 600);
  assert.equal(rows.get('invoices/inv').paid, true);
  await assert.rejects(pay('after', 1), { code: 'shonchoy/invoice-settled' });
});

test('an invoice with any recorded payment cannot be deleted', async () => {
  const unpaid = { id: 'a', paid: false, total: 100 };
  for (const invoice of [{ ...unpaid, paid: true }, { ...unpaid, amountPaid: 40 }]) {
    await assert.rejects(deleteInvoiceWithoutPayments(invoice, []), { code: 'shonchoy/invoice-has-payments' });
  }
  await assert.rejects(deleteInvoiceWithoutPayments(unpaid, [{ id: 'p', invoiceId: 'a' }]), { code: 'shonchoy/invoice-has-payments' });
});

test('deleting an unpaid invoice restores its stock in one transaction', async () => {
  rows.clear();
  const item = { id: 'item', name: 'Fixture', sku: 'F', quantity: 5, price: 250, ownerId: 'merchant' };
  rows.set('items/item', item);
  const state = { items: [item], invoices: [], customers: [], payments: [] };
  const sale = await createInvoiceAtomic('merchant', state, {
    customerName: 'Synthetic', items: [{ itemId: 'item', quantity: 2 }], paid: false, vatRate: 0,
  });
  assert.equal(rows.get('items/item').quantity, 3);
  await deleteInvoiceWithoutPayments(sale, []);
  assert.equal(rows.has('invoices/' + sale.id), false);
  assert.equal(rows.get('items/item').quantity, 5);
  await assert.rejects(
    deleteInvoiceWithoutPayments({ ...sale, paid: true, amountPaid: sale.total }, []),
    { code: 'shonchoy/invoice-has-payments' }
  );
});

test('a concurrent sale never observes half-restored stock while an unpaid invoice is deleted', async () => {
  rows.clear();
  const item = { id: 'item', name: 'Fixture', sku: 'F', quantity: 5, price: 100, ownerId: 'merchant' };
  rows.set('items/item', item);
  const state = { items: [item], invoices: [], customers: [], payments: [] };
  const unpaid = await createInvoiceAtomic('merchant', state, {
    customerName: 'Hold', items: [{ itemId: 'item', quantity: 2 }], paid: false, vatRate: 0,
  });
  assert.equal(rows.get('items/item').quantity, 3);
  const live = { items: [{ ...item, quantity: 3 }], invoices: [unpaid], customers: [], payments: [] };
  // Delete restores +2 while a sale takes the visible remaining 3. Whichever
  // commits first, the other retries on the conflict and both succeed with
  // stock ending at 2 — never a torn restore.
  const attempts = await Promise.allSettled([
    deleteInvoiceWithoutPayments(unpaid, []),
    createInvoiceAtomic('merchant', live, {
      customerName: 'Buyer', items: [{ itemId: 'item', quantity: 3 }], paid: true, vatRate: 0, paymentMethod: 'cash',
    }),
  ]);
  assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 2);
  assert.equal(rows.has('invoices/' + unpaid.id), false);
  assert.equal(rows.get('items/item').quantity, 2);
  assert.equal([...rows.keys()].filter((key) => key.startsWith('invoices/')).length, 1);
});
