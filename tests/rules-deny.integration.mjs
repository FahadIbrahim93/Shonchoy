// Red checks for B-2 Admin-only collections under firestore.rules.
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
  } finally {
    await terminate(db);
    await deleteApp(app);
  }
});

test('clients cannot delete invoices even when unpaid', async () => {
  const uid = 'del' + crypto.randomUUID().replace(/-/g, '');
  const app = initializeApp({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', Number(host.split(':')[1]), {
    mockUserToken: { sub: uid, email_verified: true },
  });
  try {
    // Seed via Admin outside this process is heavy; instead create through the
    // still-allowed client invoice path, then assert delete is denied.
    const { initializeApp: initAdmin, deleteApp: deleteAdmin, getApps } = await import(
      'firebase-admin/app'
    );
    const { getFirestore: getAdminFirestore } = await import('firebase-admin/firestore');
    const adminName = `deny-admin-${uid}`;
    if (!getApps().some((a) => a.name === adminName)) {
      initAdmin({ projectId }, adminName);
    }
    const adminDb = getAdminFirestore(getApps().find((a) => a.name === adminName));
    const invoiceId = `inv-${uid}`;
    await adminDb.doc(`invoices/${invoiceId}`).set({
      ownerId: uid,
      invoiceNumber: 'INV-2026-1999',
      customerId: `cust-${uid}`,
      customerName: 'Synthetic',
      customerPhone: '',
      customerAddress: '',
      items: [{ itemId: 'itm-x', name: 'X', sku: 'X', quantity: 1, price: 10 }],
      subtotal: 10,
      vatRate: 0,
      vat: 0,
      total: 10,
      paid: false,
      paymentMethod: '',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await assert.rejects(deleteDoc(doc(db, 'invoices', invoiceId)), denied);
    await assert.rejects(
      updateDoc(doc(db, 'invoices', invoiceId), { cancelled: true }),
      denied
    );
    await deleteAdmin(getApps().find((a) => a.name === adminName));
  } finally {
    await terminate(db);
    await deleteApp(app);
  }
});
