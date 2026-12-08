// Follow-up F1: the Payments screen's all-time collections are shown split into
// collected before refunds / refunded / net, per method and in total, using the
// same refund rule as the day-end report (credit notes refund the full collected
// amount through one method). Synthetic records only.
process.env.TZ = 'America/Los_Angeles';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { summarizeCollections, sumRefundedByMethod, sumCollectedByMethod, collectionSummaryFromCents, toMethodCents } = await import('../services/paymentCollections.ts');
const { buildDayEndReport, dhakaDay } = await import('../services/dayEndReport.ts');

const payment = (id, invoiceId, amount, createdAt, method = 'cash', extra = {}) => ({
  id, invoiceId, invoiceNumber: `INV-2026-${invoiceId}`, customerName: 'Synthetic Buyer',
  method, transactionId: `TXN-${id}`, amount, status: 'completed', createdAt, ...extra,
});
const note = (n, invoiceId, total, collected, refundMethod, createdAt) => ({
  id: `cn-${n}`, number: `CN-${n}`, invoiceId, invoiceNumber: `INV-2026-${invoiceId}`, total, collected, refundMethod, createdAt,
});
const invoice = (id, total, createdAt, amountPaid, extra = {}) => ({
  id, invoiceNumber: `INV-2026-${id}`, customerName: 'Synthetic Buyer', items: [],
  subtotal: total, vatRate: 0, vat: 0, total, amountPaid, paid: amountPaid >= total, createdAt, ...extra,
});
const DEC5 = '2026-12-05T04:00:00.000Z';
const DEC6 = '2026-12-06T04:00:00.000Z';
const DEC7 = '2026-12-07T04:00:00.000Z';

// A shop over three days: a paid cash sale, a bKash sale cancelled the next day
// (refunded by bKash), a part-paid cash invoice cancelled (refunds only what
// was collected), an unpaid cancel (no refund) and noise that never counts.
const invoices = [
  invoice('1001', 1000, DEC5, 1000),
  invoice('1002', 250.5, DEC5, 250.5, { cancelled: true, creditNoteNumber: 'CN-1001' }),
  invoice('1003', 600, DEC6, 200, { cancelled: true, creditNoteNumber: 'CN-1002' }),
  invoice('1004', 90, DEC6, 0, { cancelled: true, creditNoteNumber: 'CN-1003' }),
  invoice('1005', 300, DEC7, 300),
];
const payments = [
  payment('p1', '1001', 1000, DEC5, 'cash'),
  payment('p2', '1002', 250.5, DEC5, 'bkash'),
  payment('p3', '1003', 200, DEC6, 'cash'),
  payment('p4', '1005', 300, DEC7, 'nagad'),
  payment('p5', '1005', 999, DEC7, 'nagad', { status: 'pending' }),
  payment('p6', '1005', 999, DEC7, 'cash', { needsReview: true }),
];
const notes = [
  note(1001, '1002', 250.5, 250.5, 'bkash', DEC6),
  note(1002, '1003', 600, 200, 'cash', DEC7),
  note(1003, '1004', 90, 0, undefined, DEC6),
];

test('a cancelled paid invoice is taken off the all-time totals: before refunds, refunded and net', () => {
  const s = summarizeCollections(payments, notes);
  assert.deepEqual(s.collectedByMethod, { cash: 1200, bkash: 250.5, nagad: 300 });
  assert.deepEqual(s.refundedByMethod, { cash: 200, bkash: 250.5, nagad: 0 });
  assert.deepEqual(s.netByMethod, { cash: 1000, bkash: 0, nagad: 300 });
  assert.deepEqual([s.collectedTotal, s.refundedTotal, s.netTotal], [1750.5, 450.5, 1300]);
  assert.deepEqual(s.collectedByMethod, sumCollectedByMethod(payments), 'before refunds = the old gross figure');
});

test('without credit notes nothing changes, and a credit note listed twice refunds once', () => {
  const s = summarizeCollections(payments);
  assert.deepEqual(s.netByMethod, s.collectedByMethod);
  assert.equal(s.refundedTotal, 0);
  assert.deepEqual(sumRefundedByMethod([...notes, notes[0]]), { cash: 200, bkash: 250.5, nagad: 0 });
});

test('the all-time net equals the sum of every day-end net, so the two screens agree', () => {
  const days = [...new Set([...payments, ...notes, ...invoices].map((r) => dhakaDay(r.createdAt)))];
  const fromDays = { cash: 0, bkash: 0, nagad: 0 };
  const refundedFromDays = { cash: 0, bkash: 0, nagad: 0 };
  for (const day of days) {
    const r = buildDayEndReport(day, invoices, payments, notes);
    for (const m of ['cash', 'bkash', 'nagad']) {
      // On main, day-end collectedByMethod is already net after refunds.
      fromDays[m] += Math.round(r.collectedByMethod[m] * 100);
      refundedFromDays[m] += Math.round(r.refundedByMethod[m] * 100);
    }
  }
  const s = summarizeCollections(payments, notes);
  for (const m of ['cash', 'bkash', 'nagad']) {
    assert.equal(fromDays[m] / 100, s.netByMethod[m], `net ${m}`);
    assert.equal(refundedFromDays[m] / 100, s.refundedByMethod[m], `refunded ${m}`);
  }
});

test('the cents assembler used by the server equals the array summarizer', () => {
  const cents = collectionSummaryFromCents(
    toMethodCents(sumCollectedByMethod(payments)),
    toMethodCents(sumRefundedByMethod(notes))
  );
  assert.deepEqual(cents, summarizeCollections(payments, notes));
});

test('the Payments screen renders the split from the server summary (en/bn), not gross receipts', () => {
  const source = readFileSync(new URL('../components/PaymentsView.tsx', import.meta.url), 'utf8');
  assert.match(source, /\.collections\(\)/);
  assert.match(source, /summary\.netByMethod\[method\]/);
  assert.doesNotMatch(source, /sumCollectedByMethod/);
  for (const copy of ['Collected before refunds', 'Refunded', 'Net (kept)', 'ফেরতের আগে আদায়', 'ফেরত দেওয়া', 'নিট (হাতে থাকা)'])
    assert.ok(source.includes(copy), copy);
});
