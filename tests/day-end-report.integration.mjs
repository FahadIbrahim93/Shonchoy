// The day-end report built from each shop's own listener data (the app's real
// subscribeOwnerStore) under the production rules: shop B never appears in A's.
// B-2: extended with a cancelled invoice and its credit-note refund (§4.3),
// read through the owner's creditNotes listener.
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { initializeApp, deleteApp } from 'firebase/app';
import { initializeApp as adminApp, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getFirestore as adminStore, Timestamp } from 'firebase-admin/firestore';
import { getFirestore, connectFirestoreEmulator, collection, getDocs, query, where, terminate } from 'firebase/firestore';
import { sumCollectedByMethod } from '../services/paymentCollections.ts';
import { buildDayEndReport } from '../services/dayEndReport.ts';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';
const at = (iso) => Timestamp.fromDate(new Date(iso));

test('two shops: each day-end report shows only its own shop', async () => {
  const suffix = crypto.randomUUID();
  const clients = Object.fromEntries(['a', 'b'].map((shop) => {
    const uid = shop + suffix;
    const app = initializeApp({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
    const db = getFirestore(app);
    connectFirestoreEmulator(db, '127.0.0.1', Number(host.split(':')[1]), { mockUserToken: { sub: uid, email_verified: true } });
    return [shop, { uid, app, db }];
  }));
  const admin = adminApp({ projectId }, 'day-end-' + suffix);
  globalThis.dayEndShops = Object.fromEntries(Object.entries(clients).map(([shop, c]) => [shop,
    { db: c.db, auth: {}, OperationType: {}, handleFirestoreError(e) { throw e; } }]));
  registerHooks({ resolve(spec, ctx, next) {
    const shop = ctx.parentURL?.match(/firestoreStore\.ts\?shop=(\w)/)?.[1];
    if (spec === './firebase' && shop) return { shortCircuit: true, url:
      `data:text/javascript,export const {db,auth,OperationType,handleFirestoreError}=globalThis.dayEndShops.${shop}` };
    return next(spec, ctx);
  } });
  try {
    const db = adminStore(admin);
    const seed = (path, data) => db.doc(path).set(data);
    // Document IDs are collection-wide; invoice numbers may repeat across shops.
    const invoiceDocId = (shop, number) => `${shop}-${number}-${suffix}`;
    const inv = (shop, id, total, amountPaid, iso) => seed(`invoices/${invoiceDocId(shop, id)}`, {
      ownerId: clients[shop].uid, invoiceNumber: `INV-2026-${id}`, customerName: 'Synthetic Buyer',
      items: [], subtotal: total, vatRate: 0, vat: 0, total, amountPaid, paid: amountPaid >= total,
      paymentMethod: '', createdAt: at(iso), updatedAt: at(iso) });
    const pay = (shop, id, invoiceId, amount, method, iso, status = 'completed') => seed(`payments/${id}${suffix}`, {
      ownerId: clients[shop].uid, invoiceId: invoiceDocId(shop, invoiceId), invoiceNumber: `INV-2026-${invoiceId}`,
      customerName: 'Synthetic Buyer', method, transactionId: `TXN-${id}`, amount, status, createdAt: at(iso) });
    // Shop A: yesterday's ৳500 invoice (4 Dec 15:00 Dhaka) and today's ৳1,000 (5 Dec 10:00).
    await inv('a', '1001', 500, 300, '2026-12-04T09:00:00.000Z');
    await inv('a', '1002', 1000, 400, '2026-12-05T04:00:00.000Z');
    await pay('a', 'pa1', '1002', 400, 'cash', '2026-12-05T05:00:00.000Z');
    await pay('a', 'pa2', '1001', 300, 'bkash', '2026-12-05T06:00:00.000Z');
    await pay('a', 'pa3', '1002', 200, 'nagad', '2026-12-05T07:00:00.000Z', 'pending');
    await pay('a', 'pa4', '1002', 225, 'bkash', '2026-12-05T07:30:00.000Z', 'failed');
    // Admin seeding simulates malformed historical data which current client rules reject.
    await pay('a', 'pa5', '1002', 330, 'other', '2026-12-05T08:00:00.000Z');
    await pay('a', 'pa6', '1002', 440, 'cash', '2026-12-05T09:00:00.000Z', 'unknown');
    // Shop B, same day, including the 02:00 Dhaka edge.
    await inv('b', '1001', 9000, 9000, '2026-12-04T20:00:00.000Z');
    await pay('b', 'pb1', '1001', 9000, 'nagad', '2026-12-04T20:00:00.000Z');

    const expectedIds = {
      a: { invoices: ['1001', '1002'], payments: ['pa1', 'pa2', 'pa3', 'pa4', 'pa5', 'pa6'], creditNotes: [] },
      b: { invoices: ['1001'], payments: ['pb1'], creditNotes: [] },
    };
    const reportFor = async (shop, expectedByMethodA = { cash: 400, bkash: 300, nagad: 0 }) => {
      const store = await import(`../services/firestoreStore.ts?shop=${shop}`);
      const seen = {};
      const expected = {
        invoices: new Set(expectedIds[shop].invoices.map((id) => invoiceDocId(shop, id))),
        payments: new Set(expectedIds[shop].payments.map((id) => id + suffix)),
        creditNotes: new Set(expectedIds[shop].creditNotes.map((id) => id + suffix)),
      };
      let unsub;
      let timer;
      try {
        await new Promise((resolve, reject) => {
          // Firestore listeners may emit an empty cached snapshot before the
          // seeded documents arrive. Require the actual owner-specific fixture,
          // not merely a first callback, and never ignore listener errors.
          timer = setTimeout(() => reject(new Error(
            `Timed out waiting for shop ${shop} ledger: wanted ${expected.invoices.size} invoices and ${expected.payments.size} payments; saw ${seen.invoices?.length ?? 'no snapshot'} and ${seen.payments?.length ?? 'no snapshot'}.`,
          )), 20000);
          const accept = (kind) => (list) => {
            const ids = new Set(list.map(({ id }) => id));
            if (ids.size !== list.length || [...ids].some((id) => !expected[kind].has(id))) {
              reject(new Error(`Unexpected ${kind} in shop ${shop} listener snapshot: ${[...ids].join(', ')}`));
              return;
            }
            seen[kind] = list;
            if (seen.invoices?.length === expected.invoices.size &&
                seen.payments?.length === expected.payments.size &&
                seen.creditNotes?.length === expected.creditNotes.size) resolve();
          };
          unsub = store.subscribeOwnerStore(clients[shop].uid, {
            onProfile() {}, onItems() {}, onCustomers() {},
            onInvoices: accept('invoices'), onPayments: accept('payments'), onCreditNotes: accept('creditNotes'),
            onError: reject,
          });
        });
      } finally {
        clearTimeout(timer);
        unsub?.();
      }
      if (shop === 'a') {
        assert.ok(seen.invoices.some((invoice) => invoice.id === invoiceDocId('a', '1001')));
        assert.deepEqual(seen.payments.filter((p) => p.needsReview).map((p) => p.transactionId).sort(),
          ['TXN-pa5', 'TXN-pa6']);
        assert.deepEqual(sumCollectedByMethod(seen.payments), expectedByMethodA);
      }
      return buildDayEndReport('2026-12-05', seen.invoices, seen.payments, seen.creditNotes);
    };
    const a = await reportFor('a');
    assert.equal(a.salesTotal, 1000);
    assert.equal(a.collectedTotal, 700);
    assert.deepEqual(a.collectedByMethod, { cash: 400, bkash: 300, nagad: 0 });
    assert.equal(a.remainingOnDayInvoices, 600);
    assert.ok(a.payments.every((p) => p.transactionId !== 'TXN-pb1'));
    const b = await reportFor('b');
    assert.equal(b.salesTotal, 9000);
    assert.equal(b.collectedTotal, 9000);
    assert.deepEqual(b.collectedByMethod, { cash: 0, bkash: 0, nagad: 9000 });
    assert.equal(b.remainingOnDayInvoices, 0);

    // B-2: shop A cancels a paid ৳300 invoice the same day with CN-1001 and
    // refunds the cash. Seeded exactly as the server's cancel route writes it.
    await seed(`invoices/${invoiceDocId('a', '1003')}`, {
      ownerId: clients.a.uid, invoiceNumber: 'INV-2026-1003', customerName: 'Synthetic Buyer',
      items: [], subtotal: 300, vatRate: 0, vat: 0, total: 300, amountPaid: 300, paid: true, paymentMethod: 'cash',
      cancelled: true, cancelledAt: at('2026-12-05T10:00:00.000Z'), creditNoteId: 'cna' + suffix, creditNoteNumber: 'CN-1001',
      createdAt: at('2026-12-05T08:30:00.000Z'), updatedAt: at('2026-12-05T10:00:00.000Z') });
    await pay('a', 'pa7', '1003', 300, 'cash', '2026-12-05T08:30:00.000Z');
    await seed(`creditNotes/cna${suffix}`, {
      ownerId: clients.a.uid, number: 'CN-1001', invoiceId: invoiceDocId('a', '1003'), invoiceNumber: 'INV-2026-1003',
      customerId: 'cust', customerName: 'Synthetic Buyer', reason: 'returned', lines: [], subtotal: 300, vat: 0,
      total: 300, collected: 300, refundMethod: 'cash', skippedRestock: [], createdAt: at('2026-12-05T10:00:00.000Z') });
    expectedIds.a.invoices.push('1003');
    expectedIds.a.payments.push('pa7');
    expectedIds.a.creditNotes.push('cna');
    const cancelled = await reportFor('a', { cash: 700, bkash: 300, nagad: 0 });
    assert.equal(cancelled.salesTotal, 1300, 'gross sales still list the cancelled invoice');
    assert.equal(cancelled.creditNoteCount, 1);
    assert.equal(cancelled.creditNoteTotal, 300);
    assert.equal(cancelled.netSalesTotal, 1000);
    assert.equal(cancelled.collectedTotal, 1000, 'the receipt stays');
    assert.deepEqual(cancelled.refundedByMethod, { cash: 300, bkash: 0, nagad: 0 });
    assert.deepEqual(cancelled.netCollectedByMethod, { cash: 400, bkash: 300, nagad: 0 });
    assert.equal(cancelled.drawerCash, 400);
    assert.equal(cancelled.remainingOnDayInvoices, 600, 'a cancelled invoice owes nothing');
    const bAfter = await reportFor('b');
    assert.equal(bAfter.creditNoteCount, 0, "A's credit note never appears in B's report");

    // A cannot list B's ledger even when asking for it by owner.
    const denied = (e) => e.code === 'permission-denied';
    for (const group of ['invoices', 'payments', 'creditNotes'])
      await assert.rejects(getDocs(query(collection(clients.a.db, group), where('ownerId', '==', clients.b.uid))), denied);
  } finally {
    for (const c of Object.values(clients)) { await terminate(c.db); await deleteApp(c.app); }
    await deleteAdmin(admin);
  }
});
