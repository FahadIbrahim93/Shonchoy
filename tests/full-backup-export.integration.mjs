// B1: full backup export and refusal of truncated backups, against a disposable
// loopback Firestore emulator under firestore.rules. Synthetic records only.
process.env.TZ = 'Asia/Dhaka';
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { initializeApp } from 'firebase/app';
import {
  getFirestore, connectFirestoreEmulator, terminate,
} from 'firebase/firestore';
import { Timestamp } from 'firebase-admin/firestore';
import { restoreLedger, RestoreConflict } from '../server/restoreLedger.ts';
import { createAdminLedger, seedOwnerProfile } from './admin-ledger-harness.mjs';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const port = Number(host.split(':')[1]);
const rand = () => crypto.randomUUID().replaceAll('-', '').slice(0, 20);
const INVOICE_COUNT = 450;

globalThis.b1Sessions = {};
registerHooks({ resolve(spec, ctx, next) {
  const owner = /(?:firestoreStore|backupExport)\.ts\?session=([\w-]+)$/.exec(ctx.parentURL || '');
  if (spec === './firebase' && owner) return {
    url: 'data:text/javascript,' + encodeURIComponent(
      `export const {db,auth,OperationType,handleFirestoreError}=globalThis.b1Sessions[${JSON.stringify(owner[1])}];`),
    shortCircuit: true };
  return next(spec, ctx);
} });

async function clientFor(project, uid) {
  const name = `b1-${rand()}`;
  const app = initializeApp({ projectId: project, apiKey: 'demo', appId: 'demo' }, name);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', port, { mockUserToken: { sub: uid, email: `${uid}@shonchoy.test`, email_verified: true } });
  globalThis.b1Sessions[name] = { db, auth: {}, OperationType: {}, handleFirestoreError(e) { throw e; } };
  return { name, db };
}

async function seedShop(db, uid) {
  await seedOwnerProfile(db, uid);
  const base = Date.UTC(2026, 0, 1);
  const item = db.collection('items').doc();
  const customer = db.collection('customers').doc();
  let batch = db.batch();
  batch.set(item, { ownerId: uid, name: 'Synthetic rice', sku: 'B1-RICE', category: 'Synthetic', quantity: 100000,
    price: 100, lowStockThreshold: 1, archived: false, createdAt: Timestamp.fromMillis(base), updatedAt: Timestamp.fromMillis(base) });
  batch.set(customer, { ownerId: uid, name: 'Synthetic buyer', phone: '', currentAddress: '', addressHistory: [],
    archived: false, createdAt: Timestamp.fromMillis(base), updatedAt: Timestamp.fromMillis(base) });
  for (let i = 0; i < INVOICE_COUNT; i++) {
    const createdAt = Timestamp.fromMillis(base + (i + 1) * 60_000);
    batch.set(db.collection('invoices').doc(`b1-inv-${String(i).padStart(4, '0')}`), {
      ownerId: uid, invoiceNumber: `INV-2026-${1001 + i}`, customerId: customer.id, customerName: 'Synthetic buyer',
      customerPhone: '', customerAddress: '',
      items: [{ itemId: item.id, name: 'Synthetic rice', sku: 'B1-RICE', quantity: 1, price: 100 }],
      subtotal: 100, vatRate: 0, vat: 0, total: 100, paid: true, amountPaid: 100, paymentMethod: 'cash',
      cancelled: false, createdAt, updatedAt: createdAt,
    });
  }
  await batch.commit();
  await db.doc(`users/${uid}/counters/invoice`).set({ value: INVOICE_COUNT, updatedAt: Timestamp.fromMillis(base) });
}

async function ownerCounts(db, uid) {
  const out = {};
  for (const name of ['items', 'customers', 'invoices', 'payments', 'creditNotes', 'stockMovements']) {
    out[name] = (await db.collection(name).where('ownerId', '==', uid).get()).size;
  }
  return out;
}

async function emptyDestination(sourceHost, uid) {
  const project = 'demo-b1-' + rand().slice(0, 10);
  const rules = await fetch(`http://${sourceHost}/emulator/v1/projects/demo-shonchoy:securityRules`).then((r) => r.json());
  const put = await fetch(`http://${sourceHost}/emulator/v1/projects/${project}:securityRules`, {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rules: rules.rules ?? rules }),
  });
  assert.equal(put.status, 200);
  const admin = createAdminLedger('b1-dest', { projectId: project });
  await seedOwnerProfile(admin.db, uid);
  return { project, admin };
}

test('B1: full export of >400 invoices restores; the truncated window export is refused with no writes', async () => {
  const uid = 'b1owner' + rand();
  const source = createAdminLedger('b1-source');
  await seedShop(source.db, uid);
  const client = await clientFor('demo-shonchoy', uid);

  // The old Account export: built from the live listener window.
  const store = await import(`../services/firestoreStore.ts?session=${client.name}`);
  const windowState = await new Promise((resolve, reject) => {
    const state = {};
    const stop = store.subscribeOwnerStore(uid, {
      onProfile: (v) => { state.profile = v; done(); }, onItems: (v) => { state.items = v; done(); },
      onCustomers: (v) => { state.customers = v; done(); }, onInvoices: (v) => { state.invoices = v; done(); },
      onPayments: (v) => { state.payments = v; done(); }, onCreditNotes: (v) => { state.creditNotes = v; done(); },
      onError: (e) => { stop(); reject(e); },
    });
    let timer;
    function done() {
      if (!['profile', 'items', 'customers', 'invoices', 'payments', 'creditNotes'].every((k) => state[k])) return;
      clearTimeout(timer);
      timer = setTimeout(() => { stop(); resolve(state); }, 1000);
    }
  });
  assert.ok(windowState.invoices.length < INVOICE_COUNT, 'the listener window must be truncated for this fixture');
  const truncated = JSON.parse(JSON.stringify({
    version: 2, exportedAt: new Date().toISOString(), businessProfile: windowState.profile,
    summary: {
      itemsCount: windowState.items.length, customersCount: windowState.customers.length,
      invoicesCount: windowState.invoices.length, paymentsCount: windowState.payments.length,
      creditNotesCount: windowState.creditNotes.length,
    },
    items: windowState.items, customers: windowState.customers, invoices: windowState.invoices,
    payments: windowState.payments, creditNotes: windowState.creditNotes,
  }));
  assert.equal(truncated.summary.invoicesCount, truncated.invoices.length, 'truncated summary matches truncated rows');

  // The new export reads the whole ledger.
  const exporter = await import(`../services/backupExport.ts?session=${client.name}`);
  const full = JSON.parse(JSON.stringify(await exporter.buildFullBackup(uid, windowState.profile)));
  assert.equal(full.version, 3);
  assert.equal(full.complete, true);
  assert.equal(full.invoices.length, INVOICE_COUNT);
  assert.deepEqual(full.summary, {
    itemsCount: 1, customersCount: 1, invoicesCount: INVOICE_COUNT, paymentsCount: 0, creditNotesCount: 0,
  });
  assert.equal(full.businessProfile.uid, uid);

  // Full export restores into an empty shop.
  const destFull = await emptyDestination(host, uid);
  assert.deepEqual(await restoreLedger(destFull.admin.db, uid, full), { restored: true });
  const restored = await ownerCounts(destFull.admin.db, uid);
  assert.equal(restored.invoices, INVOICE_COUNT);
  assert.equal(restored.items, 1);
  assert.equal(restored.customers, 1);
  const restoredNumbers = (await destFull.admin.db.collection('invoices').where('ownerId', '==', uid).get())
    .docs.map((d) => d.get('invoiceNumber')).sort();
  assert.deepEqual(restoredNumbers, full.invoices.map((i) => i.invoiceNumber).sort());

  // Truncated window export is refused, and nothing is written.
  const destTrunc = await emptyDestination(host, uid);
  const before = await ownerCounts(destTrunc.admin.db, uid);
  await assert.rejects(
    restoreLedger(destTrunc.admin.db, uid, truncated),
    (error) => error instanceof RestoreConflict && /may be missing older records/.test(error.message)
  );
  assert.deepEqual(await ownerCounts(destTrunc.admin.db, uid), before);
  assert.equal((await ownerCounts(destTrunc.admin.db, uid)).invoices, 0);

  // A full export cut down to the window, keeping its true counts, is refused too.
  const cut = { ...full, invoices: full.invoices.slice(0, 400) };
  await assert.rejects(restoreLedger(destTrunc.admin.db, uid, cut), /incomplete/);
  assert.equal((await ownerCounts(destTrunc.admin.db, uid)).invoices, 0);

  console.log('B1 evidence', JSON.stringify({ invoices: INVOICE_COUNT, windowInvoices: truncated.invoices.length,
    fullExportInvoices: full.invoices.length, restored }));
  await terminate(client.db);
  await source.dispose();
  await destFull.admin.dispose();
  await destTrunc.admin.dispose();
});
