// Money rules (C2) checked over many generated cases with a seeded generator,
// so a failure is reproducible. No extra test dependency.
import test from 'node:test';
import assert from 'node:assert/strict';
import { collectedPoisha, duePoisha, invoiceTotals } from '../domain/invoiceMath.ts';
import { fromPoisha, toPoisha, vatPoisha } from '../domain/money.ts';
import { MemoryLedgerStore } from '../server/ledger/memoryStore.ts';
import { createSale, recordPayment } from '../server/ledger/ledger.ts';

function rng(seed) {
  let s = seed >>> 0;
  return (n) => { s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0; return s % n; };
}

// main @ 6bd3355, services/firestoreStore.ts createInvoiceAtomic, verbatim arithmetic.
function mainTotals(lines, vatRate) {
  const subtotal = Math.round(lines.reduce((sum, l) => sum + l.quantity * l.price, 0) * 100) / 100;
  const safeVatRate = Math.round(vatRate * 100) / 100;
  const vat = Math.round(subtotal * (safeVatRate / 100) * 100) / 100;
  const total = Math.round((subtotal + vat) * 100) / 100;
  return { subtotal, vat, total };
}

const RATES = [0, 5, 7.5, 10, 15];
function generate(r) {
  const lines = Array.from({ length: 1 + r(8) }, () => ({ quantity: 1 + r(200), price: (1 + r(1_000_000)) / 100 }));
  const vatRate = r(2) ? RATES[r(RATES.length)] : r(10_001) / 100;
  return { lines, vatRate };
}

test('totals are whole poisha, add up, and use one half-up rounding per invoice', () => {
  const r = rng(20261207);
  for (let i = 0; i < 50_000; i++) {
    const { lines, vatRate } = generate(r);
    const t = invoiceTotals(lines, vatRate);
    for (const value of [t.subtotal, t.vat, t.total]) assert.ok(Number.isSafeInteger(value));
    assert.equal(t.subtotal, lines.reduce((s, l) => s + Math.round(l.price * 100) * l.quantity, 0));
    assert.equal(t.vat, Math.round((t.subtotal * Math.round(vatRate * 100)) / 10_000));
    assert.equal(t.total, t.subtotal + t.vat);
  }
});

test("server totals equal main's formula for two-decimal prices, except the documented half-poisha VAT case", () => {
  const r = rng(6_000_355);
  let halfCases = 0;
  let differing = 0;
  for (let i = 0; i < 200_000; i++) {
    const { lines, vatRate } = generate(r);
    const server = invoiceTotals(lines, vatRate);
    const main = mainTotals(lines, vatRate);
    assert.equal(toPoisha(main.subtotal), server.subtotal, 'subtotals always agree');
    const exactHalf = (server.subtotal * server.rateBps) % 10_000 === 5_000;
    if (exactHalf) halfCases++;
    if (toPoisha(main.vat) === server.vat) {
      assert.equal(toPoisha(main.total), server.total);
      continue;
    }
    // main multiplies floats; at an exact half poisha it can land just below
    // .5 and round down. The server's integer rule rounds up by one poisha.
    differing++;
    assert.ok(exactHalf, `VAT differs outside a half-poisha case: ${JSON.stringify({ lines, vatRate })}`);
    assert.equal(server.vat - toPoisha(main.vat), 1);
    assert.equal(server.total - toPoisha(main.total), 1);
  }
  assert.ok(halfCases > 0 && differing <= halfCases);
});

test('stored taka values round-trip exactly through poisha', () => {
  const r = rng(42);
  for (let i = 0; i < 100_000; i++) {
    const poisha = r(200_000_000_000);
    assert.equal(toPoisha(fromPoisha(poisha)), poisha);
  }
  assert.equal(vatPoisha(30, 500), 2, '1.5 poisha rounds half up to 2');
});

test('collected and due follow main: amountPaid, else the total when paid; cancelled owes nothing', () => {
  assert.equal(collectedPoisha({ total: 100, paid: true }), 10_000);
  assert.equal(collectedPoisha({ total: 100, paid: false, amountPaid: 40.5 }), 4_050);
  assert.equal(duePoisha({ total: 100, paid: false, amountPaid: 40.5 }), 5_950);
  assert.equal(duePoisha({ total: 100, paid: false, cancelled: true }), 0);
});

test('no sequence of payments collects more than the total', async () => {
  const r = rng(777);
  for (let run = 0; run < 60; run++) {
    const pricePoisha = 1 + r(1_000_000);
    const store = new MemoryLedgerStore();
    store.seed('users/s', { defaultVatRate: 0 });
    store.seed('items/x', { ownerId: 's', name: 'x', sku: 'X', quantity: 1, price: pricePoisha / 100 });
    const inv = await createSale(store, 's', { requestId: `prop-${run}`, customerName: 'P', items: [{ itemId: 'x', quantity: 1 }], paid: false });
    let accepted = 0;
    const attempts = 1 + r(8);
    for (let i = 0; i < attempts; i++) {
      const amount = 1 + r(1_200_000);
      try {
        await recordPayment(store, 's', { invoiceId: inv.id, method: 'cash', transactionId: `t${i}`, amount: amount / 100 });
        accepted += amount;
      } catch (error) {
        assert.ok(['shonchoy/payment-exceeds-due', 'shonchoy/invoice-settled'].includes(error.code), error.code);
      }
    }
    const stored = store.read(`invoices/${inv.id}`);
    assert.ok(accepted <= pricePoisha);
    assert.equal(toPoisha(stored.amountPaid ?? 0), accepted);
    assert.equal(stored.paid, accepted === pricePoisha);
    assert.equal(duePoisha(stored), pricePoisha - accepted);
  }
});
