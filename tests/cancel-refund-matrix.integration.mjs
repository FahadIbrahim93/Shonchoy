// B7: cancel / refund matrix on the server ledger, against the loopback
// Firestore emulator. Synthetic owners only.
//
// Restores the cancel coverage of the unmerged feat/ledger-b2-followups branch
// (a6feabc, tests/server-ledger.integration.mjs "cancel unpaid and cancel paid"
// and the cancel key checks) and extends it to partial payments, every refund
// method, retries, key conflicts, and the stored line snapshot.
//
// Current main (82c0ac3) refuses to cancel an invoice whose item was deleted
// ("An inventory item from this invoice is missing"). The old branch skipped
// that restock instead, so that old case is not restored here.
process.env.TZ = 'Asia/Dhaka';
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createAdminLedger, seedItem } from './admin-ledger-harness.mjs';
import { isLedgerError } from '../server/ledger/errors.ts';
import { checkShopInvariants } from '../domain/invariants.ts';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');

const admin = createAdminLedger('cancel-matrix');
after(() => admin.dispose());
const { db, store } = admin;

const ledgerError = (code, status) => (err) =>
  isLedgerError(err) && err.code === code && (status === undefined || err.status === status);

async function shop(label) {
  const uid = `cm${label}` + crypto.randomUUID().replaceAll('-', '').slice(0, 16);
  await db.doc(`users/${uid}`).set({ uid, invoicePrefix: 'INV-2026', defaultVatRate: 0 });
  const item = await seedItem(db, uid, { name: 'Rice', sku: `RICE-${label}`.toUpperCase(), quantity: 10, price: 100 });
  const rows = async (name) => (await db.collection(name).where('ownerId', '==', uid).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  return {
    uid,
    itemId: item.id,
    qty: async () => (await db.doc(`items/${item.id}`).get()).get('quantity'),
    invoice: async (id) => (await db.doc(`invoices/${id}`).get()).data(),
    rows,
    sell: (quantity, extra = {}) => store.createSale(uid, {
      requestId: crypto.randomUUID(), customerName: `Buyer ${label}`, customerPhone: '01700000041',
      items: [{ itemId: item.id, quantity }], paid: false, ...extra,
    }),
    cancel: (invoiceId, extra = {}) => store.cancelInvoice(uid, { invoiceId, requestId: crypto.randomUUID(), ...extra }),
    clean: async () => {
      const [invoices, payments, items, movements, creditNotes, counter] = await Promise.all([
        rows('invoices'), rows('payments'), rows('items'), rows('stockMovements'), rows('creditNotes'),
        db.doc(`users/${uid}/counters/invoice`).get(),
      ]);
      assert.deepEqual(checkShopInvariants({
        ownerId: uid, invoices, payments, items, movements, creditNotes,
        invoiceCounter: counter.exists ? Number(counter.data()?.value) : null,
      }), []);
    },
  };
}

test('unpaid cancel: CN issued with nothing collected and no refund method, stock back, invoice kept', async () => {
  const s = await shop('unpaid');
  const sale = await s.sell(2);
  assert.equal(await s.qty(), 8);
  const cn = await s.cancel(sale.invoiceId, { reason: 'Returned unopened', refundMethod: 'cash' });
  assert.deepEqual([cn.creditNoteNumber, cn.replayed], ['CN-1001', false]);
  assert.equal(await s.qty(), 10);
  const inv = await s.invoice(sale.invoiceId);
  assert.equal(inv.cancelled, true, 'invoices are cancelled, never deleted');
  assert.equal(inv.creditNoteNumber, 'CN-1001');
  const [note] = await s.rows('creditNotes');
  assert.deepEqual([note.number, note.invoiceId, note.total, note.collected, note.refundMethod, note.reason],
    ['CN-1001', sale.invoiceId, 200, 0, null, 'Returned unopened']);
  assert.deepEqual(note.lines.map((l) => [l.itemId, l.quantity, l.price]), [[s.itemId, 2, 100]]);
  const moves = (await s.rows('stockMovements')).filter((m) => m.kind === 'cancel');
  assert.deepEqual(moves.map((m) => [m.from, m.to, m.ref]), [[8, 10, note.id]]);
  await s.clean();
});

for (const method of ['cash', 'bkash', 'nagad']) {
  test(`paid cancel refunded by ${method}: collected amount and refund method recorded, receipt kept`, async () => {
    const s = await shop('paid' + method);
    const sale = await s.sell(3, { paid: true, paymentMethod: method, transactionId: `PAID-${method}` });
    const cn = await s.cancel(sale.invoiceId, { reason: 'Wrong size', refundMethod: method });
    assert.equal(cn.creditNoteNumber, 'CN-1001');
    assert.equal(await s.qty(), 10);
    const [note] = await s.rows('creditNotes');
    assert.deepEqual([note.total, note.collected, note.refundMethod], [300, 300, method]);
    assert.equal((await s.rows('payments')).length, 1, 'the receipt is kept');
    assert.equal((await s.invoice(sale.invoiceId)).cancelled, true);
    await s.clean();
  });
}

test('partly paid cancel: collected is the receipt sum; refund by a different method is allowed and recorded', async () => {
  const s = await shop('partial');
  const sale = await s.sell(4);
  await store.recordPayment(s.uid, { invoiceId: sale.invoiceId, method: 'cash', transactionId: 'PART-1', amount: 150 });
  await store.recordPayment(s.uid, { invoiceId: sale.invoiceId, method: 'bkash', transactionId: 'PART-2', amount: 50 });
  assert.equal(await s.qty(), 6);
  await s.cancel(sale.invoiceId, { reason: 'Customer changed mind', refundMethod: 'nagad' });
  const [note] = await s.rows('creditNotes');
  assert.deepEqual([note.total, note.collected, note.refundMethod], [400, 200, 'nagad']);
  assert.equal(await s.qty(), 10);
  assert.equal((await s.rows('payments')).length, 2, 'receipts are permanent');
  await s.clean();
});

test('cancel with money collected and no refund method is refused with 400 and writes nothing', async () => {
  for (const [label, setup] of [
    ['paid', async (s) => (await s.sell(2, { paid: true, paymentMethod: 'cash', transactionId: 'NR-PAID' })).invoiceId],
    ['partial', async (s) => {
      const sale = await s.sell(2);
      await store.recordPayment(s.uid, { invoiceId: sale.invoiceId, method: 'cash', transactionId: 'NR-PART', amount: 50 });
      return sale.invoiceId;
    }],
  ]) {
    const s = await shop('norefund' + label);
    const invoiceId = await setup(s);
    const qtyBefore = await s.qty();
    await assert.rejects(s.cancel(invoiceId, { reason: 'no method' }), ledgerError('shonchoy/refund-method-required', 400), label);
    assert.equal((await s.invoice(invoiceId)).cancelled ?? false, false);
    assert.equal(await s.qty(), qtyBefore);
    assert.equal((await s.rows('creditNotes')).length, 0);
    // The same invoice cancels once a refund method is given, and takes CN-1001.
    const cn = await s.cancel(invoiceId, { refundMethod: 'cash' });
    assert.equal(cn.creditNoteNumber, 'CN-1001', 'the refused attempt used no credit-note number');
  }
});

test('cancel retry replays the same credit note; a changed retry or a second cancel is refused', async () => {
  const s = await shop('retry');
  const sale = await s.sell(2, { paid: true, paymentMethod: 'bkash', transactionId: 'RETRY-1' });
  const first = await store.cancelInvoice(s.uid, { invoiceId: sale.invoiceId, requestId: 'cm-retry', reason: 'Damaged', refundMethod: 'bkash' });
  const again = await store.cancelInvoice(s.uid, { invoiceId: sale.invoiceId, requestId: 'cm-retry', reason: 'Damaged', refundMethod: 'bkash' });
  assert.deepEqual([again.creditNoteId, again.creditNoteNumber, again.replayed], [first.creditNoteId, first.creditNoteNumber, true]);
  await assert.rejects(
    store.cancelInvoice(s.uid, { invoiceId: sale.invoiceId, requestId: 'cm-retry', reason: 'Other reason', refundMethod: 'bkash' }),
    ledgerError('shonchoy/key-conflict'),
  );
  await assert.rejects(s.cancel(sale.invoiceId, { refundMethod: 'bkash' }), ledgerError('shonchoy/invoice-cancelled', 409));
  assert.equal((await s.rows('creditNotes')).length, 1, 'one credit note only');
  assert.equal(await s.qty(), 10, 'stock restored once');
  await s.clean();
});

test('another owner cannot cancel this shop\'s invoice', async () => {
  const s = await shop('owner');
  const other = await shop('other');
  const sale = await s.sell(1);
  await assert.rejects(other.cancel(sale.invoiceId), ledgerError('shonchoy/not-found', 404));
  assert.equal((await s.invoice(sale.invoiceId)).cancelled ?? false, false);
  assert.equal(await s.qty(), 9);
});

test('archived item still restocks on cancel; credit notes number on in cancel order', async () => {
  const s = await shop('arch');
  const a = await s.sell(2);
  const b = await s.sell(3);
  await store.archiveItem(s.uid, { requestId: 'cm-arch', id: s.itemId });
  assert.equal((await s.cancel(a.invoiceId)).creditNoteNumber, 'CN-1001');
  assert.equal(await s.qty(), 7, '5 + 2 back on the archived item');
  assert.equal((await s.cancel(b.invoiceId)).creditNoteNumber, 'CN-1002');
  assert.equal(await s.qty(), 10);
  assert.equal((await db.doc(`items/${s.itemId}`).get()).get('archived'), true);
  await s.clean();
});

test('two concurrent cancels of different invoices get distinct credit-note numbers', async () => {
  const s = await shop('race');
  const a = await s.sell(1);
  const b = await s.sell(1);
  const results = await Promise.all([s.cancel(a.invoiceId), s.cancel(b.invoiceId)]);
  assert.deepEqual(results.map((r) => r.creditNoteNumber).sort(), ['CN-1001', 'CN-1002']);
  assert.equal(await s.qty(), 10);
  await s.clean();
});

test('two concurrent cancels of the same invoice: exactly one credit note', async () => {
  const s = await shop('same');
  const sale = await s.sell(2, { paid: true, paymentMethod: 'cash', transactionId: 'SAME-1' });
  const results = await Promise.allSettled([
    s.cancel(sale.invoiceId, { refundMethod: 'cash' }),
    s.cancel(sale.invoiceId, { refundMethod: 'cash' }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const [loser] = results.filter((r) => r.status === 'rejected');
  assert.ok(ledgerError('shonchoy/invoice-cancelled', 409)(loser.reason), String(loser.reason?.code));
  assert.equal((await s.rows('creditNotes')).length, 1);
  assert.equal(await s.qty(), 10);
  await s.clean();
});

test('a cancelled invoice refuses further payments', async () => {
  const s = await shop('payafter');
  const sale = await s.sell(1);
  await s.cancel(sale.invoiceId);
  await assert.rejects(
    store.recordPayment(s.uid, { invoiceId: sale.invoiceId, method: 'cash', transactionId: 'AFTER-1', amount: 100 }),
    (err) => isLedgerError(err),
  );
  assert.equal((await s.rows('payments')).length, 0);
});
