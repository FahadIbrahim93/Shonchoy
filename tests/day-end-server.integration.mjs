// Server-side day-end reads: a Dhaka calendar day must be complete even when it
// holds more records than the client's capped live listeners (400).
process.env.TZ = 'Asia/Dhaka';
import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { createAdminLedgerStore } from '../server/ledger/adminStore.ts';
import { buildDayEndReport } from '../services/dayEndReport.ts';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';

async function seedInChunks(db, collection, docs) {
  for (let i = 0; i < docs.length; i += 40) {
    await Promise.all(
      docs.slice(i, i + 40).map(({ id, data }) =>
        db.collection(collection).doc(id).set(data)
      )
    );
  }
}

test('server day-end covers a full Dhaka day beyond the client listener window', async (t) => {
  const app = initializeApp({ projectId }, `day-end-${crypto.randomUUID()}`);
  t.after(() => deleteApp(app).catch(() => undefined));
  const db = getFirestore(app);
  const store = createAdminLedgerStore(db);

  const owner = `owner-${crypto.randomUUID()}`;
  const other = `other-${crypto.randomUUID()}`;
  const day = '2026-11-15';
  const dayStart = new Date(`${day}T00:00:00+06:00`);
  const atHour = (h) => Timestamp.fromDate(new Date(dayStart.getTime() + h * 3_600_000));
  const previousDay = Timestamp.fromDate(new Date(dayStart.getTime() - 6 * 3_600_000));
  const nextDay = Timestamp.fromDate(new Date(dayStart.getTime() + 25 * 3_600_000));

  const invoice = (ownerId, number, createdAt, extra = {}) => ({
    ownerId,
    invoiceNumber: `INV-2026-${number}`,
    customerName: `Buyer ${number}`,
    items: [],
    subtotal: 100,
    vatRate: 0,
    vat: 0,
    total: 100,
    paid: false,
    amountPaid: 0,
    cancelled: false,
    createdAt,
    ...extra,
  });
  const payment = (ownerId, number, createdAt) => ({
    ownerId,
    invoiceId: `inv-${number}`,
    invoiceNumber: `INV-2026-${number}`,
    customerName: `Buyer ${number}`,
    method: 'cash',
    transactionId: `CASH-${number}`,
    amount: 10,
    status: 'completed',
    createdAt,
  });
  const creditNote = (ownerId, number, createdAt) => ({
    ownerId,
    number: `CN-${number}`,
    invoiceId: `inv-${number}`,
    invoiceNumber: `INV-2026-${number}`,
    customerName: `Buyer ${number}`,
    total: 50,
    collected: 25,
    refundMethod: 'cash',
    createdAt,
  });

  const invoices = [];
  for (let i = 1; i <= 450; i += 1) {
    invoices.push({
      id: `inv-day-${i}`,
      data: invoice(owner, i, atHour(9), i === 450 ? { cancelled: true } : {}),
    });
  }
  for (let i = 1; i <= 5; i += 1) {
    invoices.push({
      id: `inv-prev-${i}`,
      data: invoice(owner, 9000 + i, previousDay),
    });
    invoices.push({
      id: `inv-next-${i}`,
      data: invoice(owner, 9100 + i, nextDay),
    });
  }
  invoices.push({ id: 'inv-other-1', data: invoice(other, 9500, atHour(9)) });
  invoices.push({ id: 'inv-other-2', data: invoice(other, 9501, atHour(10)) });

  const payments = [];
  for (let i = 1; i <= 405; i += 1) {
    payments.push({ id: `pay-day-${i}`, data: payment(owner, i, atHour(10)) });
  }
  for (let i = 1; i <= 5; i += 1) {
    payments.push({ id: `pay-prev-${i}`, data: payment(owner, 9000 + i, previousDay) });
  }
  payments.push({ id: 'pay-other', data: payment(other, 9500, atHour(11)) });

  const creditNotes = [];
  for (let i = 1; i <= 3; i += 1) {
    creditNotes.push({ id: `cn-day-${i}`, data: creditNote(owner, i, atHour(12)) });
  }
  creditNotes.push({ id: 'cn-prev', data: creditNote(owner, 9001, previousDay) });

  await Promise.all([
    seedInChunks(db, 'invoices', invoices),
    seedInChunks(db, 'payments', payments),
    seedInChunks(db, 'creditNotes', creditNotes),
  ]);

  const ledger = await store.dayEnd(owner, day);
  const report = buildDayEndReport(day, ledger.invoices, ledger.payments, ledger.creditNotes);

  // 450 invoices is above the 400-document client window; nothing may be lost.
  assert.equal(report.invoiceCount, 450);
  assert.equal(report.paymentCount, 405);
  assert.equal(report.creditNoteCount, 3);
  assert.equal(report.salesTotal, 45_000);
  assert.equal(report.creditNotesTotal, 150);
  assert.equal(report.netSalesTotal, 44_850);
  assert.equal(report.collectedTotal, 3_975);
  assert.equal(report.collectedByMethod.cash, 3_975);
  assert.equal(report.remainingOnDayInvoices, 44_900);
  assert.ok(report.invoices.every((inv) => inv.id.startsWith('inv-day-')));
  assert.ok(report.payments.every((p) => p.id.startsWith('pay-day-')));
  assert.ok(report.creditNotes.every((cn) => cn.id.startsWith('cn-day-')));

  const empty = await store.dayEnd(owner, '2026-11-13');
  assert.deepEqual(empty.invoices, []);
  assert.deepEqual(empty.payments, []);
  assert.deepEqual(empty.creditNotes, []);
});
