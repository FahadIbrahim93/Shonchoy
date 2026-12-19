// B-2 browser-rules lockdown (Checkpoint 1 conditions 5 and 6; B2-6) against
// the loopback emulator under firestore.rules. Restored (B7) from the
// unmerged feat/ledger-b2-followups branch (a6feabc) and adapted to main's
// rules: cancel/stock/item retry keys are fully closed to clients, and
// archiveKeys does not exist. rules-deny.integration.mjs stays as it is. Every check is its own subtest
// so a run against the pre-lockdown rules (b77b022) reports exactly which
// checks turn red. Synthetic owners only; server-shaped records are seeded
// with the Admin SDK, as the server ledger writes them.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getFirestore, connectFirestoreEmulator, collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp,
  setDoc, terminate, updateDoc, where,
} from 'firebase/firestore';
import { initializeApp as adminApp, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getFirestore as adminStore, Timestamp } from 'firebase-admin/firestore';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';
const port = Number(host.split(':')[1]);
const admin = adminApp({ projectId }, 'admin-rules-lockdown');
const adminDb = adminStore(admin);
const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 16);
const A = 'locka' + suffix;
const B = 'lockb' + suffix;
const clients = {};
for (const uid of [A, B]) {
  const app = initializeApp({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', port, { mockUserToken: { sub: uid, email_verified: true } });
  clients[uid] = { app, db };
}
after(async () => {
  for (const { app, db } of Object.values(clients)) { await terminate(db); await deleteApp(app); }
  await deleteAdmin(admin);
});
const a = clients[A].db;
const b = clients[B].db;
const denied = (e) => e.code === 'permission-denied';
const now = Timestamp.now();

const LEDGER = ['invoices', 'payments', 'creditNotes', 'stockMovements', 'auditEvents'];
const READABLE_KEYS = ['invoiceKeys', 'paymentKeys'];
const CLOSED_KEYS = ['cancelKeys', 'stockKeys', 'itemKeys'];
const id = (name) => `${name}-${suffix}`;
const itemId = id('item');
const customerId = id('cust');

// Server-shaped records for shop A.
await adminDb.doc(`users/${A}`).set({
  uid: A, email: 'a@example.invalid', displayName: '', role: 'owner', onboardingCompleted: true,
  businessName: 'Lock A', businessType: 'Retail', businessPhone: '', businessEmail: '', businessAddress: '',
  binOrTin: '', invoicePrefix: 'INV-2026', defaultVatRate: 5, bkashNumber: '', nagadNumber: '', invoiceFooterNote: '',
  brandAccent: 'emerald', taxLabel: 'VAT', paymentTermsDays: 0, invoiceTemplateStyle: 'classic',
  showCustomerAddressOnInvoice: true, workspaceScreensEnabled: false, linkedSpreadsheetId: '', driveFolderId: '', createdAt: now, updatedAt: now,
});
await adminDb.doc(`items/${itemId}`).set({
  ownerId: A, name: 'Rice', sku: 'RICE', category: 'General', quantity: 5, price: 100, lowStockThreshold: 1,
  archived: false, createdAt: now, updatedAt: now,
});
await adminDb.doc(`customers/${customerId}`).set({
  ownerId: A, name: 'Buyer', phone: '01700000009', currentAddress: '', addressHistory: [], createdAt: now, updatedAt: now,
});
const invoiceRow = {
  ownerId: A, invoiceNumber: 'INV-2026-1001', customerId, customerName: 'Buyer', customerPhone: '', customerAddress: '',
  items: [{ itemId, name: 'Rice', sku: 'RICE', quantity: 1, price: 100 }], subtotal: 100, vatRate: 0, vat: 0, total: 100,
  paid: false, paymentMethod: '', createdAt: now, updatedAt: now,
};
const rows = {
  invoices: invoiceRow,
  payments: { ownerId: A, invoiceId: id('invoices'), invoiceNumber: 'INV-2026-1001', customerName: 'Buyer', method: 'cash',
    transactionId: 'LOCK-1', amount: 40, status: 'completed', createdAt: now },
  creditNotes: { ownerId: A, number: 'CN-1001', invoiceId: id('invoices'), invoiceNumber: 'INV-2026-1001', customerId,
    customerName: 'Buyer', reason: 'synthetic', lines: [], subtotal: 100, vat: 0, total: 100, collected: 40, refundMethod: 'cash',
    skippedRestock: [], createdAt: now },
  stockMovements: { ownerId: A, itemId, sku: 'RICE', kind: 'opening', from: 0, to: 5, delta: 5, ref: null, seq: 1, prev: null, createdAt: now },
  auditEvents: { ownerId: A, action: 'sale', ref: id('invoices'), summary: { invoiceNumber: 'INV-2026-1001' }, createdAt: now },
};
for (const name of LEDGER) await adminDb.doc(`${name}/${id(name)}`).set(rows[name]);
await adminDb.doc(`users/${A}/counters/invoice`).set({ value: 1, updatedAt: now });
await adminDb.doc(`users/${A}/counters/creditNote`).set({ value: 1, updatedAt: now });
for (const store of [...READABLE_KEYS, ...CLOSED_KEYS]) await adminDb.doc(`users/${A}/${store}/${id(store)}`).set({ marker: true });
await adminDb.doc(`rateLimits/${id('rl')}`).set({ count: 1, windowStart: now });

const check = (name, fn) => test(name, fn);
// Client-SDK copy of a seeded row: Admin Timestamps become client server timestamps.
const clientRow = (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v instanceof Timestamp ? serverTimestamp() : v]));

// ---- Owner reads (condition 5): screens, day-end and export read these.
for (const name of LEDGER) {
  check(`owner reads its own ${name} (get and owner-scoped list)`, async () => {
    assert.equal((await getDoc(doc(a, name, id(name)))).exists(), true);
    assert.equal((await getDocs(query(collection(a, name), where('ownerId', '==', A)))).size, 1);
  });
  check(`another owner cannot get or list ${name}`, async () => {
    await assert.rejects(getDoc(doc(b, name, id(name))), denied);
    await assert.rejects(getDocs(query(collection(b, name), where('ownerId', '==', A))), denied);
    await assert.rejects(getDocs(collection(b, name)), denied);
  });
}
check('owner reads its own counters and retry keys; another owner cannot', async () => {
  assert.equal((await getDoc(doc(a, 'users', A, 'counters', 'creditNote'))).data().value, 1);
  assert.equal((await getDoc(doc(a, 'users', A, 'counters', 'invoice'))).data().value, 1);
  for (const store of READABLE_KEYS) assert.equal((await getDoc(doc(a, 'users', A, store, id(store)))).exists(), true, store);
  await assert.rejects(getDoc(doc(b, 'users', A, 'counters', 'creditNote')), denied);
  for (const store of READABLE_KEYS) await assert.rejects(getDoc(doc(b, 'users', A, store, id(store))), denied);
  for (const store of CLOSED_KEYS) {
    await assert.rejects(getDoc(doc(a, 'users', A, store, id(store))), denied, `${store} is closed even to its owner`);
  }
  await assert.rejects(getDocs(collection(a, 'users', A, 'counters')), denied, 'listing is not needed and stays closed');
});

// ---- No client writes to ledger records (condition 6, B2-6).
for (const name of LEDGER) {
  check(`owner cannot create, update or delete ${name}`, async () => {
    await assert.rejects(setDoc(doc(a, name, id(name) + '-new'), clientRow(rows[name])), denied);
    await assert.rejects(updateDoc(doc(a, name, id(name)), { ownerId: A }), denied);
    await assert.rejects(deleteDoc(doc(a, name, id(name))), denied);
  });
}
check('owner cannot delete an unpaid invoice (#32 path) or mark it paid', async () => {
  await assert.rejects(deleteDoc(doc(a, 'invoices', id('invoices'))), denied);
  await assert.rejects(updateDoc(doc(a, 'invoices', id('invoices')), { paid: true, paymentMethod: 'cash', updatedAt: serverTimestamp() }), denied);
  await assert.rejects(updateDoc(doc(a, 'invoices', id('invoices')), { cancelled: true, updatedAt: serverTimestamp() }), denied);
});
check('owner cannot write its counters or any retry key', async () => {
  for (const counter of ['invoice', 'creditNote']) {
    await assert.rejects(setDoc(doc(a, 'users', A, 'counters', counter), { value: 9, updatedAt: serverTimestamp() }), denied);
    await assert.rejects(deleteDoc(doc(a, 'users', A, 'counters', counter)), denied);
  }
  for (const store of [...READABLE_KEYS, ...CLOSED_KEYS]) {
    await assert.rejects(setDoc(doc(a, 'users', A, store, id(store) + '-new'), { invoiceId: 'x' }), denied, store);
    await assert.rejects(deleteDoc(doc(a, 'users', A, store, id(store))), denied, store);
    await assert.rejects(updateDoc(doc(a, 'users', A, store, id(store)), { marker: false }), denied, store);
  }
});
check('no client access to rateLimits', async () => {
  await assert.rejects(getDoc(doc(a, 'rateLimits', id('rl'))), denied);
  await assert.rejects(setDoc(doc(a, 'rateLimits', id('rl') + '-new'), { count: 0 }), denied);
  await assert.rejects(deleteDoc(doc(a, 'rateLimits', id('rl'))), denied);
});

// ---- Items: catalog edits only; quantity, archive and movement fields are server-only.
check('owner edits an item\'s name, category, price and alert threshold', async () => {
  await updateDoc(doc(a, 'items', itemId), { name: 'Rice 5kg', category: 'Grocery', price: 120, lowStockThreshold: 2, updatedAt: serverTimestamp() });
  const row = (await getDoc(doc(a, 'items', itemId))).data();
  assert.deepEqual([row.name, row.category, row.price, row.lowStockThreshold, row.quantity], ['Rice 5kg', 'Grocery', 120, 2, 5]);
});
for (const [field, value] of [['quantity', 99], ['archived', true], ['archivedAt', 'x'], ['lastMovementId', 'forged'], ['movementSeq', 7]]) {
  check(`owner cannot change an item's ${field}`, async () => {
    await assert.rejects(updateDoc(doc(a, 'items', itemId), { [field]: field === 'archivedAt' ? serverTimestamp() : value, updatedAt: serverTimestamp() }), denied);
  });
}
check('owner cannot create or delete an item (server creates; archive instead)', async () => {
  await assert.rejects(setDoc(doc(a, 'items', id('item-new')), {
    ownerId: A, name: 'Direct', sku: 'DIRECT', category: 'General', quantity: 1, price: 1, lowStockThreshold: 1,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }), denied);
  await assert.rejects(deleteDoc(doc(a, 'items', itemId)), denied);
  await assert.rejects(updateDoc(doc(b, 'items', itemId), { name: 'Cross', updatedAt: serverTimestamp() }), denied);
});

// ---- Customers: create and edit kept; archive is server-only; delete denied.
check('owner creates and edits a customer; cannot set archived or delete', async () => {
  const fresh = id('cust-new');
  await setDoc(doc(a, 'customers', fresh), {
    ownerId: A, name: 'New buyer', phone: '01700000010', currentAddress: '', addressHistory: [],
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  // Not asserted here: on main 82c0ac3 a client CAN create a customer with
  // archived: true (the lockdown expectation was denial). Draft B6
  // (fix/forbid-archived-customer-create) closes it and carries that check.
  await assert.rejects(updateDoc(doc(a, 'customers', customerId), { archived: true, updatedAt: serverTimestamp() }), denied);
  await assert.rejects(deleteDoc(doc(a, 'customers', customerId)), denied);
  await assert.rejects(deleteDoc(doc(a, 'customers', fresh)), denied);
});

// ---- Settings: the VAT rate the server charges is the owner's to change.
check('owner changes the shop VAT rate in Settings (the profile stays browser-editable)', async () => {
  await updateDoc(doc(a, 'users', A), { defaultVatRate: 7.5, updatedAt: serverTimestamp() });
  assert.equal((await getDoc(doc(a, 'users', A))).data().defaultVatRate, 7.5);
  await assert.rejects(updateDoc(doc(b, 'users', A), { defaultVatRate: 0, updatedAt: serverTimestamp() }), denied);
});
