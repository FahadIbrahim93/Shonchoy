import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { initializeApp, deleteApp } from 'firebase/app';
import { initializeApp as adminApp, deleteApp as deleteAdmin } from 'firebase-admin/app';
import {
  getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs, query, where, terminate,
} from 'firebase/firestore';
import { invoiceFormAfterCreate, openInvoiceForm } from '../services/invoiceRequestId.ts';
import { startEmulatorLedger } from './emulator-ledger.mjs';

// B-2: the form's session requestId semantics through the server ledger API.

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
  const admin = adminApp({ projectId }, 'admin' + uid);
  let ledger;
  try {
    globalThis.ownerFixture = { db, auth: {}, OperationType: {}, handleFirestoreError(e) { throw e; } };
    registerHooks({ resolve(spec, ctx, next) {
      if (spec === './firebase' && ctx.parentURL?.endsWith('firestoreStore.ts')) return {
        url: 'data:text/javascript,export const {db,auth,OperationType,handleFirestoreError}=globalThis.ownerFixture',
        shortCircuit: true };
      return next(spec, ctx);
    } });
    const store = await import('../services/firestoreStore.ts');
    ledger = await startEmulatorLedger('form');
    await store.ensureUserProfile({ uid, email: 'form@example.invalid' });
    // VAT is the shop's Settings rate (B-2): 0% for the form sales below.
    await store.updateUserBusinessProfile(uid, { defaultVatRate: 0 });

    await store.createInventoryItem(uid, [], {
      name: 'Form fixture', sku: 'FORM-1', category: 'Hardware', quantity: 20, price: 100, lowStockThreshold: 1,
    });
    const items = await getDocs(query(collection(db, 'items'), where('ownerId', '==', uid)));
    const item = { id: items.docs[0].id, ...items.docs[0].data() };
    const staleState = { items: [item], customers: [], invoices: [], payments: [], invoicePrefix: 'INV-2026' };
    const submit = (session, customerName) => store.createInvoiceAtomic(uid, staleState, {
      customerName,
      items: [{ itemId: item.id, quantity: 1 }],
      vatRate: 0,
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

    assert.notEqual(second.id, first.id, 'the second sale must persist its own invoice');
    assert.notEqual(second.invoiceNumber, first.invoiceNumber, 'the second sale must get its own number');
    assert.equal(second.customerName, 'Second sale');
    assert.deepEqual(
      [sequenceOf(first.invoiceNumber), sequenceOf(second.invoiceNumber)],
      [1001, 1002],
      'sequential sales must consume consecutive numbers'
    );

    // A retry of the second submission still replays only the second invoice.
    const retried = await submit(session, 'Second sale');
    assert.equal(retried.id, second.id, 'a retry must reuse the invoice of its own submission');
    assert.equal(retried.invoiceNumber, second.invoiceNumber);

    // Reopening the form starts a new session with a new id.
    assert.notEqual(openInvoiceForm().requestId, openInvoiceForm().requestId);
    assert.notEqual(openInvoiceForm().requestId, session.requestId);

    const invoices = await getDocs(query(collection(db, 'invoices'), where('ownerId', '==', uid)));
    assert.equal(invoices.size, 2, 'two sales and one retry must persist two invoices');
    const counter = await getDoc(doc(db, 'users', uid, 'counters', 'invoice'));
    assert.equal(counter.data().value, 2, 'the retried sale must not consume a number');

    // The owner moves the shop to 5% in Settings before the Quick Sale.
    await store.updateUserBusinessProfile(uid, { defaultVatRate: 5 });
    // Quick Sale's displayed cash quote cannot be silently replaced with the
    // newer price from inventory. A rejected quote must write nothing.
    const quote = {
      customerName: 'Walk-in cash sale (Quick Sale)',
      items: [{ itemId: item.id, quantity: 2 }],
      vatRate: 5,
      paid: true,
      paymentMethod: 'cash',
      requestId: openInvoiceForm().requestId,
      expectedTotal: 209.99,
    };
    await assert.rejects(store.createInvoiceAtomic(uid, staleState, quote), {
      code: 'shonchoy/quick-sale-total-changed',
    });
    const owned = (group) => query(collection(db, group), where('ownerId', '==', uid));
    assert.equal((await getDocs(owned('invoices'))).size, 2);
    assert.equal((await getDocs(owned('customers'))).size, 2);
    assert.equal((await getDocs(owned('payments'))).size, 0);
    assert.equal((await getDoc(doc(db, 'items', item.id))).data().quantity, 18);
    assert.equal((await getDoc(doc(db, 'users', uid, 'counters', 'invoice'))).data().value, 2);
    const frozenSale = { ...quote, expectedTotal: 210 };
    let recorded;
    await assert.rejects((async () => {
      recorded = await store.createInvoiceAtomic(uid, staleState, frozenSale);
      throw new Error('Simulated lost response after commit.');
    })(), /Simulated lost response/);
    const replayed = await store.createInvoiceAtomic(uid, staleState, frozenSale);
    assert.equal(recorded.id, replayed.id);
    assert.equal(recorded.total, 210);
    assert.equal(recorded.paid, true);
    assert.equal(recorded.customerPhone, undefined);
    assert.equal(recorded.customerEmail, undefined);
    assert.equal((await getDocs(owned('invoices'))).size, 3);
    assert.equal((await getDocs(owned('customers'))).size, 3);
    const receipts = await getDocs(owned('payments'));
    assert.equal(receipts.size, 1);
    const receipt = receipts.docs[0].data();
    assert.equal(receipt.invoiceId, recorded.id);
    assert.equal(receipt.amount, 210);
    assert.equal(receipt.method, 'cash');
    assert.equal(receipt.status, 'completed');
    assert.equal((await getDoc(doc(db, 'items', item.id))).data().quantity, 16);
    assert.equal((await getDoc(doc(db, 'users', uid, 'counters', 'invoice'))).data().value, 3);
  } finally {
    await ledger?.close();
    await terminate(db);
    await deleteApp(app);
    await deleteAdmin(admin);
  }
});
