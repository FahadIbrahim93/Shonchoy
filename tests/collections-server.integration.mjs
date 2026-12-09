// Server-side all-time collections: totals must cover the whole history even
// though the client listener keeps only the newest 400 rows.
process.env.TZ = 'Asia/Dhaka';
import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { createAdminLedgerStore } from '../server/ledger/adminStore.ts';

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

test('server collections sum the full history across days and pages', async (t) => {
  const app = initializeApp({ projectId }, `collections-${crypto.randomUUID()}`);
  t.after(() => deleteApp(app).catch(() => undefined));
  const db = getFirestore(app);
  const store = createAdminLedgerStore(db);

  const owner = `owner-${crypto.randomUUID()}`;
  const other = `other-${crypto.randomUUID()}`;
  const dayOne = new Date('2026-11-10T09:00:00+06:00');
  const dayTwo = new Date('2026-11-15T09:00:00+06:00');
  const at = (day, minutes) => Timestamp.fromDate(new Date(day.getTime() + minutes * 60_000));

  const payment = (ownerId, n, createdAt, extra = {}) => ({
    ownerId,
    invoiceId: `inv-${n}`,
    invoiceNumber: `INV-2026-${n}`,
    customerName: `Buyer ${n}`,
    method: 'cash',
    transactionId: `CASH-${n}`,
    amount: 10,
    status: 'completed',
    createdAt,
    ...extra,
  });
  const creditNote = (ownerId, n, createdAt, extra = {}) => ({
    ownerId,
    number: `CN-${n}`,
    invoiceId: `inv-${n}`,
    invoiceNumber: `INV-2026-${n}`,
    customerName: `Buyer ${n}`,
    total: 50,
    collected: 25,
    refundMethod: 'cash',
    createdAt,
    ...extra,
  });

  const payments = [];
  // 1,205 cash receipts: more than the 400-row client window and one server page.
  for (let i = 1; i <= 1205; i += 1) {
    payments.push({
      id: `pay-${i}`,
      data: payment(owner, i, at(i <= 1000 ? dayOne : dayTwo, i)),
    });
  }
  payments.push({
    id: 'pay-bkash',
    data: payment(owner, 9001, at(dayOne, 5), { method: 'bkash', amount: 7.5 }),
  });
  payments.push({
    id: 'pay-nagad',
    data: payment(owner, 9002, at(dayTwo, 5), { method: 'nagad', amount: 3.25 }),
  });
  // Noise that must not count: pending, failed, unrecognized method (needsReview).
  payments.push({
    id: 'pay-pending',
    data: payment(owner, 9003, at(dayOne, 6), { status: 'pending', amount: 999 }),
  });
  payments.push({
    id: 'pay-failed',
    data: payment(owner, 9004, at(dayOne, 7), { status: 'failed', amount: 999 }),
  });
  payments.push({
    id: 'pay-needs-review',
    data: payment(owner, 9005, at(dayTwo, 6), { method: 'rocket', amount: 500 }),
  });
  payments.push({
    id: 'pay-other',
    data: payment(other, 9500, at(dayOne, 8), { amount: 1000 }),
  });

  const creditNotes = [
    { id: 'cn-cash', data: creditNote(owner, 1, at(dayOne, 10)) },
    {
      id: 'cn-bkash',
      data: creditNote(owner, 2, at(dayTwo, 10), {
        collected: 10,
        refundMethod: 'bkash',
      }),
    },
    {
      id: 'cn-nagad',
      data: creditNote(owner, 3, at(dayTwo, 11), {
        collected: 5,
        refundMethod: null,
      }),
    },
    { id: 'cn-other', data: creditNote(other, 9500, at(dayOne, 12)) },
  ];

  await Promise.all([
    seedInChunks(db, 'payments', payments),
    seedInChunks(db, 'creditNotes', creditNotes),
  ]);

  const summary = await store.collections(owner);
  assert.deepEqual(summary.collectedByMethod, { cash: 12_050, bkash: 7.5, nagad: 3.25 });
  assert.deepEqual(summary.refundedByMethod, { cash: 25, bkash: 10, nagad: 0 });
  assert.deepEqual(summary.netByMethod, { cash: 12_025, bkash: -2.5, nagad: 3.25 });
  assert.equal(summary.collectedTotal, 12_060.75);
  assert.equal(summary.refundedTotal, 35);
  assert.equal(summary.netTotal, 12_025.75);

  const empty = await store.collections(`empty-${crypto.randomUUID()}`);
  assert.deepEqual(empty.collectedByMethod, { cash: 0, bkash: 0, nagad: 0 });
  assert.deepEqual(empty.refundedByMethod, { cash: 0, bkash: 0, nagad: 0 });
  assert.deepEqual([empty.collectedTotal, empty.refundedTotal, empty.netTotal], [0, 0, 0]);
});
