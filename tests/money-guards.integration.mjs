// Money guards after the B-2 lockdown, against the loopback emulator under
// firestore.rules. The browser can no longer write invoices or receipts at
// all: every direct write that used to be the "allowed control" is now
// permission-denied, the due cap is enforced on the server path, receipts and
// invoices are permanent (cancel = numbered credit note), products and
// customers are archived instead of deleted, and the owner can still read
// everything it owns. A sale still never merges customers by name alone.
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs, query, where,
  deleteDoc, runTransaction, serverTimestamp, setDoc, updateDoc, terminate,
} from 'firebase/firestore';
import { startEmulatorLedger } from './emulator-ledger.mjs';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';
const denied = (e) => e.code === 'permission-denied';

test('payments are capped at the due on the server, browser money writes are denied, names never merge customers', async () => {
  const uid = 'guard' + crypto.randomUUID().replace(/-/g, '');
  const app = initializeApp({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', Number(host.split(':')[1]), { mockUserToken: { sub: uid, email_verified: true } });
  let ledger;
  try {
    globalThis.guardFixture = { db, auth: {}, OperationType: {}, handleFirestoreError(e) { throw e; } };
    registerHooks({ resolve(spec, ctx, next) {
      if (spec === './firebase' && ctx.parentURL?.endsWith('firestoreStore.ts')) return {
        url: 'data:text/javascript,export const {db,auth,OperationType,handleFirestoreError}=globalThis.guardFixture', shortCircuit: true };
      return next(spec, ctx);
    } });
    const store = await import('../services/firestoreStore.ts');
    ledger = await startEmulatorLedger('guards');
    await store.ensureUserProfile({ uid, email: 'guard@example.invalid' });
    await store.updateUserBusinessProfile(uid, { defaultVatRate: 0 });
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

    // A direct client installment is refused by the rules at ANY amount now:
    // above the total, above the due, and the formerly allowed ৳40 control.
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
    await assert.rejects(installment(40, 40), denied, 'B-2: the old allowed control (a valid ৳40 installment) is denied too');
    await assert.rejects(installment(100.01, 60.01), denied, 'a receipt above the remaining due');
    assert.equal((await readInvoice()).amountPaid, undefined, 'nothing reached the invoice');

    // The cap now lives on the server path, with a code the UI translates.
    const pay = (transactionId, amount) => store.recordPaymentAtomic(uid, stale, { invoiceId: invoice.id, method: 'cash', transactionId, amount });
    await pay('FIRST', 40);
    await assert.rejects(pay('OVER', 60.01), { code: 'shonchoy/payment-exceeds-due', details: { due: 60 } });
    await pay('REST', 60);
    const settled = await readInvoice();
    assert.equal(settled.paid, true);
    assert.equal(settled.amountPaid, 100);
    await assert.rejects(pay('AFTER', 1), { code: 'shonchoy/invoice-settled' });
    const receipts = (await own('payments')).filter((p) => p.invoiceId === invoice.id);
    assert.deepEqual(receipts.map((p) => p.amount).sort((x, y) => x - y), [40, 60]);

    // Receipts and invoices are permanent from the browser.
    await assert.rejects(deleteDoc(doc(db, 'payments', receipts[0].id)), denied);
    await assert.rejects(deleteDoc(doc(db, 'invoices', invoice.id)), denied);
    await assert.rejects(updateDoc(doc(db, 'payments', receipts[0].id), { amount: 1 }), denied);
    assert.equal(store.deleteInvoiceWithoutPayments, undefined, 'the browser delete path is gone');
    assert.equal((await own('payments')).length, 2);

    // Paid at sale time: every direct client create is denied, including the
    // formerly allowed exact-total control.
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
    await assert.rejects(upfront(100), denied, 'B-2: the old allowed control (exact total) is denied too');

    // #32's unpaid delete-with-restock is denied; the cancel goes through a
    // numbered credit note and returns the exact quantities.
    const stockBeforeUnpaid = (await getDoc(doc(db, 'items', item.id))).data().quantity;
    const unpaid = await store.createInvoiceAtomic(uid, stale, {
      customerName: 'Guard customer', customerPhone: '+880 1700-000001',
      items: [{ itemId: item.id, quantity: 2 }], vatRate: 0, paid: false, requestId: crypto.randomUUID(),
    });
    assert.equal(unpaid.customerId, invoice.customerId, 'a matching phone links the same customer');
    assert.equal((await getDoc(doc(db, 'items', item.id))).data().quantity, stockBeforeUnpaid - 2);
    await assert.rejects(deleteDoc(doc(db, 'invoices', unpaid.id)), denied, 'B2-6: an unpaid invoice cannot be deleted either');
    await assert.rejects(runTransaction(db, async (tx) => {
      tx.update(doc(db, 'items', item.id), { quantity: stockBeforeUnpaid, updatedAt: serverTimestamp() });
      tx.delete(doc(db, 'invoices', unpaid.id));
    }), denied, "#32's delete-with-restock transaction is denied");
    const note = await store.cancelInvoiceWithCreditNote(uid, { invoiceId: unpaid.id, reason: 'guard cancel', requestId: crypto.randomUUID() });
    assert.match(note.number, /^CN-\d{4}$/);
    assert.equal((await own('invoices')).find((row) => row.id === unpaid.id).cancelled, true, 'the invoice stays, cancelled');
    assert.equal((await getDoc(doc(db, 'items', item.id))).data().quantity, stockBeforeUnpaid,
      'cancelling an unpaid invoice restores the exact quantities it decremented');
    // The owner reads its own credit notes, movements and audit trail.
    assert.equal((await own('creditNotes')).length, 1);
    assert.ok((await own('stockMovements')).some((m) => m.kind === 'cancel'));
    assert.ok((await own('auditEvents')).some((e) => e.action === 'cancel'));

    // Stock counts, item creation and deletes are server-only; archive instead.
    await assert.rejects(updateDoc(doc(db, 'items', item.id), { quantity: 99, updatedAt: serverTimestamp() }), denied);
    await assert.rejects(setDoc(doc(db, 'items', 'direct-' + uid), {
      ownerId: uid, name: 'Direct', sku: 'DIRECT', category: 'Test', quantity: 1, price: 1, lowStockThreshold: 1,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }), denied);
    await assert.rejects(deleteDoc(doc(db, 'items', item.id)), denied);
    await assert.rejects(deleteDoc(doc(db, 'customers', invoice.customerId)), denied);
    await store.updateInventoryItem(item.id, { name: 'Guard rice (5 kg)', price: 110 });
    assert.equal((await getDoc(doc(db, 'items', item.id))).data().price, 110, 'catalog edits stay browser-side');

    // A repeated name without a phone asks instead of merging, from a stale snapshot.
    const stockBefore = (await getDoc(doc(db, 'items', item.id))).data().quantity;
    await assert.rejects(store.createInvoiceAtomic(uid, stale, {
      customerName: 'guard customer', items: [{ itemId: item.id, quantity: 1 }], vatRate: 0, paid: false, requestId: crypto.randomUUID(),
    }), { code: 'shonchoy/customer-name-ambiguous' });
    assert.equal((await getDoc(doc(db, 'items', item.id))).data().quantity, stockBefore, 'a refused sale changes no stock');
    const chosen = await store.createInvoiceAtomic(uid, stale, {
      customerId: invoice.customerId, customerName: 'Guard customer', items: [{ itemId: item.id, quantity: 1 }], vatRate: 0, paid: false,
      requestId: crypto.randomUUID(),
    });
    assert.equal(chosen.customerId, invoice.customerId, 'an explicit choice links the customer');
    assert.equal((await own('customers')).length, 1);

    await store.archiveInventoryItem(uid, item.id);
    await store.archiveCustomerRecord(uid, invoice.customerId);
    assert.equal((await getDoc(doc(db, 'items', item.id))).data().archived, true);
    assert.equal((await getDoc(doc(db, 'customers', invoice.customerId))).data().archived, true);
    await assert.rejects(updateDoc(doc(db, 'customers', invoice.customerId), { archived: false, updatedAt: serverTimestamp() }), denied,
      'only the server changes the archive flag');
    // Reads still work after the lockdown.
    assert.equal((await own('invoices')).length, 3);
    assert.equal((await own('payments')).length, 2);
  } finally {
    await ledger?.close();
    await terminate(db);
    await deleteApp(app);
  }
});
