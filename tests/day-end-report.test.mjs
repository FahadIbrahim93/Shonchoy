// Day-end report totals for one shop, on Asia/Dhaka days. The process runs in
// another zone on purpose: the report must not follow the device's zone.
process.env.TZ = 'America/Los_Angeles';
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { rows } from './store-fixture.mjs';
registerHooks({ resolve(spec, ctx, next) {
  if (['firebase/firestore', 'firebase/auth', './firebase'].includes(spec))
    return { url: new URL('./store-fixture.mjs', import.meta.url).href, shortCircuit: true };
  return next(spec, ctx);
} });
const { buildDayEndReport, dayEndCsv, dayEndCsvFileName, dhakaDay } = await import('../services/dayEndReport.ts');
const { recordPaymentAtomic } = await import('../services/firestoreStore.ts');

const invoice = (id, total, createdAt, amountPaid = 0) => ({
  id, invoiceNumber: `INV-2026-${id}`, customerName: 'Synthetic Buyer', items: [],
  subtotal: total, vatRate: 0, vat: 0, total, amountPaid, paid: amountPaid >= total, createdAt,
});
const payment = (id, invoiceId, amount, createdAt, method = 'cash', status = 'completed') => ({
  id, invoiceId, invoiceNumber: `INV-2026-${invoiceId}`, customerName: 'Synthetic Buyer',
  method, transactionId: `TXN-${id}`, amount, status, createdAt,
});

// Times are UTC instants; comments give Asia/Dhaka (UTC+6) wall time.
const DEC4_3PM = '2026-12-04T09:00:00.000Z';
const DEC5_10AM = '2026-12-05T04:00:00.000Z';
const DEC5_11AM = '2026-12-05T05:00:00.000Z';
const DEC5_12PM = '2026-12-05T06:00:00.000Z';
const DEC5_3PM = '2026-12-05T09:00:00.000Z';
const DEC6_10AM = '2026-12-06T04:00:00.000Z';
const zero = { cash: 0, bkash: 0, nagad: 0 };

test('required example: ৳400 cash on today\'s ৳1,000 invoice and ৳300 bKash on yesterday\'s', () => {
  const invoices = [invoice('1001', 500, DEC4_3PM, 300), invoice('1002', 1000, DEC5_10AM, 400)];
  const payments = [payment('p2', '1001', 300, DEC5_12PM, 'bkash'), payment('p1', '1002', 400, DEC5_11AM, 'cash')];
  const today = buildDayEndReport('2026-12-05', invoices, payments);
  assert.equal(today.salesTotal, 1000);
  assert.equal(today.collectedTotal, 700);
  assert.deepEqual(today.collectedByMethod, { cash: 400, bkash: 300, nagad: 0 });
  assert.equal(today.remainingOnDayInvoices, 600);
  assert.equal(today.invoiceCount, 1);
  assert.equal(today.paymentCount, 2);
  const yesterday = buildDayEndReport('2026-12-04', invoices, payments);
  assert.equal(yesterday.salesTotal, 500);
  assert.equal(yesterday.collectedTotal, 0, 'the bKash ৳300 is today\'s collection, not yesterday\'s');
  assert.equal(yesterday.remainingOnDayInvoices, 200);
});

test('partial payment: ৳1,000 invoice, ৳400 then ৳600 the same day', () => {
  const partial = buildDayEndReport('2026-12-05', [invoice('1001', 1000, DEC5_10AM, 400)],
    [payment('p1', '1001', 400, DEC5_11AM)]);
  assert.deepEqual([partial.salesTotal, partial.collectedTotal, partial.remainingOnDayInvoices], [1000, 400, 600]);
  const settled = buildDayEndReport('2026-12-05', [invoice('1001', 1000, DEC5_10AM, 1000)],
    [payment('p2', '1001', 600, DEC5_3PM, 'nagad'), payment('p1', '1001', 400, DEC5_11AM)]);
  assert.deepEqual([settled.salesTotal, settled.collectedTotal, settled.remainingOnDayInvoices], [1000, 1000, 0]);
  assert.deepEqual(settled.collectedByMethod, { cash: 400, bkash: 0, nagad: 600 });
  assert.deepEqual(settled.payments.map((p) => p.id), ['p1', 'p2'], 'payment lines run oldest first');
});

test('an old invoice paid today counts in today\'s collections, not today\'s sales', () => {
  const invoices = [invoice('1001', 1000, DEC5_10AM, 1000)];
  const payments = [payment('p1', '1001', 400, DEC5_11AM), payment('p2', '1001', 600, DEC6_10AM, 'nagad')];
  const dec6 = buildDayEndReport('2026-12-06', invoices, payments);
  assert.equal(dec6.salesTotal, 0);
  assert.equal(dec6.invoiceCount, 0);
  assert.equal(dec6.collectedTotal, 600);
  assert.deepEqual(dec6.collectedByMethod, { cash: 0, bkash: 0, nagad: 600 });
  assert.equal(dec6.remainingOnDayInvoices, 0);
});

test('a credit sale adds to sales and remaining balance, not collections', () => {
  const report = buildDayEndReport('2026-12-05', [invoice('1001', 750, DEC5_10AM, 0)], []);
  assert.deepEqual([report.salesTotal, report.collectedTotal, report.remainingOnDayInvoices], [750, 0, 750]);
  assert.deepEqual(report.collectedByMethod, zero);
});

test('Dhaka midnight: 00:00-05:59 Dhaka is the Dhaka day, not the UTC or device day', () => {
  assert.equal(dhakaDay('2026-12-04T17:59:59.999Z'), '2026-12-04'); // 23:59:59 on 4 Dec
  assert.equal(dhakaDay('2026-12-04T18:00:00.000Z'), '2026-12-05'); // 00:00 on 5 Dec
  assert.equal(dhakaDay('2026-12-04T23:59:59.999Z'), '2026-12-05'); // 05:59 on 5 Dec
  const invoices = [
    invoice('1001', 500, '2026-12-04T17:59:59.999Z'),
    invoice('1002', 1000, '2026-12-04T20:20:00.000Z'), // 02:20 on 5 Dec
  ];
  const payments = [
    payment('p1', '1002', 400, '2026-12-04T23:59:00.000Z'), // 05:59 on 5 Dec
    payment('p2', '1001', 100, '2026-12-04T18:00:00.000Z'), // 00:00 on 5 Dec
    payment('p3', '1001', 50, '2026-12-05T17:59:59.000Z'), // 23:59 on 5 Dec
    payment('p4', '1001', 25, '2026-12-05T18:00:00.000Z'), // 00:00 on 6 Dec
  ];
  const dec5 = buildDayEndReport('2026-12-05', invoices, payments);
  assert.deepEqual(dec5.invoices.map((i) => i.id), ['1002']);
  assert.equal(dec5.salesTotal, 1000);
  assert.equal(dec5.collectedTotal, 550);
  const dec4 = buildDayEndReport('2026-12-04', invoices, payments);
  assert.equal(dec4.salesTotal, 500);
  assert.equal(dec4.collectedTotal, 0);
  const csv = dayEndCsv(dec5, false);
  assert.match(csv, /\r\n2026-12-05,00:00,TXN-p2,INV-2026-1001,/);
  assert.match(csv, /\r\n2026-12-05,05:59,TXN-p1,INV-2026-1002,/);
  assert.match(csv, /\r\n2026-12-05,23:59,TXN-p3,INV-2026-1001,/);
});

test('an empty day reports zeros for every method', () => {
  const report = buildDayEndReport('2026-12-07', [invoice('1001', 1000, DEC5_10AM, 400)],
    [payment('p1', '1001', 400, DEC5_11AM)]);
  assert.deepEqual([report.salesTotal, report.invoiceCount, report.collectedTotal, report.paymentCount,
    report.remainingOnDayInvoices], [0, 0, 0, 0, 0]);
  assert.deepEqual(report.collectedByMethod, zero);
  const csv = dayEndCsv(report, true);
  assert.match(csv, /Date,Time,Transaction ID,Invoice Number,Customer Name,Method,Amount \(BDT\)/);
  assert.match(csv, /Date,Time,Credit Note,Invoice Number,Customer Name,Refund Method,Total \(BDT\),Refunded \(BDT\)/);
});

test('pending, failed and repeated receipt rows are not collected', () => {
  const report = buildDayEndReport('2026-12-05', [invoice('1001', 1000, DEC5_10AM, 400)], [
    payment('p1', '1001', 400, DEC5_11AM),
    payment('p1', '1001', 400, DEC5_11AM),
    payment('p2', '1001', 600, DEC5_3PM, 'bkash', 'pending'),
    payment('p3', '1001', 600, DEC5_3PM, 'nagad', 'failed'),
  ]);
  assert.equal(report.collectedTotal, 400);
  assert.equal(report.paymentCount, 1);
  assert.deepEqual(report.collectedByMethod, { cash: 400, bkash: 0, nagad: 0 });
});

test('a retried payment, as stored by recordPaymentAtomic, is counted once', async () => {
  rows.clear();
  const createdAt = new Date().toISOString();
  rows.set('invoices/inv', { id: 'inv', ownerId: 'merchant', invoiceNumber: 'INV-2026-1001',
    customerName: 'Synthetic Buyer', total: 1000, paid: false, createdAt });
  const pay = (transactionId, amount) => recordPaymentAtomic('merchant', { invoices: [], payments: [] },
    { invoiceId: 'inv', method: 'cash', transactionId, amount });
  // Read the stored rows the way the app's listeners would see them.
  const stored = () => {
    const inv = rows.get('invoices/inv');
    const invoices = [{ ...inv, items: [], subtotal: inv.total, vatRate: 0, vat: 0 }];
    const payments = [...rows].filter(([key]) => key.startsWith('payments/')).map(([key, p]) => ({
      id: key.split('/')[1], invoiceId: p.invoiceId, invoiceNumber: p.invoiceNumber,
      customerName: p.customerName, method: p.method, transactionId: p.transactionId,
      amount: p.amount, status: p.status, createdAt: p.createdAt.toISOString(),
    }));
    return [invoices, payments];
  };
  const today = dhakaDay(createdAt);

  await Promise.all([pay('first', 400), pay('first', 400)]);
  await pay('first', 400);
  let report = buildDayEndReport(today, ...stored());
  assert.deepEqual([report.salesTotal, report.collectedTotal, report.paymentCount, report.remainingOnDayInvoices],
    [1000, 400, 1, 600]);

  await pay('second', 600);
  await pay('first', 400);
  report = buildDayEndReport(today, ...stored());
  assert.deepEqual([report.salesTotal, report.collectedTotal, report.paymentCount, report.remainingOnDayInvoices],
    [1000, 1000, 2, 0]);
});

test('CSV file name carries the day, labels past balances as current, and escapes cells', () => {
  assert.equal(dayEndCsvFileName('2026-12-05'), 'shonchoy-day-end-2026-12-05.csv');
  const report = buildDayEndReport('2026-12-05', [invoice('1001', 1000, DEC5_10AM, 400)],
    [{ ...payment('p1', '1001', 400, DEC5_11AM), customerName: '=Rahim, "Store"' }]);
  const past = dayEndCsv(report, false);
  assert.ok(past.startsWith('\uFEFFDay-end report,2026-12-05\r\nTime zone,Asia/Dhaka\r\nGross sales invoiced (BDT),1000'));
  assert.match(past, /Credit notes issued \(BDT\),0/);
  assert.match(past, /Net sales \(BDT\),1000/);
  assert.match(past, /Current remaining balance on this day's invoices as of export \(BDT\),600/);
  assert.match(dayEndCsv(report, true), /Remaining balance on today's invoices \(BDT\),600/);
  assert.match(past, /2026-12-05,11:00,TXN-p1,INV-2026-1001,"'=Rahim, ""Store""",Cash,400/);
});

test('A9: credit note is a minus line on issue day; prior day sales stay; refunds cut collections by method', () => {
  const invoices = [
    { ...invoice('1001', 1000, DEC5_10AM, 1000), paid: true },
    { ...invoice('1002', 500, DEC5_11AM, 0), cancelled: true },
  ];
  const payments = [payment('p1', '1001', 1000, DEC5_11AM, 'cash')];
  const sameDayNote = {
    id: 'cn1',
    number: 'CN-2026-100001',
    invoiceId: '1002',
    invoiceNumber: 'INV-2026-1002',
    customerName: 'Synthetic Buyer',
    total: 500,
    collected: 0,
    refundMethod: null,
    createdAt: DEC5_3PM,
  };
  const sameDay = buildDayEndReport('2026-12-05', invoices, payments, [sameDayNote]);
  assert.equal(sameDay.salesTotal, 1500);
  assert.equal(sameDay.creditNotesTotal, 500);
  assert.equal(sameDay.netSalesTotal, 1000);
  assert.equal(sameDay.remainingOnDayInvoices, 0, 'cancelled invoice is out of dues');
  assert.equal(sameDay.collectedTotal, 1000);

  const laterRefund = {
    id: 'cn2',
    number: 'CN-2026-100002',
    invoiceId: '1001',
    invoiceNumber: 'INV-2026-1001',
    customerName: 'Synthetic Buyer',
    total: 1000,
    collected: 1000,
    refundMethod: 'cash',
    createdAt: DEC6_10AM,
  };
  const cancelledPaid = {
    ...invoice('1001', 1000, DEC5_10AM, 1000),
    paid: true,
    cancelled: true,
  };
  const dec5AfterLaterCancel = buildDayEndReport(
    '2026-12-05',
    [cancelledPaid, invoices[1]],
    payments,
    [sameDayNote, laterRefund]
  );
  assert.equal(dec5AfterLaterCancel.salesTotal, 1500, 'prior day gross sales never change');
  assert.equal(dec5AfterLaterCancel.creditNotesTotal, 500);
  assert.equal(dec5AfterLaterCancel.netSalesTotal, 1000);
  assert.equal(dec5AfterLaterCancel.collectedTotal, 1000, 'refund counted on issue day only');

  const dec6 = buildDayEndReport(
    '2026-12-06',
    [cancelledPaid, invoices[1]],
    payments,
    [sameDayNote, laterRefund]
  );
  assert.equal(dec6.salesTotal, 0);
  assert.equal(dec6.creditNotesTotal, 1000);
  assert.equal(dec6.netSalesTotal, -1000);
  assert.equal(dec6.collectedTotal, -1000);
  assert.deepEqual(dec6.collectedByMethod, { cash: -1000, bkash: 0, nagad: 0 });
  assert.deepEqual(dec6.refundedByMethod, { cash: 1000, bkash: 0, nagad: 0 });
});

test('collection cards and day-end report exclude unclassified and unfinished receipts', async () => {
  const { hasRecognizedPaymentFields, sumCollectedByMethod } = await import('../services/paymentCollections.ts');
  assert.equal(hasRecognizedPaymentFields('completed', 'cash'), true);
  assert.equal(hasRecognizedPaymentFields('unknown', 'cash'), false);
  assert.equal(hasRecognizedPaymentFields('completed', 'unknown'), false);
  assert.equal(hasRecognizedPaymentFields(undefined, 'cash'), false);
  assert.equal(hasRecognizedPaymentFields('completed', undefined), false);
  const receipt = { id: 'ok', status: 'completed', method: 'cash', amount: 20, createdAt: '2026-12-05T08:00:00+06:00' };
  const rows = [
    receipt,
    receipt,
    { ...receipt, id: 'pending', status: 'pending', method: 'bkash' },
    { ...receipt, id: 'failed', status: 'failed', method: 'nagad' },
    { ...receipt, id: 'unknown-status', status: 'unknown' },
    { ...receipt, id: 'unknown-method', method: 'unknown' },
    { ...receipt, id: 'invalid-doc-mapped', needsReview: true },
  ];
  assert.deepEqual(sumCollectedByMethod(rows), { cash: 20, bkash: 0, nagad: 0 });
  const report = buildDayEndReport('2026-12-05', [], rows);
  assert.equal(report.collectedTotal, 20);
  assert.equal(report.paymentCount, 1);
  assert.deepEqual(report.collectedByMethod, { cash: 20, bkash: 0, nagad: 0 });
});
