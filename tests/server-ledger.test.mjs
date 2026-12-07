// The server ledger core (B-1) over the optimistic in-memory store.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryLedgerStore } from '../server/ledger/memoryStore.ts';
import { createSale, recordPayment } from '../server/ledger/ledger.ts';
import { adjustStock, archive, cancelInvoice, createItem } from '../server/ledger/corrections.ts';
import { checkLedger } from '../domain/invariants.ts';

const uid = 'shopA';
function shop(items = [{ id: 'rice', quantity: 5, price: 250 }], profile = { defaultVatRate: 0 }) {
  const store = new MemoryLedgerStore();
  store.seed(`users/${uid}`, { uid, invoicePrefix: 'INV-2026', ...profile });
  for (const item of items) store.seed(`items/${item.id}`, { ownerId: uid, name: item.id, sku: item.id.toUpperCase(), category: 'General', lowStockThreshold: 1, ...item });
  return store;
}
// PR A: a bare repeated name is ambiguous, so each default buyer is distinct.
let buyer = 0;
const sale = (overrides = {}) => ({ requestId: `req-${crypto.randomUUID()}`, customerName: `Synthetic ${++buyer}`, items: [{ itemId: 'rice', quantity: 1 }], paid: false, ...overrides });
const rows = (store, c) => store.list(c).map(({ id, data }) => ({ id, ...data })).filter((r) => r.ownerId === uid);
const ledgerOf = (store) => ({
  invoices: rows(store, 'invoices'), payments: rows(store, 'payments'), creditNotes: rows(store, 'creditNotes'),
  items: rows(store, 'items'), stockMovements: rows(store, 'stockMovements'),
  invoiceCounter: store.read(`users/${uid}/counters/invoice`)?.value,
  creditNoteCounter: store.read(`users/${uid}/counters/creditNote`)?.value,
});
const count = (store, c) => store.list(c).length;
const clean = (store) => assert.deepEqual(checkLedger(ledgerOf(store)), []);
const movesOf = (store, itemId) => rows(store, 'stockMovements').filter((m) => m.itemId === itemId).sort((a, b) => a.seq - b.seq);

test('a sale numbers the invoice, prices VAT from the saved rate, moves stock with movements and audits it', async () => {
  const store = shop(undefined, { defaultVatRate: 5 });
  const first = await createSale(store, uid, sale({ items: [{ itemId: 'rice', quantity: 2 }] }));
  const second = await createSale(store, uid, sale({ customerName: 'Other', customerPhone: '01700000002' }));
  assert.equal(first.invoiceNumber, 'INV-2026-1001');
  assert.equal(second.invoiceNumber, 'INV-2026-1002');
  assert.deepEqual([first.subtotal, first.vatRate, first.vat, first.total], [500, 5, 25, 525]);
  const stored = store.read(`invoices/${first.id}`);
  assert.deepEqual([stored.subtotal, stored.vat, stored.total], [500, 25, 525], 'stored amounts stay decimal taka');
  assert.equal(stored.cancelled, undefined);
  assert.equal(store.read('items/rice').quantity, 2);
  assert.deepEqual(movesOf(store, 'rice').map((m) => [m.kind, m.from, m.to]), [['opening', 0, 5], ['sale', 5, 3], ['sale', 3, 2]]);
  assert.equal(store.read('items/rice').movementSeq, 3);
  assert.equal(count(store, 'customers'), 2);
  assert.deepEqual(rows(store, 'auditEvents').map((e) => e.action), ['sale', 'sale']);
  clean(store);
});

test('C2: the VAT rate comes from the saved setting; a client rate that differs is refused and nothing is written', async () => {
  const store = shop(undefined, { defaultVatRate: 7.5 });
  await assert.rejects(createSale(store, uid, sale({ vatRate: 0 })), { code: 'shonchoy/vat-rate-changed' });
  assert.equal(count(store, 'invoices'), 0);
  assert.equal(store.read('items/rice').quantity, 5);
  const ok = await createSale(store, uid, sale({ vatRate: 7.5 }));
  assert.deepEqual([ok.vatRate, ok.vat, ok.total], [7.5, 18.75, 268.75]);
  const noProfileRate = shop(undefined, {});
  const defaulted = await createSale(noProfileRate, uid, sale());
  assert.equal(defaulted.vatRate, 5, "main's default rate applies when none is saved");
  const badSaved = shop(undefined, { defaultVatRate: 5.555 });
  await assert.rejects(createSale(badSaved, uid, sale()), { code: 'shonchoy/invalid-request' });
});

test('C2: VAT rounds once per invoice, half up, on the poisha subtotal', async () => {
  // 3 x 0.10 = 30 poisha at 5% = 1.5 poisha -> 2 poisha.
  const store = shop([{ id: 'pin', quantity: 9, price: 0.1 }], { defaultVatRate: 5 });
  const inv = await createSale(store, uid, sale({ items: [{ itemId: 'pin', quantity: 3 }] }));
  assert.deepEqual([inv.subtotal, inv.vat, inv.total], [0.3, 0.02, 0.32]);
});

test('C2: an item price with more than two decimals, or an over-cap total, is refused', async () => {
  const store = shop([{ id: 'odd', quantity: 5, price: 10.005 }, { id: 'gold', quantity: 100, price: 100_000_000 }]);
  await assert.rejects(createSale(store, uid, sale({ items: [{ itemId: 'odd', quantity: 1 }] })), { code: 'shonchoy/invalid-price' });
  await assert.rejects(createSale(store, uid, sale({ items: [{ itemId: 'gold', quantity: 21 }] })), { code: 'shonchoy/invalid-price' });
  await assert.rejects(createSale(store, uid, sale({ expectedTotal: 2_000_000_001 })), { code: 'shonchoy/invalid-request' });
  await assert.rejects(createSale(store, uid, sale({ expectedTotal: 250.001 })), { code: 'shonchoy/invalid-request' });
  assert.equal(count(store, 'invoices'), 0);
});

test('a retried request returns the same invoice; the same key with a different payload is refused', async () => {
  const store = shop();
  const request = sale({ requestId: 'req-1' });
  const [a, b] = await Promise.all([createSale(store, uid, request), createSale(store, uid, { ...request })]);
  assert.equal(a.id, b.id);
  assert.equal(count(store, 'invoices'), 1);
  assert.equal(store.read('items/rice').quantity, 4);
  await assert.rejects(createSale(store, uid, { ...request, items: [{ itemId: 'rice', quantity: 2 }] }),
    { code: 'shonchoy/key-conflict' });
  assert.equal(store.read('items/rice').quantity, 4);
});

test("a key written by main's browser path (no fingerprint) still replays its invoice", async () => {
  const store = shop();
  const inv = await createSale(store, uid, sale({ requestId: 'legacy-req' }));
  // The browser path's marker is { invoiceId } only, with no fingerprint.
  const [path] = store.list(`users/${uid}/invoiceKeys`).map(({ id }) => `users/${uid}/invoiceKeys/${id}`);
  store.seed(path, { invoiceId: inv.id });
  const again = await createSale(store, uid, sale({ requestId: 'legacy-req', items: [{ itemId: 'rice', quantity: 3 }] }));
  assert.equal(again.id, inv.id);
});

test('two sessions selling four of five units commit exactly one sale', async () => {
  const store = shop();
  const attempts = await Promise.allSettled([
    createSale(store, uid, sale({ items: [{ itemId: 'rice', quantity: 4 }] })),
    createSale(store, uid, sale({ items: [{ itemId: 'rice', quantity: 4 }] })),
  ]);
  assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 1);
  const rejected = attempts.find((a) => a.status === 'rejected').reason;
  assert.equal(rejected.code, 'shonchoy/insufficient-stock');
  assert.equal(store.read('items/rice').quantity, 1);
  clean(store);
});

test("another shop's records look missing, and a body naming an owner is refused with 400", async () => {
  const store = shop();
  store.seed('items/theirs', { ownerId: 'shopB', name: 'x', sku: 'X', quantity: 9, price: 1 });
  await assert.rejects(createSale(store, uid, sale({ items: [{ itemId: 'theirs', quantity: 1 }] })), { code: 'shonchoy/not-found', status: 404 });
  await assert.rejects(createSale(store, uid, sale({ ownerId: 'shopB' })), { code: 'shonchoy/invalid-request', status: 400 });
  await assert.rejects(createSale(store, uid, sale({ uid: 'shopB' })), { code: 'shonchoy/invalid-request', status: 400 });
  await assert.rejects(recordPayment(store, uid, { invoiceId: 'x', method: 'cash', transactionId: 'T', amount: 1, ownerId: 'shopB' }),
    { code: 'shonchoy/invalid-request', status: 400 });
  assert.equal(count(store, 'invoices'), 0);
  assert.equal(store.read('items/theirs').quantity, 9);
});

test('C8: a sale holds at most 50 lines', async () => {
  const items = Array.from({ length: 51 }, (_, i) => ({ id: `i${i}`, quantity: 2, price: 1 }));
  const store = shop(items);
  const lines = (n) => items.slice(0, n).map((it) => ({ itemId: it.id, quantity: 1 }));
  await assert.rejects(createSale(store, uid, sale({ items: lines(51) })), { code: 'shonchoy/invalid-request', status: 400 });
  const ok = await createSale(store, uid, sale({ items: lines(50) }));
  assert.equal(ok.items.length, 50);
  // 50 items + 100 movements + customer + counter + invoice + audit = 154 writes, well under 500.
  assert.equal(count(store, 'stockMovements'), 100);
  clean(store);
});

test('Quick Sale refuses a changed total and changed stock without writing', async () => {
  const store = shop();
  await assert.rejects(createSale(store, uid, sale({ paid: true, paymentMethod: 'cash', expectedTotal: 249 })),
    { code: 'shonchoy/quick-sale-total-changed' });
  await assert.rejects(createSale(store, uid, sale({ items: [{ itemId: 'rice', quantity: 6 }], paid: true, expectedTotal: 1500 })),
    { code: 'shonchoy/quick-sale-stock-changed' });
  assert.equal(count(store, 'invoices'), 0);
  const ok = await createSale(store, uid, sale({ paid: true, paymentMethod: 'cash', expectedTotal: 250 }));
  assert.equal(ok.paid, true);
  assert.equal(count(store, 'payments'), 1);
  assert.equal(count(store, `users/${uid}/paymentKeys`), 1, 'an upfront receipt writes its payment key');
  clean(store);
});

test('payments are capped at the due in poisha, retries do not duplicate, and a reused ID is refused', async () => {
  const store = shop([{ id: 'rice', quantity: 5, price: 333.33 }]);
  const inv = await createSale(store, uid, sale());
  await assert.rejects(recordPayment(store, uid, { invoiceId: inv.id, method: 'cash', transactionId: 'T1', amount: 333.34 }),
    { code: 'shonchoy/payment-exceeds-due' });
  await assert.rejects(recordPayment(store, uid, { invoiceId: inv.id, method: 'cash', transactionId: 'T1', amount: 0.001 }),
    { code: 'shonchoy/invalid-request' });
  await assert.rejects(recordPayment(store, uid, { invoiceId: inv.id, method: 'cash', transactionId: 'T1', amount: -1 }),
    { code: 'shonchoy/invalid-request' });
  const first = await recordPayment(store, uid, { invoiceId: inv.id, method: 'bkash', transactionId: ' t1 ', amount: 100 });
  const retry = await recordPayment(store, uid, { invoiceId: inv.id, method: 'bkash', transactionId: 'T1', amount: 100 });
  assert.equal(retry.replayed, true);
  assert.equal(retry.paymentId, first.paymentId);
  await assert.rejects(recordPayment(store, uid, { invoiceId: inv.id, method: 'cash', transactionId: 'T1', amount: 100 }),
    { code: 'shonchoy/payment-conflict' });
  const rest = await recordPayment(store, uid, { invoiceId: inv.id, method: 'cash', transactionId: 'T2', amount: 233.33 });
  assert.deepEqual([rest.paid, rest.due], [true, 0]);
  assert.equal(count(store, 'payments'), 2);
  clean(store);
});

test('cancel (unpaid): CN-1001, stock returns, the invoice is kept, dues fall to zero, nothing refunded', async () => {
  const store = shop();
  const inv = await createSale(store, uid, sale({ items: [{ itemId: 'rice', quantity: 2 }] }));
  const note = await cancelInvoice(store, uid, { requestId: 'c1', invoiceId: inv.id, reason: 'Customer returned' });
  assert.equal(note.number, 'CN-1001');
  assert.deepEqual([note.total, note.collected, note.refundMethod], [500, 0, '']);
  assert.equal(store.read('items/rice').quantity, 5);
  const stored = store.read(`invoices/${inv.id}`);
  assert.deepEqual([stored.cancelled, stored.creditNoteNumber, stored.creditNoteId], [true, 'CN-1001', note.id]);
  assert.equal(movesOf(store, 'rice').at(-1).kind, 'cancel');
  const replay = await cancelInvoice(store, uid, { requestId: 'c1', invoiceId: inv.id, reason: 'Customer returned' });
  assert.equal(replay.id, note.id);
  await assert.rejects(cancelInvoice(store, uid, { requestId: 'c2', invoiceId: inv.id, reason: 'Again' }), { code: 'shonchoy/invoice-cancelled' });
  await assert.rejects(cancelInvoice(store, uid, { requestId: 'c1', invoiceId: inv.id, reason: 'Different reason' }), { code: 'shonchoy/key-conflict' });
  await assert.rejects(recordPayment(store, uid, { invoiceId: inv.id, method: 'cash', transactionId: 'T9', amount: 1 }),
    { code: 'shonchoy/invoice-cancelled' });
  assert.equal(count(store, 'creditNotes'), 1);
  clean(store);
});

test('cancel (paid / part-paid): a refund method is required and only what was collected is refunded; receipts stay', async () => {
  const store = shop();
  const paid = await createSale(store, uid, sale({ paid: true, paymentMethod: 'cash' }));
  await assert.rejects(cancelInvoice(store, uid, { requestId: 'p1', invoiceId: paid.id, reason: 'Wrong item' }),
    { code: 'shonchoy/refund-method-required' });
  const note = await cancelInvoice(store, uid, { requestId: 'p1', invoiceId: paid.id, reason: 'Wrong item', refundMethod: 'cash' });
  assert.deepEqual([note.number, note.collected, note.refundMethod], ['CN-1001', 250, 'cash']);
  const part = await createSale(store, uid, sale({ items: [{ itemId: 'rice', quantity: 2 }] }));
  await recordPayment(store, uid, { invoiceId: part.id, method: 'bkash', transactionId: 'B1', amount: 120.5 });
  const second = await cancelInvoice(store, uid, { requestId: 'p2', invoiceId: part.id, reason: 'Changed mind', refundMethod: 'bkash' });
  assert.deepEqual([second.number, second.total, second.collected], ['CN-1002', 500, 120.5]);
  assert.equal(count(store, 'payments'), 2, 'receipts are kept');
  assert.equal(store.read('items/rice').quantity, 5);
  clean(store);
});

test('C4: cancel of a legacy invoice whose item was deleted skips that restock, records it, and still issues the CN', async () => {
  const store = shop([{ id: 'rice', quantity: 5, price: 250 }, { id: 'oil', quantity: 3, price: 100 }]);
  // Legacy browser-written invoice (no server fields) for rice x1 and a since-deleted item.
  store.seed('invoices/legacy-1', {
    ownerId: uid, invoiceNumber: 'INV-2026-1001', customerId: 'c1', customerName: 'Legacy',
    items: [{ itemId: 'rice', name: 'rice', sku: 'RICE', quantity: 1, price: 250 }, { itemId: 'gone', name: 'gone', sku: 'GONE', quantity: 2, price: 50 }],
    subtotal: 350, vatRate: 0, vat: 0, total: 350, paid: false, paymentMethod: '',
  });
  // Archived items still take their stock back.
  await archive(store, uid, 'items', { requestId: 'a1', id: 'rice' });
  const note = await cancelInvoice(store, uid, { requestId: 'c1', invoiceId: 'legacy-1', reason: 'Old sale' });
  assert.equal(note.number, 'CN-1001');
  assert.deepEqual(note.skippedRestock, [{ itemId: 'gone', sku: 'GONE', quantity: 2 }]);
  const event = rows(store, 'auditEvents').find((e) => e.action === 'cancel');
  assert.deepEqual(event.summary.skippedRestock, note.skippedRestock);
  assert.equal(store.read('items/rice').quantity, 6, 'archived item restocked');
  assert.deepEqual(movesOf(store, 'rice').map((m) => [m.kind, m.from, m.to]), [['opening', 0, 5], ['cancel', 5, 6]]);
  clean(store);
});

test('C4: a legacy invoice with no lines is cancelled without a restock', async () => {
  const store = shop();
  store.seed('invoices/empty-1', {
    ownerId: uid, invoiceNumber: 'INV-2026-1001', customerId: 'c1', customerName: 'Legacy', items: [],
    subtotal: 0, vatRate: 0, vat: 0, total: 0, paid: false, paymentMethod: '',
  });
  const note = await cancelInvoice(store, uid, { requestId: 'c1', invoiceId: 'empty-1', reason: 'Empty' });
  assert.equal(note.number, 'CN-1001');
  assert.equal(count(store, 'stockMovements'), 0);
});

test('C4: counters are seeded from the ledger, advance only, and a counter ahead of the ledger is kept', async () => {
  const seeded = shop();
  for (const n of [1001, 1002, 1003]) {
    seeded.seed(`invoices/old-${n}`, { ownerId: uid, invoiceNumber: `INV-2026-${n}`, customerId: 'c', customerName: 'x',
      items: [], subtotal: 0, vatRate: 0, vat: 0, total: 0, paid: false });
  }
  assert.equal((await createSale(seeded, uid, sale())).invoiceNumber, 'INV-2026-1004');
  assert.equal(seeded.read(`users/${uid}/counters/invoice`).value, 4);

  const ahead = shop();
  ahead.seed(`invoices/old-1001`, { ownerId: uid, invoiceNumber: 'INV-2026-1001', customerId: 'c', customerName: 'x',
    items: [], subtotal: 0, vatRate: 0, vat: 0, total: 0, paid: false });
  ahead.seed(`users/${uid}/counters/invoice`, { value: 7 });
  assert.equal((await createSale(ahead, uid, sale())).invoiceNumber, 'INV-2026-1008');
  assert.equal(ahead.read(`users/${uid}/counters/invoice`).value, 8);

  ahead.seed(`users/${uid}/counters/creditNote`, { value: 4 });
  const inv = await createSale(ahead, uid, sale());
  const note = await cancelInvoice(ahead, uid, { requestId: 'x', invoiceId: inv.id, reason: 'Counter test' });
  assert.equal(note.number, 'CN-1005');
  clean(ahead);
});

test('C1: a count is refused if the shelf moved since the owner read it; deltas compose with sales', async () => {
  const store = shop();
  await createSale(store, uid, sale()); // 5 -> 4 between the owner reading 5 and saving the count
  await assert.rejects(adjustStock(store, uid, { requestId: 's1', itemId: 'rice', kind: 'count', expectedFrom: 5, quantity: 5 }),
    { code: 'shonchoy/stock-changed' });
  assert.equal(store.read('items/rice').quantity, 4, 'the sale is not silently un-sold');
  const counted = await adjustStock(store, uid, { requestId: 's2', itemId: 'rice', kind: 'count', expectedFrom: 4, quantity: 7 });
  assert.deepEqual([counted.from, counted.to], [4, 7]);
  await adjustStock(store, uid, { requestId: 's3', itemId: 'rice', kind: 'damage', delta: -2 });
  await adjustStock(store, uid, { requestId: 's4', itemId: 'rice', kind: 'received', delta: 10 });
  assert.equal(store.read('items/rice').quantity, 15);
  await assert.rejects(adjustStock(store, uid, { requestId: 's5', itemId: 'rice', kind: 'damage', delta: -16 }), { code: 'shonchoy/stock-below-zero' });
  await assert.rejects(adjustStock(store, uid, { requestId: 's6', itemId: 'rice', kind: 'count', quantity: 3 }), { code: 'shonchoy/invalid-request' });
  await assert.rejects(adjustStock(store, uid, { requestId: 's7', itemId: 'rice', kind: 'damage', delta: 2 }), { code: 'shonchoy/invalid-request' });
  const replay = await adjustStock(store, uid, { requestId: 's4', itemId: 'rice', kind: 'received', delta: 10 });
  assert.equal(replay.replayed, true);
  assert.equal(store.read('items/rice').quantity, 15);
  await assert.rejects(adjustStock(store, uid, { requestId: 's4', itemId: 'rice', kind: 'received', delta: 11 }), { code: 'shonchoy/key-conflict' });
  clean(store);
});

test('C1 race: a count racing a sale either is refused or happened first; a sale is never un-sold', async () => {
  for (let round = 0; round < 25; round++) {
    const store = shop();
    const [sold, counted] = await Promise.allSettled([
      createSale(store, uid, sale()),
      adjustStock(store, uid, { requestId: `r${round}`, itemId: 'rice', kind: 'count', expectedFrom: 5, quantity: 8 }),
    ]);
    assert.equal(sold.status, 'fulfilled');
    const qty = store.read('items/rice').quantity;
    if (counted.status === 'fulfilled') assert.equal(qty, 7, 'count first (5 -> 8), then the sale (8 -> 7)');
    else {
      assert.equal(counted.reason.code, 'shonchoy/stock-changed');
      assert.equal(qty, 4, 'sale first; the stale count is refused');
    }
    clean(store);
  }
});

test('C5: a quantity changed by the browser path since the last movement gets a resync movement', async () => {
  const store = shop();
  await createSale(store, uid, sale());
  const item = store.read('items/rice');
  store.seed('items/rice', { ...item, quantity: 9 }); // old client edit, no movement
  await createSale(store, uid, sale());
  assert.deepEqual(movesOf(store, 'rice').map((m) => [m.kind, m.from, m.to]),
    [['opening', 0, 5], ['sale', 5, 4], ['resync', 4, 9], ['sale', 9, 8]]);
  clean(store);
  store.seed('items/rice', { ...store.read('items/rice'), quantity: 2 });
  assert.equal(checkLedger(ledgerOf(store))[0].rule, 'stock-movements-chain', 'the checker finds an unexplained change');
});

test('C6: item create writes the opening movement once; a CSV retry does not double-create', async () => {
  const store = shop([]);
  const row = { requestId: 'csv-row-1', name: 'Lentils', sku: 'len-1', price: 120.5, quantity: 12 };
  const [a, b] = await Promise.all([createItem(store, uid, row), createItem(store, uid, row)]);
  assert.equal(a.itemId, b.itemId);
  assert.equal(count(store, 'items'), 1);
  assert.equal(count(store, 'stockMovements'), 1);
  assert.equal(store.read(`items/${a.itemId}`).sku, 'LEN-1');
  await assert.rejects(createItem(store, uid, { ...row, quantity: 13 }), { code: 'shonchoy/key-conflict' });
  await assert.rejects(createItem(store, uid, { ...row, requestId: 'csv-row-2' }), { code: 'shonchoy/sku-taken' });
  await assert.rejects(createItem(store, uid, { ...row, requestId: 'csv-row-3', sku: 'X2', price: 1.234 }), { code: 'shonchoy/invalid-request' });
  clean(store);
});

test('C6: archive keys replay; an archived item cannot be sold and an archived customer is not matched', async () => {
  const store = shop([{ id: 'rice', quantity: 5, price: 250 }, { id: 'oil', quantity: 5, price: 100 }]);
  const first = await createSale(store, uid, sale({ customerName: 'Rahim', customerPhone: '01711111111' }));
  const archived = await archive(store, uid, 'items', { requestId: 'arch-1', id: 'rice' });
  assert.equal((await archive(store, uid, 'items', { requestId: 'arch-1', id: 'rice' })).replayed, true);
  await assert.rejects(archive(store, uid, 'customers', { requestId: 'arch-1', id: first.customerId }), { code: 'shonchoy/key-conflict' });
  assert.equal(archived.archived, true);
  await assert.rejects(createSale(store, uid, sale()), { code: 'shonchoy/item-archived' });
  await archive(store, uid, 'customers', { requestId: 'arch-2', id: first.customerId });
  const next = await createSale(store, uid, sale({ customerName: 'Rahim', customerPhone: '01711111111', items: [{ itemId: 'oil', quantity: 1 }] }));
  assert.notEqual(next.customerId, first.customerId, 'archived customer not matched');
  assert.ok(store.read(`invoices/${first.id}`), 'invoices stay');
  await assert.rejects(archive(store, uid, 'items', { requestId: 'arch-3', id: 'nope' }), { code: 'shonchoy/not-found' });
  assert.equal(rows(store, 'auditEvents').filter((e) => e.action.endsWith('archive')).length, 2);
});
