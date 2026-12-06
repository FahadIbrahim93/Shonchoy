import test from 'node:test';
import assert from 'node:assert/strict';
import { addPoisha, fromPoisha, poishaEqual, roundTaka, toPoisha } from '../domain/money.ts';
import {
  computeInvoiceTotals,
  duePoisha,
  lineTotalPoisha,
  normalizeVatRate,
} from '../domain/invoiceMath.ts';

test('toPoisha uses Math.round(taka * 100) for whole poisha', () => {
  assert.equal(toPoisha(10), 1000);
  assert.equal(toPoisha(10.005), 1001);
  assert.equal(toPoisha(10.004), 1000);
  assert.equal(toPoisha(0.1 + 0.2), 30);
  assert.equal(fromPoisha(1234), 12.34);
  // 1.005 is not exact in binary float; document Math.round(taka*100) behavior.
  assert.equal(toPoisha(1.005), Math.round(1.005 * 100));
  assert.equal(roundTaka(1.01), 1.01);
  assert.equal(roundTaka(2.345), 2.35);
  assert.equal(addPoisha(10, 20, -5), 25);
  assert.equal(poishaEqual(100, 100), true);
  assert.equal(poishaEqual(100.7, 100), true);
});

test('invoice totals sum line poisha and apply VAT like the client formula', () => {
  const lines = [
    { quantity: 2, price: 100 },
    { quantity: 1, price: 50.5 },
  ];
  assert.equal(lineTotalPoisha(2, 100), 20000);
  const zeroVat = computeInvoiceTotals(lines, 0);
  assert.equal(zeroVat.subtotalPoisha, 25050);
  assert.equal(zeroVat.vatPoisha, 0);
  assert.equal(zeroVat.totalPoisha, 25050);
  assert.equal(zeroVat.total, 250.5);

  const withVat = computeInvoiceTotals([{ quantity: 1, price: 100 }], 5);
  assert.equal(withVat.vatRate, 5);
  assert.equal(withVat.subtotal, 100);
  assert.equal(withVat.vat, 5);
  assert.equal(withVat.total, 105);
  assert.equal(normalizeVatRate(5.555), 5.56);
  assert.equal(normalizeVatRate(-1), 0);
  assert.equal(normalizeVatRate(200), 100);
});

test('duePoisha never goes negative and matches payment caps', () => {
  assert.equal(duePoisha(100, 40), 6000);
  assert.equal(duePoisha(100, 100), 0);
  assert.equal(duePoisha(100, 120), 0);
});
