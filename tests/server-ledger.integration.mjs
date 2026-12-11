// B-1 Admin ledger path against a disposable loopback Firestore emulator.
// Synthetic owners only. Browser rules are unchanged and unused here.
process.env.TZ = 'Asia/Dhaka';
import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeApp, deleteApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { createAdminLedgerStore } from '../server/ledger/adminStore.ts';
import { isLedgerError } from '../server/ledger/errors.ts';
import { checkShopInvariants } from '../domain/invariants.ts';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';

const apps = [];
function adminDb(name = `server-ledger-${crypto.randomUUID()}`) {
  const app = initializeApp({ projectId }, name);
  apps.push(app);
  return { app, db: getFirestore(app), store: createAdminLedgerStore(getFirestore(app)) };
}

async function shopSnapshot(db, ownerId) {
  const [invoices, payments, items, movements, creditNotes, counter] = await Promise.all([
    db.collection('invoices').where('ownerId', '==', ownerId).get(),
    db.collection('payments').where('ownerId', '==', ownerId).get(),
    db.collection('items').where('ownerId', '==', ownerId).get(),
    db.collection('stockMovements').where('ownerId', '==', ownerId).get(),
    db.collection('creditNotes').where('ownerId', '==', ownerId).get(),
    db.doc(`users/${ownerId}/counters/invoice`).get(),
  ]);
  return {
    ownerId,
    invoices: invoices.docs.map((d) => ({ id: d.id, ...d.data() })),
    payments: payments.docs.map((d) => ({ id: d.id, ...d.data() })),
    items: items.docs.map((d) => ({ id: d.id, ...d.data() })),
    movements: movements.docs.map((d) => ({ id: d.id, ...d.data() })),
    creditNotes: creditNotes.docs.map((d) => ({ id: d.id, ...d.data() })),
    invoiceCounter: counter.exists ? Number(counter.data()?.value) : null,
  };
}

async function seedLegacyItem(db, ownerId, fields) {
  const ref = db.collection('items').doc();
  await ref.set({
    ownerId,
    name: fields.name,
    sku: fields.sku,
    category: 'Synthetic',
    quantity: fields.quantity,
    price: fields.price,
    lowStockThreshold: 1,
    archived: false,
  });
  return ref.id;
}

test('server ledger: concurrent stock race, payment retry, cancel, keys, and counter seeding', async (t) => {
  t.after(async () => {
    await Promise.all(apps.map((app) => deleteApp(app).catch(() => undefined)));
  });

  const { db, store } = adminDb();
  const owner = `owner-${crypto.randomUUID()}`;
  await db.doc(`users/${owner}`).set({ invoicePrefix: 'INV-2026' });
  const itemId = await seedLegacyItem(db, owner, {
    name: 'Gate widget',
    sku: 'GW-1',
    quantity: 5,
    price: 100,
  });

  const race = await Promise.allSettled([
    store.createSale(owner, {
      requestId: 'race-a',
      customerName: 'Buyer A',
      items: [{ itemId, quantity: 4 }],
      paid: false,
    }),
    store.createSale(owner, {
      requestId: 'race-b',
      customerName: 'Buyer B',
      items: [{ itemId, quantity: 4 }],
      paid: false,
    }),
  ]);
  const wins = race.filter((r) => r.status === 'fulfilled');
  const losses = race.filter((r) => r.status === 'rejected');
  assert.equal(wins.length, 1);
  assert.equal(losses.length, 1);
  assert.ok(isLedgerError(losses[0].reason));
  assert.equal(losses[0].reason.code, 'shonchoy/insufficient-stock');
  const winningRequestId = race[0].status === 'fulfilled' ? 'race-a' : 'race-b';
  let snap = await shopSnapshot(db, owner);
  assert.equal(snap.items[0].quantity, 1);
  assert.equal(snap.invoices.length, 1);
  assert.equal(snap.invoices[0].invoiceNumber, 'INV-2026-1001');
  assert.ok(snap.movements.some((m) => m.kind === 'opening'));
  assert.ok(snap.movements.some((m) => m.kind === 'sale'));
  assert.deepEqual(checkShopInvariants(snap), []);

  // Same request id with a different payload must conflict. Use the winner's
  // id — the loser never wrote invoiceKeys, so reusing it would mint a sale.
  await assert.rejects(
    () =>
      store.createSale(owner, {
        requestId: winningRequestId,
        customerName: 'Different payload',
        items: [{ itemId, quantity: 1 }],
        paid: false,
      }),
    (err) => isLedgerError(err) && err.code === 'shonchoy/key-conflict'
  );

  const unpaidId = snap.invoices[0].id;
  const pay1 = await store.recordPayment(owner, {
    invoiceId: unpaidId,
    method: 'cash',
    transactionId: 'CASH-1',
    amount: 200,
  });
  const payRetry = await store.recordPayment(owner, {
    invoiceId: unpaidId,
    method: 'cash',
    transactionId: 'CASH-1',
    amount: 200,
  });
  assert.equal(payRetry.replayed, true);
  assert.equal(payRetry.paymentId, pay1.paymentId);
  await assert.rejects(
    () =>
      store.recordPayment(owner, {
        invoiceId: unpaidId,
        method: 'cash',
        transactionId: 'CASH-OVER',
        amount: 500,
      }),
    (err) => isLedgerError(err) && err.code === 'shonchoy/payment-exceeds-due'
  );

  // Two clerks settling the same invoice at once: the transaction must let
  // exactly one full payment in and reject the other as over-due.
  const doubleShop = adminDb('double-pay');
  const ownerD = `owner-d-${crypto.randomUUID()}`;
  await doubleShop.db.doc(`users/${ownerD}`).set({ invoicePrefix: 'INV-2026' });
  const itemD = await seedLegacyItem(doubleShop.db, ownerD, {
    name: 'Double widget',
    sku: 'DW-1',
    quantity: 10,
    price: 75,
  });
  const saleD = await doubleShop.store.createSale(ownerD, {
    requestId: 'double-pay-sale',
    customerName: 'Double payer',
    items: [{ itemId: itemD, quantity: 2 }],
    paid: false,
  });
  assert.equal(saleD.total, 150);
  const doubleRace = await Promise.allSettled([
    doubleShop.store.recordPayment(ownerD, {
      invoiceId: saleD.invoiceId,
      method: 'cash',
      transactionId: 'CASH-D1',
      amount: 150,
    }),
    doubleShop.store.recordPayment(ownerD, {
      invoiceId: saleD.invoiceId,
      method: 'cash',
      transactionId: 'CASH-D2',
      amount: 150,
    }),
  ]);
  const paidWins = doubleRace.filter((r) => r.status === 'fulfilled');
  const paidLosses = doubleRace.filter((r) => r.status === 'rejected');
  assert.equal(paidWins.length, 1);
  assert.equal(paidLosses.length, 1);
  assert.ok(isLedgerError(paidLosses[0].reason));
  assert.equal(paidLosses[0].reason.code, 'shonchoy/invoice-settled');
  const dSnap = await shopSnapshot(doubleShop.db, ownerD);
  assert.equal(dSnap.invoices[0].paid, true);
  assert.equal(dSnap.invoices[0].amountPaid, 150);
  assert.equal(dSnap.payments.length, 1);
  assert.deepEqual(checkShopInvariants(dSnap), []);

  const cancelUnpaidShop = adminDb('cancel-unpaid');
  const ownerU = `owner-u-${crypto.randomUUID()}`;
  await cancelUnpaidShop.db.doc(`users/${ownerU}`).set({ invoicePrefix: 'INV-2026' });
  const itemU = await seedLegacyItem(cancelUnpaidShop.db, ownerU, {
    name: 'Cancel widget',
    sku: 'CW-U',
    quantity: 5,
    price: 50,
  });
  const saleU = await cancelUnpaidShop.store.createSale(ownerU, {
    requestId: 'cancel-unpaid',
    customerName: 'Unpaid',
    items: [{ itemId: itemU, quantity: 2 }],
    paid: false,
  });
  const cnU = await cancelUnpaidShop.store.cancelInvoice(ownerU, {
    invoiceId: saleU.invoiceId,
    requestId: 'cn-unpaid',
    reason: 'mistake',
  });
  assert.match(cnU.creditNoteNumber, /^CN-1001$/);
  let uSnap = await shopSnapshot(cancelUnpaidShop.db, ownerU);
  assert.equal(uSnap.items[0].quantity, 5);
  assert.equal(uSnap.invoices[0].cancelled, true);
  assert.equal(uSnap.creditNotes.length, 1);
  assert.deepEqual(checkShopInvariants(uSnap), []);

  const cancelPaidShop = adminDb('cancel-paid');
  const ownerP = `owner-p-${crypto.randomUUID()}`;
  await cancelPaidShop.db.doc(`users/${ownerP}`).set({ invoicePrefix: 'INV-2026' });
  const itemP = await seedLegacyItem(cancelPaidShop.db, ownerP, {
    name: 'Paid widget',
    sku: 'CW-P',
    quantity: 5,
    price: 40,
  });
  const saleP = await cancelPaidShop.store.createSale(ownerP, {
    requestId: 'cancel-paid',
    customerName: 'Paid',
    items: [{ itemId: itemP, quantity: 2 }],
    paid: true,
    paymentMethod: 'bkash',
    transactionId: 'BK-PAID-1',
  });
  const cnP = await cancelPaidShop.store.cancelInvoice(ownerP, {
    invoiceId: saleP.invoiceId,
    requestId: 'cn-paid',
    refundMethod: 'bkash',
  });
  assert.equal(cnP.creditNoteNumber, 'CN-1001');
  let pSnap = await shopSnapshot(cancelPaidShop.db, ownerP);
  assert.equal(pSnap.items[0].quantity, 5);
  assert.equal(pSnap.invoices[0].cancelled, true);
  assert.equal(pSnap.payments.length, 1);
  assert.equal(pSnap.creditNotes[0].refundMethod, 'bkash');
  assert.equal(pSnap.creditNotes[0].collected, 80);
  assert.deepEqual(checkShopInvariants(pSnap), []);

  // Stock count is compare-and-set: a concurrent sale must win over a stale count.
  const stockShop = adminDb('stock-cas');
  const stockOwner = `stock-${crypto.randomUUID()}`;
  await stockShop.db.doc(`users/${stockOwner}`).set({ invoicePrefix: 'INV-2026' });
  const stockItem = await seedLegacyItem(stockShop.db, stockOwner, {
    name: 'Count widget',
    sku: 'CNT-1',
    quantity: 10,
    price: 5,
  });
  await stockShop.store.createSale(stockOwner, {
    requestId: 'stock-sale',
    customerName: 'Buyer',
    items: [{ itemId: stockItem, quantity: 3 }],
    paid: false,
  });
  const afterSale = await stockShop.db.collection('items').doc(stockItem).get();
  assert.equal(Number(afterSale.data()?.quantity), 7);
  await assert.rejects(
    () =>
      stockShop.store.adjustStock(stockOwner, {
        requestId: 'stale-count',
        itemId: stockItem,
        reason: 'count',
        expectedFrom: 10,
        quantity: 10,
      }),
    (err) => isLedgerError(err) && err.code === 'shonchoy/stock-conflict'
  );
  const received = await stockShop.store.adjustStock(stockOwner, {
    requestId: 'receive-3',
    itemId: stockItem,
    reason: 'received',
    delta: 3,
  });
  assert.equal(received.from, 7);
  assert.equal(received.to, 10);

  const loops = Number(process.env.SERVER_LEDGER_COUNTER_LOOPS || 20);
  for (let i = 0; i < loops; i += 1) {
    const { db: cdb, store: cstore } = adminDb(`counter-${i}`);
    const cuid = `counter-${i}-${crypto.randomUUID()}`;
    await cdb.doc(`users/${cuid}`).set({ invoicePrefix: 'INV-2026' });
    for (const n of [1001, 1002, 1003]) {
      await cdb.collection('invoices').add({
        ownerId: cuid,
        invoiceNumber: `INV-2026-${n}`,
        customerName: `Legacy ${n}`,
        items: [],
        total: 1,
        paid: true,
        amountPaid: 1,
        cancelled: false,
      });
    }
    const cItem = await seedLegacyItem(cdb, cuid, {
      name: 'Counter widget',
      sku: `C-${i}`,
      quantity: 30,
      price: 10,
    });
    const results = await Promise.all([
      cstore.createSale(cuid, {
        requestId: `c-${i}-a`,
        customerName: 'A',
        items: [{ itemId: cItem, quantity: 1 }],
        paid: false,
      }),
      cstore.createSale(cuid, {
        requestId: `c-${i}-b`,
        customerName: 'B',
        items: [{ itemId: cItem, quantity: 1 }],
        paid: false,
      }),
      cstore.createSale(cuid, {
        requestId: `c-${i}-c`,
        customerName: 'C',
        items: [{ itemId: cItem, quantity: 1 }],
        paid: false,
      }),
    ]);
    const numbers = results.map((r) => r.invoiceNumber).sort();
    assert.deepEqual(numbers, ['INV-2026-1004', 'INV-2026-1005', 'INV-2026-1006']);
    const counter = await cdb.doc(`users/${cuid}/counters/invoice`).get();
    assert.equal(Number(counter.data()?.value), 6);
  }
});

// Keep getApps referenced so unused-import lint does not fight Node test runners.
void getApps;


test('fails closed on malformed persisted invoice state before payment or cancellation writes', async (t) => {
  const firstAppIndex = apps.length;
  const { db, store } = adminDb('invalid-invoice-state');
  t.after(async () => {
    await Promise.all(apps.slice(firstAppIndex).map((app) => deleteApp(app).catch(() => undefined)));
  });

  const owner = `invalid-owner-${crypto.randomUUID()}`;
  await db.doc(`users/${owner}`).set({ invoicePrefix: 'INV-2026' });
  const itemId = await seedLegacyItem(db, owner, {
    name: 'Integrity item', sku: 'INT-1', quantity: 5, price: 100,
  });
  const sale = await store.createSale(owner, {
    requestId: 'invalid-state-sale',
    customerName: 'Integrity buyer',
    items: [{ itemId, quantity: 2 }],
    paid: false,
  });
  const invoiceRef = db.collection('invoices').doc(sale.invoiceId);
  const stockBefore = (await db.collection('items').doc(itemId).get()).get('quantity');
  const movementCountBefore = (await db.collection('stockMovements').where('ownerId', '==', owner).get()).size;
  const auditCountBefore = (await db.collection('auditEvents').where('ownerId', '==', owner).get()).size;

  await invoiceRef.update({ amountPaid: -1 });
  await assert.rejects(
    store.recordPayment(owner, {
      invoiceId: sale.invoiceId,
      method: 'cash',
      transactionId: 'INVALID-NEGATIVE-DUE',
      amount: 201,
    }),
    (error) => isLedgerError(error) && error.code === 'shonchoy/invalid-invoice-state'
  );
  assert.equal(
    (await db.collection('payments').where('invoiceId', '==', sale.invoiceId).get()).size,
    0,
    'invalid persisted balance must not create a receipt'
  );
  assert.equal((await invoiceRef.get()).get('amountPaid'), -1);

  await invoiceRef.update({ amountPaid: 201 });
  await assert.rejects(
    store.cancelInvoice(owner, {
      invoiceId: sale.invoiceId,
      requestId: 'over-collected-cancel',
      reason: 'must not refund more than invoice total',
    }),
    (error) => isLedgerError(error) && error.code === 'shonchoy/invalid-invoice-state'
  );

  const invoiceData = (await invoiceRef.get()).data();
  const inconsistentPaymentRef = db.collection('payments').doc(`test-${crypto.randomUUID()}`);
  await inconsistentPaymentRef.set({
    ownerId: owner,
    invoiceId: sale.invoiceId,
    invoiceNumber: invoiceData.invoiceNumber,
    customerName: invoiceData.customerName,
    method: 'cash',
    amount: 50,
    status: 'completed',
  });
  await invoiceRef.update({ amountPaid: 0 });
  await assert.rejects(
    store.cancelInvoice(owner, {
      invoiceId: sale.invoiceId,
      requestId: 'receipt-sum-mismatch-cancel',
      reason: 'must reconcile completed receipts',
    }),
    (error) => isLedgerError(error) && error.code === 'shonchoy/invalid-invoice-state'
  );
  await inconsistentPaymentRef.delete();

  await invoiceRef.update({ amountPaid: 0, total: 201 });
  await assert.rejects(
    store.cancelInvoice(owner, {
      invoiceId: sale.invoiceId,
      requestId: 'invalid-total-cancel',
      reason: 'must not cancel',
    }),
    (error) => isLedgerError(error) && error.code === 'shonchoy/invalid-invoice-state'
  );

  await invoiceRef.update({
    total: 200,
    items: [{ itemId, name: 'Integrity item', sku: 'INT-1', quantity: 1.5, price: 100 }],
  });
  await assert.rejects(
    store.cancelInvoice(owner, {
      invoiceId: sale.invoiceId,
      requestId: 'fractional-line-cancel',
      reason: 'must not truncate quantity',
    }),
    (error) => isLedgerError(error) && error.code === 'shonchoy/invalid-invoice-state'
  );

  assert.equal((await invoiceRef.get()).get('cancelled'), false);
  assert.equal((await db.collection('creditNotes').where('ownerId', '==', owner).get()).size, 0);
  assert.equal((await db.collection('users').doc(owner).collection('counters').doc('creditNote').get()).exists, false);
  assert.equal((await db.collection('items').doc(itemId).get()).get('quantity'), stockBefore);
  assert.equal((await db.collection('stockMovements').where('ownerId', '==', owner).get()).size, movementCountBefore);
  assert.equal((await db.collection('auditEvents').where('ownerId', '==', owner).get()).size, auditCountBefore);
});

test('rejects malformed inventory and over-limit sales before any sale writes', async (t) => {
  const firstAppIndex = apps.length;
  const { db, store } = adminDb('invalid-inventory-state');
  t.after(async () => {
    await Promise.all(apps.slice(firstAppIndex).map((app) => deleteApp(app).catch(() => undefined)));
  });

  const owner = `inventory-owner-${crypto.randomUUID()}`;
  await db.doc(`users/${owner}`).set({ invoicePrefix: 'INV-2026' });

  const badPriceItem = await seedLegacyItem(db, owner, {
    name: 'Bad price', sku: 'BAD-PRICE', quantity: 5, price: 100,
  });
  await db.collection('items').doc(badPriceItem).update({ price: Number.NaN });
  const invoicesBefore = (await db.collection('invoices').where('ownerId', '==', owner).get()).size;
  const movementsBefore = (await db.collection('stockMovements').where('ownerId', '==', owner).get()).size;
  await assert.rejects(
    store.createSale(owner, {
      requestId: 'bad-price-sale',
      customerName: 'Buyer',
      items: [{ itemId: badPriceItem, quantity: 1 }],
      paid: false,
    }),
    (error) => isLedgerError(error) && error.code === 'shonchoy/invalid-inventory-state'
  );
  assert.equal((await db.collection('invoices').where('ownerId', '==', owner).get()).size, invoicesBefore);
  assert.equal((await db.collection('items').doc(badPriceItem).get()).get('quantity'), 5);
  assert.equal((await db.collection('stockMovements').where('ownerId', '==', owner).get()).size, movementsBefore);

  const fractionalStockItem = await seedLegacyItem(db, owner, {
    name: 'Fractional stock', sku: 'FRACTIONAL', quantity: 5, price: 100,
  });
  await db.collection('items').doc(fractionalStockItem).update({ quantity: 5.5 });
  await assert.rejects(
    store.createSale(owner, {
      requestId: 'fractional-stock-sale',
      customerName: 'Buyer',
      items: [{ itemId: fractionalStockItem, quantity: 1 }],
      paid: false,
    }),
    (error) => isLedgerError(error) && error.code === 'shonchoy/invalid-inventory-state'
  );
  assert.equal((await db.collection('items').doc(fractionalStockItem).get()).get('quantity'), 5.5);
  assert.equal((await db.collection('invoices').where('ownerId', '==', owner).get()).size, invoicesBefore);

  const highValueItem = await seedLegacyItem(db, owner, {
    name: 'High value', sku: 'HIGH-VALUE', quantity: 5, price: 1_000_000_000,
  });
  await assert.rejects(
    store.createSale(owner, {
      requestId: 'over-limit-sale',
      customerName: 'Buyer',
      items: [{ itemId: highValueItem, quantity: 3 }],
      paid: false,
      // expectedTotal intentionally omitted; server must enforce its own ceiling.
    }),
    (error) => isLedgerError(error) && error.code === 'shonchoy/sale-total-limit'
  );
  assert.equal((await db.collection('items').doc(highValueItem).get()).get('quantity'), 5);
  assert.equal((await db.collection('invoices').where('ownerId', '==', owner).get()).size, invoicesBefore);
});


test('credit-note numbering reconciles stale counters and remains unique under concurrent cancellation', async () => {
  const { db, store } = adminDb('credit-note-counter-recovery');
  const owner = `credit-counter-${crypto.randomUUID()}`;
  await db.doc(`users/${owner}`).set({ invoicePrefix: 'INV-2026' });
  const itemId = await seedLegacyItem(db, owner, {
    name: 'Credit note fixture',
    sku: 'CN-COUNTER',
    quantity: 10,
    price: 25,
  });
  await db.collection('creditNotes').doc('legacy-cn-1002').set({
    ownerId: owner,
    number: 'CN-1002',
  });
  await db.collection('creditNotes').doc('legacy-cn-1005').set({
    ownerId: owner,
    number: 'CN-1005',
  });
  await db.doc(`users/${owner}/counters/creditNote`).set({ value: 1 });

  const sale = (requestId, customerName) => store.createSale(owner, {
    requestId,
    customerName,
    items: [{ itemId, quantity: 1 }],
    paid: false,
  });
  const [first, second] = await Promise.all([
    sale('cn-seq-a', 'Buyer A'),
    sale('cn-seq-b', 'Buyer B'),
  ]);
  const cancellations = await Promise.all([
    store.cancelInvoice(owner, { invoiceId: first.invoiceId, requestId: 'cn-cancel-a' }),
    store.cancelInvoice(owner, { invoiceId: second.invoiceId, requestId: 'cn-cancel-b' }),
  ]);
  const numbers = cancellations.map((result) => result.creditNoteNumber).sort();
  assert.deepEqual(numbers, ['CN-1006', 'CN-1007']);
  assert.equal(new Set(numbers).size, 2);
  assert.equal((await db.doc(`users/${owner}/counters/creditNote`).get()).get('value'), 7);
  assert.equal((await db.collection('items').doc(itemId).get()).get('quantity'), 10);
});
