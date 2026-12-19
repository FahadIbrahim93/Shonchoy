// Red checks for B-2 Admin-only ledger writes under firestore.rules.
// Synthetic owners only; no hosted project.
import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getFirestore,
  connectFirestoreEmulator,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  terminate,
} from 'firebase/firestore';
import { createAdminLedger, seedItem, seedOwnerProfile } from './admin-ledger-harness.mjs';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';
const denied = (error) => error?.code === 'permission-denied';

test('clients cannot write credit notes, movements, audit events, or Admin key docs', async () => {
  const uid = 'deny' + crypto.randomUUID().replace(/-/g, '');
  const app = initializeApp({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', Number(host.split(':')[1]), {
    mockUserToken: { sub: uid, email_verified: true },
  });
  try {
    await assert.rejects(
      setDoc(doc(db, 'creditNotes', 'cn-client'), {
        ownerId: uid,
        number: 'CN-2026-100001',
        invoiceId: 'inv-x',
        invoiceNumber: 'INV-2026-1001',
        customerName: 'Synthetic',
        total: 10,
        collected: 0,
        createdAt: serverTimestamp(),
      }),
      denied
    );
    await assert.rejects(
      setDoc(doc(db, 'stockMovements', 'mov-client'), {
        ownerId: uid,
        itemId: 'itm-x',
        kind: 'opening',
        from: 0,
        to: 1,
        delta: 1,
        createdAt: serverTimestamp(),
      }),
      denied
    );
    await assert.rejects(
      setDoc(doc(db, 'auditEvents', 'aud-client'), {
        ownerId: uid,
        action: 'sale',
        ref: 'inv-x',
        summary: 'client forge',
        createdAt: serverTimestamp(),
      }),
      denied
    );
    await assert.rejects(
      setDoc(doc(db, 'users', uid, 'cancelKeys', 'k1'), { invoiceId: 'inv-x' }),
      denied
    );
    await assert.rejects(
      setDoc(doc(db, 'users', uid, 'stockKeys', 'k1'), { itemId: 'itm-x' }),
      denied
    );
    await assert.rejects(
      setDoc(doc(db, 'users', uid, 'itemKeys', 'k1'), { itemId: 'itm-x' }),
      denied
    );
    await assert.rejects(
      setDoc(doc(db, 'users', uid, 'rateLimits', 'sale'), { count: 1 }),
      denied
    );
    await assert.rejects(
      setDoc(doc(db, 'users', uid, 'paymentKeys', 'k1'), {
        invoiceId: 'inv-x',
        method: 'cash',
        amount: 1,
        paymentId: 'pay-x',
      }),
      denied
    );
    await assert.rejects(
      setDoc(doc(db, 'users', uid, 'counters', 'invoice'), {
        value: 1,
        updatedAt: serverTimestamp(),
      }),
      denied
    );
    await assert.rejects(
      setDoc(doc(db, 'users', uid, 'invoiceKeys', 'k1'), { invoiceId: 'inv-x' }),
      denied
    );
  } finally {
    await terminate(db);
    await deleteApp(app);
  }
});

test('clients cannot create or mutate money docs; item quantity is immutable', async () => {
  const uid = 'lock' + crypto.randomUUID().replace(/-/g, '');
  const app = initializeApp({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', Number(host.split(':')[1]), {
    mockUserToken: { sub: uid, email_verified: true },
  });
  const admin = createAdminLedger('rules-deny');
  try {
    await seedOwnerProfile(admin.db, uid);
    const item = await seedItem(admin.db, uid, {
      name: 'Lock rice',
      sku: 'LOCK',
      quantity: 5,
      price: 100,
    });
    const sale = await admin.store.createSale(uid, {
      requestId: crypto.randomUUID(),
      customerName: 'Lock customer',
      customerPhone: '01700000999',
      items: [{ itemId: item.id, quantity: 1 }],
      paid: false,
    });

    await assert.rejects(
      setDoc(doc(db, 'items', 'itm-client'), {
        ownerId: uid,
        name: 'Forged',
        sku: 'FORGE',
        category: 'Synthetic',
        quantity: 9,
        price: 1,
        lowStockThreshold: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      denied
    );
    await assert.rejects(
      updateDoc(doc(db, 'items', item.id), {
        quantity: 99,
        updatedAt: serverTimestamp(),
      }),
      denied
    );
    await assert.rejects(deleteDoc(doc(db, 'items', item.id)), denied);

    await assert.rejects(
      setDoc(doc(db, 'invoices', 'inv-client'), {
        ownerId: uid,
        invoiceNumber: 'INV-2026-1999',
        customerId: 'cust-x',
        customerName: 'Synthetic',
        customerPhone: '',
        customerAddress: '',
        items: [{ itemId: item.id, name: 'X', sku: 'X', quantity: 1, price: 10 }],
        subtotal: 10,
        vatRate: 0,
        vat: 0,
        total: 10,
        paid: false,
        paymentMethod: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      denied
    );
    await assert.rejects(
      updateDoc(doc(db, 'invoices', sale.invoiceId), {
        amountPaid: 1,
        lastPaymentId: 'pay-x',
        updatedAt: serverTimestamp(),
      }),
      denied
    );
    await assert.rejects(deleteDoc(doc(db, 'invoices', sale.invoiceId)), denied);

    await assert.rejects(
      setDoc(doc(db, 'payments', 'pay-client'), {
        ownerId: uid,
        invoiceId: sale.invoiceId,
        invoiceNumber: 'INV-2026-1001',
        customerName: 'Lock customer',
        method: 'cash',
        transactionId: 'TXN-FORGE',
        amount: 1,
        status: 'completed',
        createdAt: serverTimestamp(),
      }),
      denied
    );

    const customers = await admin.db.collection('customers').where('ownerId', '==', uid).get();
    const customerId = customers.docs[0]?.id;
    assert.ok(customerId, 'sale should create a customer');
    await assert.rejects(deleteDoc(doc(db, 'customers', customerId)), denied);
  } finally {
    await terminate(db);
    await deleteApp(app);
    await admin.dispose();
  }
});

// B6: a client may create a live customer, but cannot create one already archived.
test('customer create with archived or archivedAt is denied; normal create succeeds', async () => {
  const uid = 'arch' + crypto.randomUUID().replace(/-/g, '');
  const app = initializeApp({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', Number(host.split(':')[1]), {
    mockUserToken: { sub: uid, email_verified: true },
  });
  const customer = (name) => ({
    ownerId: uid,
    name,
    phone: '01700000123',
    email: '',
    currentAddress: 'Synthetic address',
    addressHistory: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'customers', 'cust-live'), customer('Live customer'));

    await assert.rejects(
      setDoc(doc(db, 'customers', 'cust-archived-true'), {
        ...customer('Archived on create'),
        archived: true,
      }),
      denied
    );
    await assert.rejects(
      setDoc(doc(db, 'customers', 'cust-archived-false'), {
        ...customer('Archived flag false on create'),
        archived: false,
      }),
      denied
    );
    await assert.rejects(
      setDoc(doc(db, 'customers', 'cust-archived-at'), {
        ...customer('ArchivedAt on create'),
        archivedAt: serverTimestamp(),
      }),
      denied
    );
    await assert.rejects(
      setDoc(doc(db, 'customers', 'cust-archived-both'), {
        ...customer('Archived and archivedAt on create'),
        archived: true,
        archivedAt: serverTimestamp(),
      }),
      denied
    );

    // Update-to-archive stays closed for clients, as before this change.
    await assert.rejects(
      updateDoc(doc(db, 'customers', 'cust-live'), {
        archived: true,
        updatedAt: serverTimestamp(),
      }),
      denied
    );
  } finally {
    await terminate(db);
    await deleteApp(app);
  }
});
