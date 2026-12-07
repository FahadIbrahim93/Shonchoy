// The browser store's ledger writes after the B-2 cutover: every sale, receipt
// and cancel goes through the server ledger API (services/ledgerApi.ts ->
// createApp -> in-memory ledger store). Same scenarios and assertions as the
// browser-transaction tests they replace; the unpaid-delete cases become
// credit-note cancels (B2-6: invoices are never deleted).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(spec, ctx, next) {
  if (['firebase/firestore', 'firebase/auth', './firebase'].includes(spec))
    return { url: new URL('./store-fixture.mjs', import.meta.url).href, shortCircuit: true };
  return next(spec, ctx);
} });
const store = await import('../services/firestoreStore.ts');
const { recordPaymentAtomic, createInvoiceAtomic, cancelInvoiceWithCreditNote } = store;
const { MemoryLedgerStore } = await import('../server/ledger/memoryStore.ts');
const { startLedgerServer } = await import('./ledger-api-harness.mjs');

let ledger = new MemoryLedgerStore();
// The app resolves the store per request, so each test swaps in a fresh one.
const server = await startLedgerServer({ ledgerStore: new Proxy({}, { get: (_, key) => {
  const value = ledger[key];
  return typeof value === 'function' ? value.bind(ledger) : value;
} }) });
after(() => server.close());

const uid = 'merchant';
function fresh() {
  ledger = new MemoryLedgerStore();
  ledger.seed(`users/${uid}`, { uid, invoicePrefix: 'INV-2026', defaultVatRate: 0 });
}
const keys = (prefix) => ledger.list(prefix).map(({ id }) => id);
const row = (path) => ledger.read(path);
const at = '2026-12-05T00:00:00.000Z';
const request = () => `req-${crypto.randomUUID()}`;

test('two installments and concurrent retries against a stale UI snapshot', async () => {
  fresh();
  const invoice = { id: 'inv', ownerId: uid, invoiceNumber: 'INV-1', customerId: 'c', customerName: 'Fixture', items: [], subtotal: 1000, vatRate: 0, vat: 0, total: 1000, paid: false };
  ledger.seed('invoices/inv', invoice);
  const pay = (transactionId, amount) => recordPaymentAtomic(uid, { invoices: [invoice], payments: [] },
    { invoiceId: 'inv', method: 'cash', transactionId, amount });
  const receipts = () => ledger.list('payments').map(({ data }) => data.amount);
  await Promise.all([pay('first', 400), pay('first', 400)]);
  assert.equal(row('invoices/inv').paid, false);
  assert.equal(1000 - row('invoices/inv').amountPaid, 600);
  assert.deepEqual(receipts(), [400]);
  await pay('second', 600);
  await pay('first', 400);
  assert.equal(row('invoices/inv').paid, true);
  assert.equal(row('invoices/inv').amountPaid, 1000);
  assert.deepEqual(receipts().sort((a, b) => a - b), [400, 600]);
});

test('two sessions selling four of five units commit exactly one complete sale', async () => {
  fresh();
  const item = { id: 'item', name: 'Fixture', sku: 'F', category: 'General', quantity: 5, price: 250, lowStockThreshold: 1, ownerId: uid };
  ledger.seed('items/item', item);
  const state = { items: [item], invoices: [], customers: [], payments: [] };
  const sell = () => createInvoiceAtomic(uid, state, { customerName: 'Synthetic',
    items: [{ itemId: 'item', name: 'Fixture', sku: 'F', price: 250, quantity: 4 }], paid: true, vatRate: 0, paymentMethod: 'cash', requestId: request() });
  const attempts = await Promise.allSettled([sell(), sell()]);
  assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 1);
  assert.match(attempts.find((a) => a.status === 'rejected').reason.message, /Insufficient stock.*available: 1/);
  assert.equal(row('items/item').quantity, 1);
  for (const collection of ['customers', 'invoices', 'payments'])
    assert.equal(keys(collection).length, 1);
});

test('a sale for an existing name without a phone asks instead of merging, even from a stale snapshot', async () => {
  fresh();
  const item = { id: 'item', name: 'Fixture', sku: 'F', category: 'General', quantity: 5, price: 250, lowStockThreshold: 1, ownerId: uid };
  ledger.seed('items/item', item);
  ledger.seed('customers/c1', { ownerId: uid, name: 'Rahim', phone: '01711000001', currentAddress: '', addressHistory: [], createdAt: at, updatedAt: at });
  // The caller's snapshot has not loaded any customers.
  const stale = { items: [item], invoices: [], customers: [], payments: [] };
  await assert.rejects(createInvoiceAtomic(uid, stale, { customerName: 'rahim',
    items: [{ itemId: 'item', quantity: 1 }], paid: false, vatRate: 0, requestId: request() }), { code: 'shonchoy/customer-name-ambiguous' });
  assert.equal(row('items/item').quantity, 5, 'a refused sale changes no stock');
  const sale = await createInvoiceAtomic(uid, stale, { customerName: 'Rahim', customerPhone: '+880 1711-000001',
    items: [{ itemId: 'item', quantity: 1 }], paid: false, vatRate: 0, requestId: request() });
  assert.equal(sale.customerId, 'c1');
  assert.equal(keys('customers').length, 1);
});

test('a payment above the remaining due is refused and changes nothing', async () => {
  fresh();
  const invoice = { id: 'inv', ownerId: uid, invoiceNumber: 'INV-1', customerId: 'c', customerName: 'Fixture', items: [], subtotal: 1000, vatRate: 0, vat: 0, total: 1000, paid: false, amountPaid: 400 };
  ledger.seed('invoices/inv', invoice);
  const pay = (transactionId, amount) => recordPaymentAtomic(uid, { invoices: [invoice], payments: [] },
    { invoiceId: 'inv', method: 'cash', transactionId, amount });
  await assert.rejects(pay('over', 600.01), { code: 'shonchoy/payment-exceeds-due', details: { due: 600 } });
  assert.equal(row('invoices/inv').amountPaid, 400);
  assert.equal(keys('payments').length, 0);
  await pay('exact', 600);
  assert.equal(row('invoices/inv').paid, true);
  await assert.rejects(pay('after', 1), { code: 'shonchoy/invoice-settled' });
});

test('B2-1: the browser refuses to send a sale without a request ID', async () => {
  fresh();
  await assert.rejects(createInvoiceAtomic(uid, { items: [], invoices: [], customers: [], payments: [] }, {
    customerName: 'Synthetic', items: [{ itemId: 'item', quantity: 1 }], paid: false, vatRate: 0, requestId: '',
  }), { code: 'shonchoy/invalid-request' });
  assert.equal(keys('invoices').length, 0);
});

test('B2-6: the browser store has no delete path for invoices, items or customers', () => {
  for (const name of ['deleteInvoiceWithoutPayments', 'deleteInventoryItem', 'deleteCustomerRecord']) {
    assert.equal(store[name], undefined, `${name} must not exist after the lockdown`);
  }
});

test('an invoice with any recorded payment is cancelled with a credit note and a refund method, never deleted', async () => {
  fresh();
  const item = { id: 'item', name: 'Fixture', sku: 'F', category: 'General', quantity: 5, price: 100, lowStockThreshold: 1, ownerId: uid };
  ledger.seed('items/item', item);
  const sale = await createInvoiceAtomic(uid, { items: [item], invoices: [], customers: [], payments: [] }, {
    customerName: 'Synthetic', items: [{ itemId: 'item', quantity: 1 }], paid: false, vatRate: 0, requestId: request(),
  });
  await recordPaymentAtomic(uid, { invoices: [sale], payments: [] }, { invoiceId: sale.id, method: 'bkash', transactionId: 'TXN-40', amount: 40 });
  await assert.rejects(cancelInvoiceWithCreditNote(uid, { invoiceId: sale.id, reason: 'returned', requestId: request() }),
    { code: 'shonchoy/refund-method-required' });
  const note = await cancelInvoiceWithCreditNote(uid, { invoiceId: sale.id, reason: 'returned', refundMethod: 'bkash', requestId: request() });
  assert.equal(note.number, 'CN-1001');
  assert.equal(note.collected, 40);
  assert.equal(note.refundMethod, 'bkash');
  assert.equal(row(`invoices/${sale.id}`).cancelled, true, 'the invoice stays, marked cancelled');
  assert.equal(keys('payments').length, 1, 'the receipt stays');
});

test('cancelling an unpaid invoice restores its stock in one transaction', async () => {
  fresh();
  const item = { id: 'item', name: 'Fixture', sku: 'F', category: 'General', quantity: 5, price: 250, lowStockThreshold: 1, ownerId: uid };
  ledger.seed('items/item', item);
  const state = { items: [item], invoices: [], customers: [], payments: [] };
  const sale = await createInvoiceAtomic(uid, state, {
    customerName: 'Synthetic', items: [{ itemId: 'item', quantity: 2 }], paid: false, vatRate: 0, requestId: request(),
  });
  assert.equal(row('items/item').quantity, 3);
  const requestId = request();
  const note = await cancelInvoiceWithCreditNote(uid, { invoiceId: sale.id, reason: 'customer changed mind', requestId });
  assert.equal(row(`invoices/${sale.id}`).cancelled, true);
  assert.equal(row(`invoices/${sale.id}`).creditNoteNumber, note.number);
  assert.equal(row('items/item').quantity, 5);
  // A retry of the same cancel replays it; a second cancel is refused.
  const replay = await cancelInvoiceWithCreditNote(uid, { invoiceId: sale.id, reason: 'customer changed mind', requestId });
  assert.equal(replay.number, note.number);
  assert.equal(row('items/item').quantity, 5);
  await assert.rejects(cancelInvoiceWithCreditNote(uid, { invoiceId: sale.id, reason: 'customer changed mind', requestId: request() }),
    { code: 'shonchoy/invoice-cancelled' });
  assert.equal(keys('creditNotes').length, 1);
});

test('a concurrent sale never observes half-restored stock while an unpaid invoice is cancelled', async () => {
  fresh();
  const item = { id: 'item', name: 'Fixture', sku: 'F', category: 'General', quantity: 5, price: 100, lowStockThreshold: 1, ownerId: uid };
  ledger.seed('items/item', item);
  const state = { items: [item], invoices: [], customers: [], payments: [] };
  const unpaid = await createInvoiceAtomic(uid, state, {
    customerName: 'Hold', items: [{ itemId: 'item', quantity: 2 }], paid: false, vatRate: 0, requestId: request(),
  });
  assert.equal(row('items/item').quantity, 3);
  const live = { items: [{ ...item, quantity: 3 }], invoices: [unpaid], customers: [], payments: [] };
  // Cancel restores +2 while a sale takes the visible remaining 3. Whichever
  // commits first, the other retries on the conflict and both succeed with
  // stock ending at 2 — never a torn restore.
  const attempts = await Promise.allSettled([
    cancelInvoiceWithCreditNote(uid, { invoiceId: unpaid.id, reason: 'customer changed mind', requestId: request() }),
    createInvoiceAtomic(uid, live, {
      customerName: 'Buyer', items: [{ itemId: 'item', quantity: 3 }], paid: true, vatRate: 0, paymentMethod: 'cash', requestId: request(),
    }),
  ]);
  assert.deepEqual(attempts.map((a) => a.status), ['fulfilled', 'fulfilled'], String(attempts.find((a) => a.reason)?.reason));
  assert.equal(row(`invoices/${unpaid.id}`).cancelled, true);
  assert.equal(row('items/item').quantity, 2);
  assert.equal(keys('invoices').length, 2, 'both invoices stay; the cancelled one is kept with its credit note');
});

test('F1: after a paid invoice is cancelled on the server, all-time collections show it refunded and net', async () => {
  fresh();
  const { summarizeCollections } = await import('../services/paymentCollections.ts');
  const item = { id: 'item', name: 'Fixture', sku: 'F', category: 'General', quantity: 5, price: 100, lowStockThreshold: 1, ownerId: uid };
  ledger.seed('items/item', item);
  const state = { items: [item], invoices: [], customers: [], payments: [] };
  await createInvoiceAtomic(uid, state, { customerName: 'Keeps', items: [{ itemId: 'item', quantity: 2 }], paid: true,
    paymentMethod: 'cash', vatRate: 0, requestId: request() });
  const returned = await createInvoiceAtomic(uid, state, { customerName: 'Returns', items: [{ itemId: 'item', quantity: 1 }], paid: true,
    paymentMethod: 'bkash', transactionId: 'TXN-F1', vatRate: 0, requestId: request() });
  await cancelInvoiceWithCreditNote(uid, { invoiceId: returned.id, reason: 'returned', refundMethod: 'bkash', requestId: request() });
  const rows = (name) => ledger.list(name).map(({ id, data }) => ({ id, ...data }));
  const s = summarizeCollections(rows('payments'), rows('creditNotes'));
  assert.deepEqual(s.collectedByMethod, { cash: 200, bkash: 100, nagad: 0 }, 'the receipts stay');
  assert.deepEqual(s.refundedByMethod, { cash: 0, bkash: 100, nagad: 0 });
  assert.deepEqual(s.netByMethod, { cash: 200, bkash: 0, nagad: 0 });
  assert.deepEqual([s.collectedTotal, s.refundedTotal, s.netTotal], [300, 100, 200]);
});

test('F6: a product import says why each skipped row was skipped (en/bn), and nothing is skipped silently', async () => {
  fresh();
  const { describeImport } = await import('../services/importSummary.ts');
  const live = { id: 'rice', ownerId: uid, name: 'Rice', sku: 'RICE', category: 'Grocery', quantity: 5, price: 100, lowStockThreshold: 1 };
  const archived = { id: 'soap', ownerId: uid, name: 'Soap', sku: 'SOAP', category: 'Home', quantity: 0, price: 40, lowStockThreshold: 1, archived: true };
  ledger.seed('items/rice', live);
  ledger.seed('items/soap', archived);
  ledger.seed('items/tea', { ownerId: uid, name: 'Tea', sku: 'TEA', category: 'Grocery', quantity: 1, price: 10, lowStockThreshold: 1 });
  const p = (name, sku, price = 50) => ({ name, sku, category: 'Grocery', quantity: 3, price, lowStockThreshold: 1 });
  // The screen's snapshot hasn't loaded TEA yet; the server still knows it.
  const snapshot = [live, archived];
  const first = await store.importInventoryItemsBatch(uid, snapshot, [
    p('Oil', 'oil'), p('', 'NONAME'), p('Rice again', 'rice'), p('Soap', 'SOAP'), p('Oil twice', 'OIL'),
    p('Gold', 'GOLD', 200_000_000), p('Tea', 'TEA'),
  ]);
  assert.equal(first.createdCount, 1);
  assert.deepEqual(first.skipped.map((s) => [s.row, s.reason, s.sku]), [
    [2, 'missing', 'NONAME'], [3, 'exists', 'RICE'], [4, 'archived', 'SOAP'], [5, 'repeated', 'OIL'], [6, 'invalid', 'GOLD'], [7, 'exists', 'TEA'],
  ]);
  assert.equal(first.skippedCount, first.skipped.length);
  assert.equal(ledger.list('items').filter(({ data }) => data.sku === 'OIL').length, 1);

  // A retry from a stale screen: the same row replays; changed values are refused, not overwritten.
  const retry = await store.importInventoryItemsBatch(uid, snapshot, [p('Oil', 'OIL')]);
  assert.deepEqual(retry.skipped.map((s) => s.reason), ['already-imported']);
  const changed = await store.importInventoryItemsBatch(uid, snapshot, [p('Oil', 'OIL', 99)]);
  assert.deepEqual(changed.skipped.map((s) => s.reason), ['changed']);
  assert.equal(ledger.list('items').find(({ data }) => data.sku === 'OIL').data.price, 50);

  const many = await store.importInventoryItemsBatch(uid, snapshot, Array.from({ length: 102 }, (_, i) => p(`Item ${i}`, `BULK-${i}`)));
  assert.equal(many.createdCount, 100);
  assert.deepEqual(many.skipped.map((s) => [s.row, s.reason]), [[101, 'over-limit'], [102, 'over-limit']]);

  const en = describeImport(first, 'en');
  assert.match(en, /^Imported 1 new product\(s\)\. Skipped 6:/);
  for (const part of ['missing name or SKU (1): NONAME', 'SKU already in Inventory (2): RICE, TEA', 'archived product (use a new SKU) (1): SOAP',
    'SKU repeated in the file (1): OIL', 'refused: check name, price and quantity (1): GOLD']) assert.ok(en.includes(part), part);
  const bn = describeImport(first, 'bn');
  assert.ok(bn.startsWith('1টি নতুন পণ্য যোগ হয়েছে। 6টি বাদ গেছে:'), bn);
  assert.ok(bn.includes('আর্কাইভ করা পণ্যের SKU (নতুন SKU দিন) (1): SOAP'), bn);
  assert.match(describeImport(many, 'en'), /over the 100-row limit \(import the rest separately\) \(2\): BULK-100, BULK-101/);
});
