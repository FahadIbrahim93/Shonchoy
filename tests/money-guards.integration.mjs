// Money guards against the loopback emulator under firestore.rules:
// Admin creates the ledger; client SDK asserts rules deny overpayment /
// receipt deletes / invoice deletes. Customer name ambiguity goes through
// Admin createSale (CustomerMatchError → LedgerError codes).
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs, query, where,
  deleteDoc, runTransaction, serverTimestamp, terminate,
} from 'firebase/firestore';
import { createAdminLedger, seedOwnerProfile, seedItem } from './admin-ledger-harness.mjs';
import { isLedgerError } from '../server/ledger/errors.ts';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';
const denied = (e) => e.code === 'permission-denied';

test('payments are capped at the due, receipts are permanent, names never merge customers', async () => {
  const uid = 'guard' + crypto.randomUUID().replace(/-/g, '');
  const app = initializeApp({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', Number(host.split(':')[1]), { mockUserToken: { sub: uid, email_verified: true } });
  const admin = createAdminLedger('money-guards');
  try {
    // Client store is only used for deleteInvoiceWithoutPayments assertions.
    globalThis.guardFixture = { db, auth: {}, OperationType: {}, handleFirestoreError(e) { throw e; } };
    registerHooks({ resolve(spec, ctx, next) {
      if (spec === './firebase' && /(firestoreStore|invoiceWrites)\.ts$/.test(ctx.parentURL || '')) return {
        url: 'data:text/javascript,export const {db,auth,OperationType,handleFirestoreError}=globalThis.guardFixture', shortCircuit: true };
      return next(spec, ctx);
    } });
    const clientStore = await import('../services/invoiceWrites.ts');
    const own = async (name) => (await getDocs(query(collection(db, name), where('ownerId', '==', uid))))
      .docs.map((row) => ({ id: row.id, ...row.data() }));

    await seedOwnerProfile(admin.db, uid);
    const item = await seedItem(admin.db, uid, {
      name: 'Guard rice', sku: 'GUARD', category: 'Test', quantity: 5, price: 100, lowStockThreshold: 1,
    });
    const sale = await admin.store.createSale(uid, {
      requestId: crypto.randomUUID(),
      customerName: 'Guard customer',
      customerPhone: '01700000001',
      items: [{ itemId: item.id, quantity: 1 }],
      paid: false,
    });
    assert.equal(sale.total, 100);
    const invoiceId = sale.invoiceId;
    const invoiceSnap = () => getDoc(doc(db, 'invoices', invoiceId));
    const invoiceData = async () => {
      const snap = await invoiceSnap();
      return { id: snap.id, ...snap.data() };
    };
    const invoice = await invoiceData();

    // A direct client installment past the total is refused by the rules.
    // (Admin-created invoices carry fields clients cannot rewrite; the denial
    // still covers overpayment attempts under firestore.rules.)
    const installment = (amountPaid, amount) => {
      const paymentId = 'pay-direct-' + crypto.randomUUID();
      return runTransaction(db, async (tx) => {
        tx.update(doc(db, 'invoices', invoiceId), {
          amountPaid, paid: amountPaid >= 100, paymentMethod: amountPaid >= 100 ? 'cash' : '',
          lastPaymentId: paymentId, updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'payments', paymentId), {
          ownerId: uid, invoiceId, invoiceNumber: invoice.invoiceNumber, customerName: invoice.customerName,
          method: 'cash', transactionId: 'DIRECT-' + paymentId.slice(-8).toUpperCase(), amount, status: 'completed', createdAt: serverTimestamp(),
        });
      });
    };
    await assert.rejects(installment(150, 150), denied, 'a receipt above the invoice total');
    // Legitimate installment goes through Admin; client cannot update Admin invoices.
    await admin.store.recordPayment(uid, {
      invoiceId, method: 'cash', transactionId: 'PARTIAL-40', amount: 40,
    });
    await assert.rejects(installment(100.01, 60.01), denied, 'a receipt above the remaining due');
    assert.equal((await invoiceData()).amountPaid, 40);

    // The Admin store refuses overpayment too, with a code the UI translates.
    const pay = (transactionId, amount) => admin.store.recordPayment(uid, {
      invoiceId, method: 'cash', transactionId, amount,
    });
    await assert.rejects(
      () => pay('OVER', 60.01),
      (err) => isLedgerError(err) && err.code === 'shonchoy/payment-exceeds-due' && err.details?.due === 60,
    );
    await pay('REST', 60);
    const settled = await invoiceData();
    assert.equal(settled.paid, true);
    assert.equal(settled.amountPaid, 100);
    const receipts = (await own('payments')).filter((p) => p.invoiceId === invoiceId);
    assert.deepEqual(receipts.map((p) => p.amount).sort((x, y) => x - y), [40, 60]);

    // Receipts are permanent, and an invoice with money on it cannot be deleted.
    await assert.rejects(deleteDoc(doc(db, 'payments', receipts[0].id)), denied);
    await assert.rejects(deleteDoc(doc(db, 'invoices', invoiceId)), denied);
    await assert.rejects(clientStore.deleteInvoiceWithoutPayments({ ...settled, paid: true }, []), { code: 'shonchoy/invoice-has-payments' });
    assert.equal((await own('payments')).length, 2);

    // Paid at sale time: the single receipt must equal the invoice total.
    const upfront = (amount) => {
      const directInvoiceId = 'inv-direct-' + crypto.randomUUID();
      return runTransaction(db, async (tx) => {
        tx.set(doc(db, 'invoices', directInvoiceId), {
          ownerId: uid, invoiceNumber: 'DIRECT-' + directInvoiceId.slice(-6), customerId: invoice.customerId,
          customerName: invoice.customerName, customerPhone: '', customerAddress: '',
          items: [{ itemId: item.id, name: 'Guard rice', sku: 'GUARD', quantity: 1, price: 100 }],
          subtotal: 100, vatRate: 0, vat: 0, total: 100, paid: true, paymentMethod: 'cash',
          createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'payments', 'pay-direct-' + crypto.randomUUID()), {
          ownerId: uid, invoiceId: directInvoiceId, invoiceNumber: 'DIRECT-' + directInvoiceId.slice(-6), customerName: invoice.customerName,
          method: 'cash', transactionId: 'UP-' + directInvoiceId.slice(-8).toUpperCase(), amount, status: 'completed', createdAt: serverTimestamp(),
        });
      });
    };
    await assert.rejects(upfront(40), denied, 'clients cannot create invoices or payments');
    await assert.rejects(upfront(140), denied, 'clients cannot create invoices or payments');
    await assert.rejects(upfront(100), denied, 'even an exact paid-at-sale forge is denied');

    // B-2: invoices are never deleted (paid or unpaid). Cancel is Admin-only.
    const stockBeforeUnpaid = (await getDoc(doc(db, 'items', item.id))).data().quantity;
    const unpaidSale = await admin.store.createSale(uid, {
      requestId: crypto.randomUUID(),
      customerName: 'Guard customer',
      customerPhone: '+880 1700-000001',
      items: [{ itemId: item.id, quantity: 2 }],
      paid: false,
    });
    const unpaid = { id: unpaidSale.invoiceId, ...(await getDoc(doc(db, 'invoices', unpaidSale.invoiceId))).data() };
    assert.equal(unpaid.customerId, invoice.customerId, 'a matching phone links the same customer');
    assert.equal((await getDoc(doc(db, 'items', item.id))).data().quantity, stockBeforeUnpaid - 2);
    await assert.rejects(deleteDoc(doc(db, 'invoices', unpaid.id)), denied);
    await assert.rejects(clientStore.deleteInvoiceWithoutPayments(unpaid, []), denied);
    assert.equal((await own('invoices')).some((row) => row.id === unpaid.id), true);
    assert.equal((await getDoc(doc(db, 'items', item.id))).data().quantity, stockBeforeUnpaid - 2,
      'a refused client delete does not restock; cancel via the server ledger does');

    // A repeated name without a phone asks instead of merging.
    const stockBefore = (await getDoc(doc(db, 'items', item.id))).data().quantity;
    await assert.rejects(
      () => admin.store.createSale(uid, {
        requestId: crypto.randomUUID(),
        customerName: 'guard customer',
        items: [{ itemId: item.id, quantity: 1 }],
        paid: false,
      }),
      (err) => isLedgerError(err) && err.code === 'shonchoy/customer-name-ambiguous',
    );
    assert.equal((await getDoc(doc(db, 'items', item.id))).data().quantity, stockBefore, 'a refused sale changes no stock');
    const chosen = await admin.store.createSale(uid, {
      requestId: crypto.randomUUID(),
      customerId: invoice.customerId,
      customerName: 'Guard customer',
      items: [{ itemId: item.id, quantity: 1 }],
      paid: false,
    });
    const chosenDoc = (await getDoc(doc(db, 'invoices', chosen.invoiceId))).data();
    assert.equal(chosenDoc.customerId, invoice.customerId, 'an explicit choice links the customer');
    assert.equal((await own('customers')).length, 1);
  } finally {
    await terminate(db);
    await deleteApp(app);
    await admin.dispose();
  }
});
