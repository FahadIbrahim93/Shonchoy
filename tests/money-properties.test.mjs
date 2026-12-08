// Property-style checks for the canonical money rules. A seeded PRNG keeps the
// samples reproducible per run without adding a property-test dependency.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addPoisha, fromPoisha, roundTaka, toPoisha } from '../domain/money.ts';
import {
  collectedTaka,
  computeInvoiceTotals,
  duePoisha,
  lineTotalPoisha,
  normalizeVatRate,
} from '../domain/invoiceMath.ts';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SAMPLE = 1000;
const rng = mulberry32(0x5c0_1c4e);
const int = (min, max) => min + Math.floor(rng() * (max - min + 1));
const takaFromPoisha = (poisha) => fromPoisha(poisha);

test('toPoisha/fromPoisha round-trip exactly for whole-poisha amounts', () => {
  for (let i = 0; i < SAMPLE; i += 1) {
    const poisha = int(0, 999_999_999);
    const taka = takaFromPoisha(poisha);
    assert.equal(toPoisha(taka), poisha, `poisha ${poisha}`);
    assert.equal(fromPoisha(toPoisha(taka)), taka, `taka ${taka}`);
  }
});

test('roundTaka is idempotent and never moves more than half a paisha', () => {
  for (let i = 0; i < SAMPLE; i += 1) {
    const raw = rng() * 1_000_000;
    const rounded = roundTaka(raw);
    assert.equal(roundTaka(rounded), rounded, `raw ${raw}`);
    assert.ok(
      Math.abs(rounded - raw) <= 0.005 + 1e-9,
      `raw ${raw} rounded ${rounded}`
    );
  }
});

test('addPoisha sums truncated parts independent of order', () => {
  for (let i = 0; i < 200; i += 1) {
    const parts = Array.from({ length: int(2, 6) }, () => (rng() - 0.5) * 200_000);
    const expected = parts.reduce((sum, part) => sum + Math.trunc(part), 0);
    assert.equal(addPoisha(...parts), expected);
    const shuffled = [...parts].reverse();
    assert.equal(addPoisha(...shuffled), expected);
  }
});

test('invoice subtotal is the sum of per-line poisha and total adds VAT', () => {
  for (let i = 0; i < SAMPLE; i += 1) {
    const lines = Array.from({ length: int(0, 6) }, () => ({
      quantity: int(1, 50),
      price: takaFromPoisha(int(1, 5_000_00)),
    }));
    const rate = rng() < 0.3 ? 0 : int(0, 100);
    const totals = computeInvoiceTotals(lines, rate);
    const expectedSubtotal = lines.reduce(
      (sum, line) => sum + line.quantity * toPoisha(line.price),
      0
    );
    assert.equal(totals.subtotalPoisha, expectedSubtotal);
    assert.equal(totals.totalPoisha, totals.subtotalPoisha + totals.vatPoisha);
    assert.equal(totals.subtotal, fromPoisha(totals.subtotalPoisha));
    assert.equal(totals.total, fromPoisha(totals.totalPoisha));
    assert.equal(totals.vatPoisha, toPoisha(totals.vat));
    assert.ok(totals.vatPoisha >= 0);
    assert.ok(totals.totalPoisha >= totals.subtotalPoisha);
    if (rate === 0) {
      assert.equal(totals.vatPoisha, 0);
      assert.equal(totals.totalPoisha, totals.subtotalPoisha);
    }
    // VAT is rounded on the subtotal, then to poisha: at most one paisha drift.
    const exactVat = (totals.subtotalPoisha * totals.vatRate) / 100;
    assert.ok(
      Math.abs(totals.vatPoisha - exactVat) <= 1 + 1e-9,
      `vat ${totals.vatPoisha} vs ${exactVat}`
    );
  }
});

test('normalizeVatRate stays in [0,100], two decimals, and is idempotent', () => {
  for (let i = 0; i < SAMPLE; i += 1) {
    const raw = rng() * 300 - 100;
    const rate = normalizeVatRate(raw);
    assert.ok(rate >= 0 && rate <= 100, `raw ${raw} rate ${rate}`);
    assert.equal(normalizeVatRate(rate), rate);
    assert.ok(Math.abs(rate * 100 - Math.round(rate * 100)) < 1e-9);
  }
});

test('duePoisha is clamped, uses whole poisha, and shrinks as payments grow', () => {
  for (let i = 0; i < SAMPLE; i += 1) {
    const total = takaFromPoisha(int(0, 10_000_00));
    const paid = takaFromPoisha(int(0, 10_000_00));
    const due = duePoisha(total, paid);
    assert.equal(due, Math.max(0, toPoisha(total) - toPoisha(paid)));
    assert.ok(due >= 0);
    assert.equal(duePoisha(total, total), 0);
    assert.equal(duePoisha(total, total + 1), 0);
    const morePaid = paid + takaFromPoisha(int(0, 500_00));
    assert.ok(duePoisha(total, morePaid) <= due);
  }
});

test('lineTotalPoisha ignores non-positive or non-finite quantities', () => {
  assert.equal(lineTotalPoisha(0, 99), 0);
  assert.equal(lineTotalPoisha(-3, 99), 0);
  assert.equal(lineTotalPoisha(Number.NaN, 99), 0);
  for (let i = 0; i < SAMPLE; i += 1) {
    const quantity = int(1, 100);
    const price = takaFromPoisha(int(0, 10_000_00));
    assert.equal(lineTotalPoisha(quantity, price), quantity * toPoisha(price));
  }
});

test('collectedTaka prefers amountPaid and falls back to paid total', () => {
  for (let i = 0; i < SAMPLE; i += 1) {
    const total = takaFromPoisha(int(0, 10_000_00));
    const amountPaid = takaFromPoisha(int(0, 10_000_00));
    const paid = rng() < 0.5;
    assert.equal(collectedTaka({ amountPaid, paid, total }), amountPaid);
    assert.equal(collectedTaka({ paid: true, total }), total);
    assert.equal(collectedTaka({ paid: false, total }), 0);
    assert.equal(collectedTaka({}), 0);
  }
});