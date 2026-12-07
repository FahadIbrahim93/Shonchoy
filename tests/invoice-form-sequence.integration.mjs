import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs, query, where, terminate,
} from 'firebase/firestore';
import { invoiceFormAfterCreate, openInvoiceForm } from '../services/invoiceRequestId.ts';
import { createAdminLedger, seedOwnerProfile, seedItem } from './admin-ledger-harness.mjs';
import { isLedgerError } from '../server/ledger/errors.ts';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';

const sequenceOf = (invoiceNumber) => {
  const match = /(\d+)$/.exec(invoiceNumber || '');
  return match ? Number(match[1]) : Number.NaN;
};

test('two sequential sales from one invoice form persist two invoices', async () => {
  const uid = 'form' + crypto.randomUUID();
  const app = initializeApp({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', Number(host.split(':')[1]), {
    mockUserToken: { sub: uid, email_verified: true },
  });
  const admin = createAdminLedger('invoice-form-sequence');
  try {
    await seedOwnerProfile(admin.db, uid);
    const item = await seedItem(admin.db, uid, {
      name: 'Form fixture', sku: 'FORM-1', category: 'Hardware', quantity: 20, price: 100, lowStockThreshold: 1,
    });
    const submit = (session, customerName) => admin.store.createSale(uid, {
      customerName,
      items: [{ itemId: item.id, quantity: 1 }],
      paid: false,
      requestId: session.requestId,
    });

    // One form session, two separate sales: the first sale consumes the id and
    // the form rotates it, so the second sale must not replay the first invoice.
    let session = openInvoiceForm();
    assert.equal(typeof session.requestId, 'string');
    const first = await submit(session, 'First sale');
    session = invoiceFormAfterCreate();
    const second = await submit(session, 'Second sale');

    assert.notEqual(second.invoiceId, first.invoiceId, 'the second sale must persist its own invoice');
    assert.notEqual(second.invoiceNumber, first.invoiceNumber, 'the second sale must get its own number');
    assert.equal((await getDoc(doc(db, 'invoices', second.invoiceId))).data().customerName, 'Second sale');
    assert.deepEqual(
      [sequenceOf(first.invoiceNumber), sequenceOf(second.invoiceNumber)],
      [1001, 1002],
      'sequential sales must consume consecutive numbers'
    );

    // A retry of the second submission still replays only the second invoice.
    const retried = await submit(session, 'Second sale');
    assert.equal(retried.invoiceId, second.invoiceId, 'a retry must reuse the invoice of its own submission');
    assert.equal(retried.invoiceNumber, second.invoiceNumber);

    // Reopening the form starts a new session with a new id.
    assert.notEqual(openInvoiceForm().requestId, openInvoiceForm().requestId);
    assert.notEqual(openInvoiceForm().requestId, session.requestId);

    const invoices = await getDocs(query(collection(db, 'invoices'), where('ownerId', '==', uid)));
    assert.equal(invoices.size, 2, 'two sales and one retry must persist two invoices');
    const counter = await getDoc(doc(db, 'users', uid, 'counters', 'invoice'));
    assert.equal(counter.data().value, 2, 'the retried sale must not consume a number');

    // Quick Sale's displayed cash quote cannot be silently replaced with the
    // newer price from inventory. Admin VAT is server-owned (0); quote 2×100=200.
    // A rejected quote must write nothing.
    const quote = {
      customerName: 'Walk-in cash sale (Quick Sale)',
      items: [{ itemId: item.id, quantity: 2 }],
      paid: true,
      paymentMethod: 'cash',
      requestId: openInvoiceForm().requestId,
      expectedTotal: 199.99,
    };
    await assert.rejects(
      () => admin.store.createSale(uid, quote),
      (err) => isLedgerError(err) && err.code === 'shonchoy/quick-sale-total-changed',
    );
    const owned = (group) => query(collection(db, group), where('ownerId', '==', uid));
    assert.equal((await getDocs(owned('invoices'))).size, 2);
    assert.equal((await getDocs(owned('customers'))).size, 2);
    assert.equal((await getDocs(owned('payments'))).size, 0);
    assert.equal((await getDoc(doc(db, 'items', item.id))).data().quantity, 18);
    assert.equal((await getDoc(doc(db, 'users', uid, 'counters', 'invoice'))).data().value, 2);
    const frozenSale = { ...quote, expectedTotal: 200 };
    let recorded;
    await assert.rejects((async () => {
      recorded = await admin.store.createSale(uid, frozenSale);
      throw new Error('Simulated lost response after commit.');
    })(), /Simulated lost response/);
    const replayed = await admin.store.createSale(uid, frozenSale);
    assert.equal(recorded.invoiceId, replayed.invoiceId);
    assert.equal(recorded.total, 200);
    assert.equal(recorded.paid, true);
    const recordedDoc = (await getDoc(doc(db, 'invoices', recorded.invoiceId))).data();
    assert.equal(recordedDoc.customerPhone || '', '');
    assert.equal(recordedDoc.customerEmail || '', '');
    assert.equal((await getDocs(owned('invoices'))).size, 3);
    assert.equal((await getDocs(owned('customers'))).size, 3);
    const receipts = await getDocs(owned('payments'));
    assert.equal(receipts.size, 1);
    const receipt = receipts.docs[0].data();
    assert.equal(receipt.invoiceId, recorded.invoiceId);
    assert.equal(receipt.amount, 200);
    assert.equal(receipt.method, 'cash');
    assert.equal(receipt.status, 'completed');
    assert.equal((await getDoc(doc(db, 'items', item.id))).data().quantity, 16);
    assert.equal((await getDoc(doc(db, 'users', uid, 'counters', 'invoice'))).data().value, 3);
  } finally {
    await terminate(db);
    await deleteApp(app);
    await admin.dispose();
  }
});
