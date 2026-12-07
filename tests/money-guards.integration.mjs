// Client-side money guards against the loopback emulator under firestore.rules:
// a receipt can never take an invoice past its total, receipts cannot be
// deleted (so neither can an invoice with money on it), and a sale never
// merges customers by name alone.
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs, query, where,
  deleteDoc, runTransaction, serverTimestamp, terminate,
} from 'firebase/firestore';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';
const denied = (e) => e.code === 'permission-denied';

test('payments are capped at the due, receipts are permanent, names never merge customers', async () => {
  const uid = 'guard' + crypto.randomUUID().replace(/-/g, '');
  const app = initializeApp({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', Number(host.split(':')[1]), { mockUserToken: { sub: uid, email_verified: true } });
  try {
    globalThis.guardFixture = { db, auth: {}, OperationType: {}, handleFirestoreError(e) { throw e; } };
    registerHooks({ resolve(spec, ctx, next) {
      if (spec === './firebase' && ctx.parentURL?.endsWith('firestoreStore.ts')) return {
        url: 'data:text/javascript,export const {db,auth,OperationType,handleFirestoreError}=globalThis.guardFixture', shortCircuit: true };
      if (spec === './firestoreDb' && ctx.parentURL?.endsWith('firestoreStore.ts')) return {
        url: 'data:text/javascript,export const {db}=globalThis.guardFixture', shortCircuit: true };
      return next(spec, ctx);
    } });
    const store = await import('../services/firestoreStore.ts');
    const own = async (name) => (await getDocs(query(collection(db, name), where('ownerId', '==', uid))))
      .docs.map((row) => ({ id: row.id, ...row.data() }));
    await store.createInventoryItem(uid, [], { name: 'Guard rice', sku: 'GUARD', category: 'Test', quantity: 5, price: 100, lowStockThreshold: 1 });
    const [item] = await own('items');
    // The caller's snapshot knows the product but has not loaded any customers.
    const stale = { items: [item], customers: [], invoices: [], payments: [] };
    const invoice = await store.createInvoiceAtomic(uid, stale, {
      customerName: 'Guard customer', customerPhone: '01700000001',
      items: [{ itemId: item.id, quantity: 1 }], vatRate: 0, paid: false, requestId: crypto.randomUUID(),
    });
    assert.equal(invoice.total, 100);
    const readInvoice = async () => (await getDoc(doc(db, 'invoices', invoice.id))).data();

    // A direct client installment past the total is refused by the rules.
    const installment = (amountPaid, amount) => {
      const paymentId = 'pay-direct-' + crypto.randomUUID();
      return runTransaction(db, async (tx) => {
        tx.update(doc(db, 'invoices', invoice.id), {
          amountPaid, paid: amountPaid >= 100, paymentMethod: amountPaid >= 100 ? 'cash' : '',
          lastPaymentId: paymentId, updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'payments', paymentId), {
          ownerId: uid, invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber, customerName: invoice.customerName,
          method: 'cash', transactionId: 'DIRECT-' + paymentId.slice(-8).toUpperCase(), amount, status: 'completed', createdAt: serverTimestamp(),
        });
      });
    };
    await assert.rejects(installment(150, 150), denied, 'a receipt above the invoice total');
    await installment(40, 40);
    await assert.rejects(installment(100.01, 60.01), denied, 'a receipt above the remaining due');
    assert.equal((await readInvoice()).amountPaid, 40);

    // The store refuses it too, with a code the UI translates.
    const pay = (transactionId, amount) => store.recordPaymentAtomic(uid, stale, { invoiceId: invoice.id, method: 'cash', transactionId, amount });
    await assert.rejects(pay('OVER', 60.01), { code: 'shonchoy/payment-exceeds-due', details: { due: 60 } });
    await pay('REST', 60);
    const settled = await readInvoice();
    assert.equal(settled.paid, true);
    assert.equal(settled.amountPaid, 100);
    const receipts = (await own('payments')).filter((p) => p.invoiceId === invoice.id);
    assert.deepEqual(receipts.map((p) => p.amount).sort((x, y) => x - y), [40, 60]);

    // Receipts are permanent, and an invoice with money on it cannot be deleted.
    await assert.rejects(deleteDoc(doc(db, 'payments', receipts[0].id)), denied);
    await assert.rejects(deleteDoc(doc(db, 'invoices', invoice.id)), denied);
    await assert.rejects(store.deleteInvoiceWithoutPayments({ ...invoice, paid: true }, []), { code: 'shonchoy/invoice-has-payments' });
    assert.equal((await own('payments')).length, 2);

    // Paid at sale time: the single receipt must equal the invoice total.
    const upfront = (amount) => {
      const invoiceId = 'inv-direct-' + crypto.randomUUID();
      return runTransaction(db, async (tx) => {
        tx.set(doc(db, 'invoices', invoiceId), {
          ownerId: uid, invoiceNumber: 'DIRECT-' + invoiceId.slice(-6), customerId: invoice.customerId,
          customerName: invoice.customerName, customerPhone: '', customerAddress: '',
          items: [{ itemId: item.id, name: 'Guard rice', sku: 'GUARD', quantity: 1, price: 100 }],
          subtotal: 100, vatRate: 0, vat: 0, total: 100, paid: true, paymentMethod: 'cash',
          createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'payments', 'pay-direct-' + crypto.randomUUID()), {
          ownerId: uid, invoiceId, invoiceNumber: 'DIRECT-' + invoiceId.slice(-6), customerName: invoice.customerName,
          method: 'cash', transactionId: 'UP-' + invoiceId.slice(-8).toUpperCase(), amount, status: 'completed', createdAt: serverTimestamp(),
        });
      });
    };
    await assert.rejects(upfront(40), denied, 'a paid-at-sale receipt below the total');
    await assert.rejects(upfront(140), denied, 'a paid-at-sale receipt above the total');
    await upfront(100);

    // An invoice without money on it can still be deleted, and its stock returns.
    const stockBeforeUnpaid = (await getDoc(doc(db, 'items', item.id))).data().quantity;
    const unpaid = await store.createInvoiceAtomic(uid, stale, {
      customerName: 'Guard customer', customerPhone: '+880 1700-000001',
      items: [{ itemId: item.id, quantity: 2 }], vatRate: 0, paid: false,
    });
    assert.equal(unpaid.customerId, invoice.customerId, 'a matching phone links the same customer');
    assert.equal((await getDoc(doc(db, 'items', item.id))).data().quantity, stockBeforeUnpaid - 2);
    await store.deleteInvoiceWithoutPayments(unpaid, []);
    assert.equal((await own('invoices')).some((row) => row.id === unpaid.id), false);
    assert.equal((await getDoc(doc(db, 'items', item.id))).data().quantity, stockBeforeUnpaid,
      'deleting an unpaid invoice restores the exact quantities it decremented');

    // A repeated name without a phone asks instead of merging, from a stale snapshot.
    const stockBefore = (await getDoc(doc(db, 'items', item.id))).data().quantity;
    await assert.rejects(store.createInvoiceAtomic(uid, stale, {
      customerName: 'guard customer', items: [{ itemId: item.id, quantity: 1 }], vatRate: 0, paid: false,
    }), { code: 'shonchoy/customer-name-ambiguous' });
    assert.equal((await getDoc(doc(db, 'items', item.id))).data().quantity, stockBefore, 'a refused sale changes no stock');
    const chosen = await store.createInvoiceAtomic(uid, stale, {
      customerId: invoice.customerId, customerName: 'Guard customer', items: [{ itemId: item.id, quantity: 1 }], vatRate: 0, paid: false,
    });
    assert.equal(chosen.customerId, invoice.customerId, 'an explicit choice links the customer');
    assert.equal((await own('customers')).length, 1);
  } finally {
    await terminate(db);
    await deleteApp(app);
  }
});
