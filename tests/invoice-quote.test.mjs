// B2-2 (Checkpoint 1 condition 1): the in-app quote (Quick Sale and the
// invoice form) uses the server's domain/invoiceMath.ts, so the total the
// owner confirms is the total the server charges. A half-poisha VAT tie that
// main's float formula rounds down can no longer turn into a 409.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
registerHooks({ resolve(spec, ctx, next) {
  if (['firebase/firestore', 'firebase/auth', './firebase'].includes(spec))
    return { url: new URL('./store-fixture.mjs', import.meta.url).href, shortCircuit: true };
  return next(spec, ctx);
} });
const { quoteInvoice } = await import('../services/invoiceQuote.ts');
const { createInvoiceAtomic } = await import('../services/firestoreStore.ts');
const { MemoryLedgerStore } = await import('../server/ledger/memoryStore.ts');
const { startLedgerServer } = await import('./ledger-api-harness.mjs');

let ledger;
const server = await startLedgerServer({ ledgerStore: new Proxy({}, { get: (_, key) => {
  const value = ledger[key];
  return typeof value === 'function' ? value.bind(ledger) : value;
} }) });
after(() => server.close());

// main @ 6bd3355's browser quote (QuickSaleDialog / CreateInvoiceModal), verbatim.
const moneyRound = (value) => Math.round(value * 100) / 100;
const oldQuote = (subtotal, vatRate) => moneyRound(moneyRound(subtotal) + moneyRound(moneyRound(subtotal) * moneyRound(vatRate) / 100));

function shop(price) {
  ledger = new MemoryLedgerStore();
  ledger.seed('users/shop', { uid: 'shop', invoicePrefix: 'INV-2026', defaultVatRate: 5 });
  ledger.seed('items/x', { ownerId: 'shop', name: 'Tie', sku: 'TIE', category: 'General', quantity: 10, price, lowStockThreshold: 1 });
  return { items: [{ id: 'x', name: 'Tie', sku: 'TIE', price, quantity: 10 }], invoices: [], customers: [], payments: [] };
}
const quickSale = (state, price, expectedTotal) => createInvoiceAtomic('shop', state, {
  customerName: 'Walk-in', items: [{ itemId: 'x', name: 'Tie', sku: 'TIE', price, quantity: 1 }],
  vatRate: 5, paid: true, paymentMethod: 'cash', requestId: `quick-${crypto.randomUUID()}`, expectedTotal,
});

test('৳0.10 at 5% (a half-poisha VAT): the quote equals the server total and the quick sale saves', async () => {
  const state = shop(0.10);
  const quote = quoteInvoice([{ quantity: 1, price: 0.10 }], 5);
  assert.deepEqual(quote, { subtotal: 0.1, vat: 0.01, total: 0.11 });
  const invoice = await quickSale(state, 0.10, quote.total);
  assert.equal(invoice.total, quote.total);
  assert.equal(invoice.vat, quote.vat);
});

test('৳2.90 at 5%: main\'s float quote said 3.04 (a 409); the shared quote says 3.05 and the sale saves', async () => {
  const quote = quoteInvoice([{ quantity: 1, price: 2.90 }], 5);
  assert.equal(oldQuote(2.90, 5), 3.04, 'the old browser formula rounds the exact half poisha down');
  assert.equal(quote.total, 3.05);
  const state = shop(2.90);
  await assert.rejects(quickSale(state, 2.90, oldQuote(2.90, 5)), { code: 'shonchoy/quick-sale-total-changed' },
    'the server refuses the old quote: this is the 409 the shared math removes');
  const invoice = await quickSale(state, 2.90, quote.total);
  assert.equal(invoice.total, 3.05);
});

test('many generated quick sales: the quote never disagrees with the server', async () => {
  let seed = 20261216;
  const r = (n) => { seed = (Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x9e3779b9) >>> 0; return seed % n; };
  for (let i = 0; i < 40; i++) {
    const price = (1 + r(200_000)) / 100;
    const state = shop(price);
    const quote = quoteInvoice([{ quantity: 1, price }], 5);
    const invoice = await quickSale(state, price, quote.total);
    assert.equal(invoice.total, quote.total, `price ${price}`);
  }
});

test('Quick Sale and the invoice form compute their preview with quoteInvoice, not a float formula', () => {
  for (const file of ['components/QuickSaleDialog.tsx', 'components/Modals.tsx']) {
    const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    assert.match(source, /import \{ quoteInvoice \} from '\.\.\/services\/invoiceQuote'/, file);
    assert.doesNotMatch(source, /subtotal \* \(?(moneyRound\()?vatRate/, `${file} must not keep the float VAT formula`);
  }
});
