// Day-end with credit notes (decided, design §4.3): a credit note is a
// separate minus line on the day it is issued, so a closed day never changes.
process.env.TZ = 'America/Los_Angeles';
import test from 'node:test';
import assert from 'node:assert/strict';
const { buildDayEndReport, dayEndCsv } = await import('../services/dayEndReport.ts');
const { due } = await import('../services/invoiceBalance.ts');

const invoice = (id, total, createdAt, amountPaid = 0, extra = {}) => ({
  id, invoiceNumber: `INV-2026-${id}`, customerName: 'Synthetic Buyer', items: [],
  subtotal: total, vatRate: 0, vat: 0, total, amountPaid, paid: amountPaid >= total, createdAt, ...extra,
});
const payment = (id, invoiceId, amount, createdAt, method = 'cash') => ({
  id, invoiceId, invoiceNumber: `INV-2026-${invoiceId}`, customerName: 'Synthetic Buyer',
  method, transactionId: `TXN-${id}`, amount, status: 'completed', createdAt,
});
const note = (n, invoiceId, total, collected, refundMethod, createdAt) => ({
  id: `cn-${n}`, number: `CN-${n}`, invoiceId, invoiceNumber: `INV-2026-${invoiceId}`, total, collected, refundMethod, createdAt,
});
const DEC5_10AM = '2026-12-05T04:00:00.000Z';
const DEC5_11AM = '2026-12-05T05:00:00.000Z';
const DEC5_4PM = '2026-12-05T10:00:00.000Z';
const DEC6_10AM = '2026-12-06T04:00:00.000Z';
const cancelled = { cancelled: true, creditNoteNumber: 'CN-1001' };

test('a same-day cancel of a cash sale nets to zero; gross stays, the credit note is a minus line', () => {
  const invoices = [invoice('1001', 1000, DEC5_10AM, 1000, cancelled)];
  const payments = [payment('p1', '1001', 1000, DEC5_10AM, 'cash')];
  const r = buildDayEndReport('2026-12-05', invoices, payments, [note(1001, '1001', 1000, 1000, 'cash', DEC5_4PM)]);
  assert.deepEqual([r.salesTotal, r.creditNoteTotal, r.netSalesTotal, r.creditNoteCount], [1000, 1000, 0, 1]);
  assert.deepEqual([r.collectedTotal, r.refundedTotal, r.netCollectedTotal, r.drawerCash], [1000, 1000, 0, 0]);
  assert.equal(r.remainingOnDayInvoices, 0);
});

test('a cross-day cancel leaves the closed day unchanged and shows as a minus on the later day, by refund method', () => {
  const invoices = [invoice('1001', 1000, DEC5_10AM, 400, cancelled)];
  const payments = [payment('p1', '1001', 400, DEC5_11AM, 'bkash')];
  const notes = [note(1001, '1001', 1000, 400, 'bkash', DEC6_10AM)];
  const dec5Before = buildDayEndReport('2026-12-05', [invoice('1001', 1000, DEC5_10AM, 400)], payments, []);
  const dec5After = buildDayEndReport('2026-12-05', invoices, payments, notes);
  for (const key of ['salesTotal', 'collectedTotal', 'netSalesTotal', 'netCollectedTotal', 'drawerCash', 'creditNoteTotal']) {
    assert.equal(dec5After[key], dec5Before[key], `Dec 5 ${key} does not change after a later cancel`);
  }
  const dec6 = buildDayEndReport('2026-12-06', invoices, payments, notes);
  assert.deepEqual([dec6.salesTotal, dec6.creditNoteTotal, dec6.netSalesTotal], [0, 1000, -1000]);
  assert.deepEqual(dec6.refundedByMethod, { cash: 0, bkash: 400, nagad: 0 }, 'a part-paid cancel refunds only what was collected');
  assert.deepEqual([dec6.netCollectedByMethod.bkash, dec6.drawerCash], [-400, 0]);
});

test('an unpaid cancel gives a credit note and a net-sales effect but no refund line; dues exclude it', () => {
  const inv = invoice('1001', 750, DEC5_10AM, 0, cancelled);
  const r = buildDayEndReport('2026-12-05', [inv], [], [note(1001, '1001', 750, 0, '', DEC5_4PM)]);
  assert.deepEqual([r.netSalesTotal, r.refundedTotal, r.remainingOnDayInvoices], [0, 0, 0]);
  assert.equal(due(inv), 0);
  const csv = dayEndCsv(r, true);
  assert.match(csv, /Credit notes \(BDT\),-750/);
  assert.match(csv, /Net sales \(BDT\),0/);
  assert.match(csv, /CN-1001,INV-2026-1001,16:00,-750,0,/, 'each credit note lists its CN number and invoice number');
});

test('drawer cash is net cash: cash collected minus cash refunded', () => {
  const invoices = [invoice('1001', 500, DEC5_10AM, 500), invoice('1002', 300, DEC5_10AM, 300, cancelled)];
  const payments = [payment('p1', '1001', 500, DEC5_10AM, 'cash'), payment('p2', '1002', 300, DEC5_11AM, 'nagad')];
  const r = buildDayEndReport('2026-12-05', invoices, payments, [note(1001, '1002', 300, 300, 'cash', DEC5_4PM)]);
  assert.deepEqual(r.netCollectedByMethod, { cash: 200, bkash: 0, nagad: 300 });
  assert.equal(r.drawerCash, 200);
  assert.equal(r.netCollectedTotal, 500);
});

test('a day without credit notes exports exactly as before', () => {
  const r = buildDayEndReport('2026-12-05', [invoice('1001', 1000, DEC5_10AM, 400)], [payment('p1', '1001', 400, DEC5_11AM)]);
  assert.equal(r.creditNoteCount, 0);
  assert.doesNotMatch(dayEndCsv(r, true), /Credit note|Net sales|Drawer cash/);
});
