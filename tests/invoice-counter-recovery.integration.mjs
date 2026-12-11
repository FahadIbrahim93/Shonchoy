import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeApp, deleteApp } from 'firebase/app';
import { Timestamp } from 'firebase-admin/firestore';
import {
  getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs, setDoc,
  serverTimestamp, terminate,
} from 'firebase/firestore';
import { restoreLedger } from '../server/restoreLedger.ts';
import { createAdminLedger, seedOwnerProfile, seedItem } from './admin-ledger-harness.mjs';

// Synthetic, emulator-only coverage for the per-shop invoice counter: seeding a
// ledger that predates the counter, restore interplay and owner isolation.
const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';
const port = Number(host.split(':')[1]);

const sequenceOf = (invoiceNumber) => {
  const match = /(\d+)$/.exec(invoiceNumber || '');
  return match ? Number(match[1]) : Number.NaN;
};

const admin = createAdminLedger('counter-recovery');
const adminDb = admin.db;
const clients = [];

function client(uid) {
  const app = initializeApp({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', port, { mockUserToken: { sub: uid, email_verified: true } });
  clients.push({ app, db });
  return db;
}

async function owner(prefix) {
  const uid = prefix + crypto.randomUUID().replaceAll('-', '');
  const db = client(uid);
  await seedOwnerProfile(adminDb, uid);
  const item = await seedItem(adminDb, uid, {
    name: 'Counter fixture', sku: 'CNT-1', category: 'Hardware', quantity: 50, price: 100, lowStockThreshold: 1,
  });
  // Each sale is for a different customer: a repeated name without a phone
  // now asks the owner to choose instead of merging customers.
  let buyer = 0;
  const sell = () => admin.store.createSale(uid, {
    requestId: crypto.randomUUID(),
    customerName: `Counter fixture ${++buyer}`,
    items: [{ itemId: item.id, quantity: 1 }],
    paid: false,
  });
  const counter = async () => (await adminDb.doc(`users/${uid}/counters/invoice`).get()).get('value');
  const numbers = async () => (await adminDb.collection('invoices').where('ownerId', '==', uid).get())
    .docs.map((d) => sequenceOf(d.get('invoiceNumber'))).sort((x, y) => x - y);
  return { uid, db, item, sell, counter, numbers };
}

// A ledger written before the counter existed: invoices only, no counter doc.
async function legacyLedger(shop, count) {
  const batch = adminDb.batch();
  for (let n = 1; n <= count; n++) {
    batch.create(adminDb.doc(`invoices/legacy-${shop.uid}-${n}`), {
      ownerId: shop.uid, invoiceNumber: `INV-2026-${1000 + n}`, customerId: 'cust-legacy', customerName: 'Legacy',
      customerPhone: '', customerAddress: '', items: [{ itemId: shop.item.id, name: 'Counter fixture', sku: 'CNT-1', quantity: 1, price: 100 }],
      subtotal: 100, vatRate: 0, vat: 0, total: 100, paid: false, paymentMethod: '',
      createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    });
  }
  await batch.commit();
}

function backup(uid, count) {
  const date = '2026-12-03T10:00:00.000Z';
  const itemId = 'ri' + uid, customerId = 'rc' + uid;
  return {
    businessProfile: { uid }, exportedAt: date,
    items: [{ id: itemId, name: 'Rice', sku: 'R', category: 'Grocery', quantity: 5, price: 250, lowStockThreshold: 1, updatedAt: date }],
    customers: [{ id: customerId, name: 'Fixture', phone: '', currentAddress: '', addressHistory: [], createdAt: date, updatedAt: date }],
    invoices: Array.from({ length: count }, (_, i) => ({
      id: `rv${i + 1}${uid}`, invoiceNumber: `INV-2026-${1001 + i}`, customerId, customerName: 'Fixture',
      items: [{ itemId, name: 'Rice', sku: 'R', quantity: 1, price: 250 }], subtotal: 250, vatRate: 0, vat: 0, total: 250,
      paid: false, createdAt: date,
    })),
    payments: [],
  };
}

test.after(async () => {
  for (const { app, db } of clients) { await terminate(db); await deleteApp(app); }
  await admin.dispose();
});

test('a ledger holding 1001-1003 with no counter and an empty snapshot mints 1004', async () => {
  const shop = await owner('seed');
  await legacyLedger(shop, 3);
  assert.equal((await adminDb.doc(`users/${shop.uid}/counters/invoice`).get()).exists, false);
  const sale = await shop.sell();
  assert.equal(sale.invoiceNumber, 'INV-2026-1004');
  assert.equal(await shop.counter(), 4);
  assert.deepEqual(await shop.numbers(), [1001, 1002, 1003, 1004]);
});

test('concurrent first sales on a ledger that predates the counter do not collide', async () => {
  const shop = await owner('race');
  await legacyLedger(shop, 3);
  const sales = await Promise.all([shop.sell(), shop.sell(), shop.sell()]);
  assert.deepEqual(sales.map((s) => sequenceOf(s.invoiceNumber)).sort((x, y) => x - y), [1004, 1005, 1006]);
  assert.equal(await shop.counter(), 6);
  assert.deepEqual(await shop.numbers(), [1001, 1002, 1003, 1004, 1005, 1006]);
});

test('a counter behind the ledger skips numbers that already exist', async () => {
  const shop = await owner('lag');
  await legacyLedger(shop, 3);
  await adminDb.doc(`users/${shop.uid}/counters/invoice`).create({ value: 1, updatedAt: Timestamp.now() });
  const sale = await shop.sell();
  assert.equal(sale.invoiceNumber, 'INV-2026-1004');
  assert.equal(await shop.counter(), 4);
});

test('restore of INV-2026-1001..1003 continues at 1004 and a repeat restore is a no-op', async () => {
  const shop = await owner('restore');
  // The fixture item from owner() would make the ledger non-empty; remove it.
  await adminDb.doc(`items/${shop.item.id}`).delete();
  const raw = backup(shop.uid, 3);
  assert.deepEqual(await restoreLedger(adminDb, shop.uid, raw), { restored: true });
  assert.equal(await shop.counter(), 3);
  const restores = async () => (await adminDb.collection(`users/${shop.uid}/restores`).get()).size;
  assert.equal(await restores(), 1);
  assert.deepEqual(await restoreLedger(adminDb, shop.uid, raw), { restored: false });
  assert.equal(await restores(), 1);
  assert.equal(await shop.counter(), 3);
  assert.deepEqual(await shop.numbers(), [1001, 1002, 1003]);

  const itemId = 'ri' + shop.uid;
  const sale = await admin.store.createSale(shop.uid, {
    requestId: crypto.randomUUID(),
    customerName: 'Post-restore buyer',
    items: [{ itemId, quantity: 1 }],
    paid: false,
  });
  assert.equal(sale.invoiceNumber, 'INV-2026-1004');
  assert.equal(await shop.counter(), 4);
});

test('restore succeeds when only a leftover counter remains and never moves it backwards', async () => {
  for (const [leftover, expected] of [[7, 7], [1, 2]]) {
    const shop = await owner('leftover');
    await adminDb.doc(`items/${shop.item.id}`).delete();
    // A deleted ledger keeps its counter: clients may not delete it.
    await adminDb.doc(`users/${shop.uid}/counters/invoice`).create({ value: leftover, updatedAt: Timestamp.now() });
    const raw = backup(shop.uid, 2);
    assert.deepEqual(await restoreLedger(adminDb, shop.uid, raw), { restored: true });
    assert.equal(await shop.counter(), expected);
    assert.deepEqual(await restoreLedger(adminDb, shop.uid, raw), { restored: false });
    assert.equal(await shop.counter(), expected);
  }
});

test('owner B cannot read or write owner A counters or invoice keys', async () => {
  const a = await owner('ownera');
  const created = await admin.store.createSale(a.uid, {
    requestId: 'synthetic-request-1',
    customerName: 'Keyed',
    items: [{ itemId: a.item.id, quantity: 1 }],
    paid: false,
  });
  const keys = await adminDb.collection(`users/${a.uid}/invoiceKeys`).get();
  assert.equal(keys.size, 1);
  const keyId = keys.docs[0].id;
  assert.equal(keys.docs[0].get('invoiceId'), created.invoiceId);

  const bUid = 'ownerb' + crypto.randomUUID().replaceAll('-', '');
  const b = client(bUid);
  const denied = (e) => e.code === 'permission-denied';
  await assert.rejects(getDoc(doc(b, 'users', a.uid, 'counters', 'invoice')), denied);
  await assert.rejects(getDoc(doc(b, 'users', a.uid, 'invoiceKeys', keyId)), denied);
  await assert.rejects(getDocs(collection(b, 'users', a.uid, 'counters')), denied);
  await assert.rejects(getDocs(collection(b, 'users', a.uid, 'invoiceKeys')), denied);
  await assert.rejects(setDoc(doc(b, 'users', a.uid, 'counters', 'invoice'), { value: 2, updatedAt: serverTimestamp() }), denied);
  await assert.rejects(setDoc(doc(b, 'users', a.uid, 'invoiceKeys', 'k' + bUid), { invoiceId: created.invoiceId }), denied);
  await assert.rejects(setDoc(doc(b, 'users', a.uid, 'invoiceKeys', keyId), { invoiceId: created.invoiceId }), denied);
  assert.equal(await a.counter(), 1);

  // The owner cannot rewind its own counter either.
  await assert.rejects(setDoc(doc(a.db, 'users', a.uid, 'counters', 'invoice'), { value: 1, updatedAt: serverTimestamp() }), denied);
  await assert.rejects(setDoc(doc(a.db, 'users', a.uid, 'counters', 'invoice'), { value: 0, updatedAt: serverTimestamp() }), denied);
  assert.equal(await a.counter(), 1);
});


test('a stale invoice counter jumps beyond the highest ledger number even when gaps exist', async () => {
  const shop = await owner('sparse');
  const batch = adminDb.batch();
  for (const number of [1001, 1003]) {
    batch.create(adminDb.doc(`invoices/sparse-${shop.uid}-${number}`), {
      ownerId: shop.uid,
      invoiceNumber: `INV-2026-${number}`,
      customerId: 'cust-legacy',
      customerName: 'Legacy',
      customerPhone: '',
      customerAddress: '',
      items: [{ itemId: shop.item.id, name: 'Counter fixture', sku: 'CNT-1', quantity: 1, price: 100 }],
      subtotal: 100,
      vatRate: 0,
      vat: 0,
      total: 100,
      paid: false,
      paymentMethod: '',
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
  }
  await batch.commit();
  await adminDb.doc(`users/${shop.uid}/counters/invoice`).create({
    value: 1,
    updatedAt: Timestamp.now(),
  });

  const sale = await shop.sell();
  assert.equal(sale.invoiceNumber, 'INV-2026-1004');
  assert.equal(await shop.counter(), 4);
});
