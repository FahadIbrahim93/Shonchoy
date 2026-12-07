// B2-9: the v2 export (services/backupExport.ts, as the Account screen builds
// it from the owner's subscribed state) restores into an empty ledger and
// reconciles; a repeat restore is a no-op; a v1 export still restores; another
// owner is refused. Restore restarts stock history at an `opening` movement
// per item and records a `restore` audit event. Synthetic shops only.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { registerHooks } from 'node:module';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore, connectFirestoreEmulator, terminate } from 'firebase/firestore';
import { initializeApp as adminApp, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getFirestore as adminStore } from 'firebase-admin/firestore';
import { restoreLedger } from '../server/restoreLedger.ts';
import { checkShop, checkBackup } from '../scripts/check-invariants.ts';
import { requestKey } from '../server/ledger/shared.ts';
import { buildBackupExport } from '../services/backupExport.ts';
import { startEmulatorLedger } from './emulator-ledger.mjs';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';
const port = Number(host.split(':')[1]);
const rand = () => crypto.randomUUID().replaceAll('-', '').slice(0, 16);

globalThis.exportSessions = {};
registerHooks({ resolve(spec, ctx, next) {
  const session = /firestoreStore\.ts\?session=([\w-]+)$/.exec(ctx.parentURL || '');
  if (spec === './firebase' && session) return {
    url: 'data:text/javascript,' + encodeURIComponent(
      `export const {db,auth,OperationType,handleFirestoreError}=globalThis.exportSessions[${JSON.stringify(session[1])}];`),
    shortCircuit: true };
  return next(spec, ctx);
} });

const cleanup = [];
after(async () => { for (const fn of cleanup.reverse()) await fn(); });

async function project(name) {
  const id = name === 'source' ? projectId : `demo-${name}-${rand().slice(0, 8)}`;
  if (id !== projectId) {
    const rules = await fetch(`http://${host}/emulator/v1/projects/${projectId}:securityRules`).then((r) => r.json());
    const put = await fetch(`http://${host}/emulator/v1/projects/${id}:securityRules`, {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rules: rules.rules ?? rules }),
    });
    assert.equal(put.status, 200, 'the destination must run under firestore.rules');
  }
  const admin = adminApp({ projectId: id }, `export-${name}-${rand()}`);
  cleanup.push(() => deleteAdmin(admin));
  const ledger = await startEmulatorLedger(name, id);
  cleanup.push(() => ledger.close());
  return { id, db: adminStore(admin), ledger };
}

async function session(proj, uid) {
  const name = `s-${rand()}`;
  const app = initializeApp({ projectId: proj.id, apiKey: 'demo', appId: 'demo' }, name);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', port, { mockUserToken: { sub: uid, email_verified: true } });
  cleanup.push(async () => { await terminate(db); await deleteApp(app); });
  globalThis.exportSessions[name] = { db, auth: {}, OperationType: {}, handleFirestoreError(e) { throw e; } };
  const store = await import(`../services/firestoreStore.ts?session=${name}`);
  proj.ledger.bind();
  await store.ensureUserProfile({ uid, email: `${uid}@example.invalid` });
  await store.updateUserBusinessProfile(uid, { defaultVatRate: 0 });
  return store;
}

function subscribed(store, uid) {
  return new Promise((resolve, reject) => {
    const state = {};
    let timer;
    const done = () => {
      if (!['profile', 'items', 'customers', 'invoices', 'payments', 'creditNotes'].every((k) => state[k])) return;
      clearTimeout(timer);
      timer = setTimeout(() => { stop(); resolve(state); }, 750);
    };
    const set = (key) => (value) => { state[key] = value; done(); };
    const stop = store.subscribeOwnerStore(uid, {
      onProfile: set('profile'), onItems: set('items'), onCustomers: set('customers'), onInvoices: set('invoices'),
      onPayments: set('payments'), onCreditNotes: set('creditNotes'), onError: (e) => { stop(); reject(e); },
    });
  });
}

const owned = async (db, uid, name) => (await db.collection(name).where('ownerId', '==', uid).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const summary = (s) => ({
  counts: [s.items.length, s.customers.length, s.invoices.length, s.payments.length, s.creditNotes.length],
  numbers: s.invoices.map((i) => i.invoiceNumber).sort(),
  cancelled: s.invoices.filter((i) => i.cancelled).map((i) => [i.invoiceNumber, i.creditNoteNumber]),
  notes: s.creditNotes.map((n) => [n.number, n.invoiceNumber, n.total, n.collected, n.refundMethod]),
  stock: Object.fromEntries(s.items.map((i) => [i.sku, i.quantity])),
  archivedItems: s.items.filter((i) => i.archived).map((i) => i.sku),
  archivedCustomers: s.customers.filter((c) => c.archived).map((c) => c.name),
  receipts: s.payments.reduce((t, p) => t + p.amount, 0),
});

test('a v2 export restores into an empty ledger, reconciles, and a repeat is a no-op', async () => {
  const source = await project('source');
  const uid = 'export' + rand();
  const store = await session(source, uid);
  await store.createInventoryItem(uid, [], { name: 'Rice', sku: 'X-RICE', category: 'Grocery', quantity: 10, price: 250, lowStockThreshold: 1 });
  await store.createInventoryItem(uid, [], { name: 'Old soap', sku: 'X-SOAP', category: 'Home', quantity: 3, price: 40, lowStockThreshold: 1 });
  const items = await owned(source.db, uid, 'items');
  const rice = items.find((i) => i.sku === 'X-RICE');
  const soap = items.find((i) => i.sku === 'X-SOAP');
  const state = { items, customers: [], invoices: [], payments: [] };
  const kept = await store.createInvoiceAtomic(uid, state, { customerName: 'Keeps', customerPhone: '01700000021',
    items: [{ itemId: rice.id, quantity: 2 }], vatRate: 0, paid: false, requestId: crypto.randomUUID() });
  await store.recordPaymentAtomic(uid, state, { invoiceId: kept.id, method: 'cash', transactionId: 'EXP-1', amount: 200 });
  const returned = await store.createInvoiceAtomic(uid, state, { customerName: 'Returns', customerPhone: '01700000022',
    items: [{ itemId: rice.id, quantity: 1 }], vatRate: 0, paid: true, paymentMethod: 'bkash', transactionId: 'EXP-2', requestId: crypto.randomUUID() });
  await store.cancelInvoiceWithCreditNote(uid, { invoiceId: returned.id, reason: 'returned', refundMethod: 'bkash', requestId: crypto.randomUUID() });
  await store.archiveInventoryItem(uid, soap.id);
  await store.archiveCustomerRecord(uid, returned.customerId);

  const live = await subscribed(store, uid);
  const backup = JSON.parse(JSON.stringify(buildBackupExport({
    profile: live.profile, items: live.items, customers: live.customers, invoices: live.invoices,
    payments: live.payments, creditNotes: live.creditNotes, counters: await store.readLedgerCounters(uid),
  })));
  assert.equal(backup.schemaVersion, 2);
  assert.deepEqual(backup.counters, { invoice: 2, creditNote: 1 });
  assert.deepEqual(checkBackup(backup).violations, [], 'the offline check of the real export is clean');
  const before = summary(live);
  assert.deepEqual(before, {
    counts: [2, 2, 2, 2, 1], numbers: ['INV-2026-1001', 'INV-2026-1002'],
    cancelled: [['INV-2026-1002', 'CN-1001']], notes: [['CN-1001', 'INV-2026-1002', 250, 250, 'bkash']],
    stock: { 'X-RICE': 8, 'X-SOAP': 3 }, archivedItems: ['X-SOAP'], archivedCustomers: ['Returns'], receipts: 450,
  });

  // Another owner and the populated source shop are refused.
  await assert.rejects(restoreLedger(source.db, uid, backup), /empty shop ledger/);
  await assert.rejects(restoreLedger(source.db, 'other' + rand(), backup), /belonging to this shop/);

  const dest = await project('restore');
  assert.deepEqual(await restoreLedger(dest.db, uid, backup), { restored: true });
  const movements = async () => owned(dest.db, uid, 'stockMovements');
  const audits = async () => owned(dest.db, uid, 'auditEvents');
  assert.equal((await movements()).length, 2);
  assert.deepEqual(await restoreLedger(dest.db, uid, backup), { restored: false }, 'a repeat restore is a no-op');
  assert.equal((await movements()).length, 2, 'the repeat wrote no new movements');
  assert.equal((await audits()).filter((e) => e.action === 'restore').length, 1);

  // History restarts at opening: one movement per item, 0 -> restored quantity, heading its chain.
  const restoredItems = await owned(dest.db, uid, 'items');
  for (const item of restoredItems) {
    const [movement] = (await movements()).filter((m) => m.itemId === item.id);
    assert.deepEqual([movement.kind, movement.from, movement.to, movement.seq, movement.prev], ['opening', 0, item.quantity, 1, null]);
    assert.equal(item.lastMovementId, movement.id);
    assert.equal(item.movementSeq, 1);
  }
  const [event] = (await audits()).filter((e) => e.action === 'restore');
  assert.deepEqual(event.summary, { schemaVersion: 2, items: 2, customers: 2, invoices: 2, payments: 2, creditNotes: 1 });
  assert.equal((await dest.db.doc(`users/${uid}/counters/creditNote`).get()).get('value'), 1);
  assert.deepEqual(await checkShop(dest.db, uid), [], 'the read-only invariant check is clean after restore');

  // The restored shop, read as its owner reads it, reconciles with the export.
  const destStore = await session(dest, uid);
  const restored = await subscribed(destStore, uid);
  assert.deepEqual(summary(restored), before, 'totals reconcile after restore');
  const reExport = JSON.parse(JSON.stringify(buildBackupExport({ ...restored, counters: await destStore.readLedgerCounters(uid) })));
  assert.deepEqual(checkBackup(reExport).violations, [], 'and of the restored shop\'s export');

  // And it keeps trading: the next invoice and credit note continue the numbering.
  const next = await destStore.createInvoiceAtomic(uid, restored, { customerName: 'After restore', customerPhone: '01700000023',
    items: [{ itemId: rice.id, quantity: 1 }], vatRate: 0, paid: false, requestId: crypto.randomUUID() });
  assert.equal(next.invoiceNumber, 'INV-2026-1003');
  const note = await destStore.cancelInvoiceWithCreditNote(uid, { invoiceId: next.id, reason: 'restore check', requestId: crypto.randomUUID() });
  assert.equal(note.number, 'CN-1002');
  const riceMoves = (await movements()).filter((m) => m.itemId === rice.id).sort((x, y) => x.seq - y.seq);
  assert.deepEqual(riceMoves.map((m) => [m.kind, m.from, m.to]), [['opening', 0, 8], ['sale', 8, 7], ['cancel', 7, 8]]);
  assert.deepEqual(await checkShop(dest.db, uid), []);
  assert.deepEqual(await checkShop(source.db, uid), [], 'the source shop is clean too');
});

test('a v1 export (before B-2) still restores, with opening movements and a restore event', async () => {
  const dest = await project('v1');
  const uid = 'legacy' + rand();
  const date = '2026-12-03T10:00:00.000Z';
  const v1 = {
    businessProfile: { uid }, exportedAt: date,
    items: [{ id: 'li' + uid, name: 'Rice', sku: 'R', category: 'Grocery', quantity: 4, price: 250, lowStockThreshold: 1, updatedAt: date }],
    customers: [{ id: 'lc' + uid, name: 'Legacy', phone: '', currentAddress: '', addressHistory: [], createdAt: date, updatedAt: date }],
    invoices: [{ id: 'lv' + uid, invoiceNumber: 'INV-2026-1001', customerId: 'lc' + uid, customerName: 'Legacy',
      items: [{ itemId: 'li' + uid, name: 'Rice', sku: 'R', quantity: 1, price: 250 }], subtotal: 250, vatRate: 0, vat: 0, total: 250,
      amountPaid: 100, paid: false, createdAt: date }],
    payments: [{ id: 'lp' + uid, invoiceId: 'lv' + uid, invoiceNumber: 'INV-2026-1001', customerName: 'Legacy', method: 'cash',
      transactionId: 'LEG-1', amount: 100, status: 'completed', createdAt: date }],
  };
  await assert.rejects(restoreLedger(dest.db, 'other' + rand(), v1), /belonging to this shop/, 'another owner is refused');
  assert.deepEqual(await restoreLedger(dest.db, uid, v1), { restored: true });
  assert.deepEqual(await restoreLedger(dest.db, uid, v1), { restored: false });
  const [movement] = await owned(dest.db, uid, 'stockMovements');
  assert.deepEqual([movement.kind, movement.to], ['opening', 4]);
  const [event] = (await owned(dest.db, uid, 'auditEvents')).filter((e) => e.action === 'restore');
  assert.equal(event.summary.schemaVersion, 1);
  assert.equal((await owned(dest.db, uid, 'creditNotes')).length, 0);
  assert.equal((await dest.db.doc(`users/${uid}/counters/creditNote`).get()).exists, false);
  assert.deepEqual(await checkShop(dest.db, uid), []);
});

test('an export whose cancelled invoice lacks its credit note is refused and writes nothing', async () => {
  const dest = await project('broken');
  const uid = 'broken' + rand();
  const date = '2026-12-03T10:00:00.000Z';
  const broken = {
    schemaVersion: 2, businessProfile: { uid }, exportedAt: date, items: [],
    customers: [{ id: 'bc' + uid, name: 'B', phone: '', currentAddress: '', addressHistory: [], createdAt: date, updatedAt: date }],
    invoices: [{ id: 'bv' + uid, invoiceNumber: 'INV-2026-1001', customerId: 'bc' + uid, customerName: 'B',
      items: [{ itemId: 'gone', name: 'Gone', sku: 'G', quantity: 1, price: 10 }], subtotal: 10, vatRate: 0, vat: 0, total: 10,
      paid: false, createdAt: date, cancelled: true, creditNoteId: 'missing', creditNoteNumber: 'CN-1001' }],
    payments: [], creditNotes: [],
  };
  await assert.rejects(restoreLedger(dest.db, uid, broken), /missing its credit note/);
  assert.equal((await owned(dest.db, uid, 'invoices')).length, 0);
});

// Design §13 migration checks on a shop written by main's browser path before
// the cutover (no movements, no `cancelled`, main's retry-key hashing):
// the read-only invariant check is clean, the owner reads it unchanged, a
// legacy retry key replays through the server instead of minting a number, and
// the server's first touch of an item starts its history at `opening`.
test('migration: a pre-B-2 browser-written shop reads, replays and continues on the server path', async () => {
  const legacy = await project('migration');
  const uid = 'mig' + rand();
  const at = (iso) => new Date(iso);
  const date = at('2026-12-04T09:00:00.000Z');
  const itemId = 'mi' + uid;
  const invoiceId = 'mv' + uid;
  const requestId = 'legacy-form-session-1';
  await legacy.db.doc(`items/${itemId}`).set({ ownerId: uid, name: 'Rice', sku: 'M-RICE', category: 'Grocery', quantity: 6,
    price: 250, lowStockThreshold: 1, createdAt: date, updatedAt: date });
  await legacy.db.doc(`customers/mc${uid}`).set({ ownerId: uid, name: 'Old buyer', phone: '01700000031', currentAddress: '',
    addressHistory: [], createdAt: date, updatedAt: date });
  await legacy.db.doc(`invoices/${invoiceId}`).set({ ownerId: uid, invoiceNumber: 'INV-2026-1001', customerId: `mc${uid}`,
    customerName: 'Old buyer', customerPhone: '01700000031', customerAddress: '',
    items: [{ itemId, name: 'Rice', sku: 'M-RICE', quantity: 1, price: 250 }], subtotal: 250, vatRate: 0, vat: 0, total: 250,
    amountPaid: 0, paid: false, paymentMethod: '', createdAt: date, updatedAt: date });
  await legacy.db.doc(`users/${uid}/counters/invoice`).set({ value: 1, updatedAt: date });
  await legacy.db.doc(`users/${uid}/invoiceKeys/${requestKey(requestId)}`).set({ invoiceId, invoiceNumber: 'INV-2026-1001', createdAt: date });
  assert.deepEqual(await checkShop(legacy.db, uid), [], 'step 1: the read-only check is clean');

  const store = await session(legacy, uid);
  const before = await subscribed(store, uid);
  assert.deepEqual(before.invoices.map((i) => [i.invoiceNumber, Boolean(i.cancelled)]), [['INV-2026-1001', false]],
    'step 2: a legacy invoice without `cancelled` reads as open');
  assert.equal(before.items[0].archived ?? false, false);

  const replay = await store.createInvoiceAtomic(uid, before, { customerName: 'Old buyer', customerPhone: '01700000031',
    items: [{ itemId, quantity: 1 }], vatRate: 0, paid: false, requestId });
  assert.deepEqual([replay.id, replay.invoiceNumber], [invoiceId, 'INV-2026-1001'], 'a legacy key replays, no new number');
  assert.equal((await legacy.db.doc(`items/${itemId}`).get()).get('quantity'), 6, 'and no second stock decrement');

  const fresh = await store.createInvoiceAtomic(uid, before, { customerName: 'Old buyer', customerPhone: '01700000031',
    items: [{ itemId, quantity: 2 }], vatRate: 0, paid: false, requestId: crypto.randomUUID() });
  assert.equal(fresh.invoiceNumber, 'INV-2026-1002');
  const moves = (await owned(legacy.db, uid, 'stockMovements')).sort((x, y) => x.seq - y.seq);
  assert.deepEqual(moves.map((m) => [m.kind, m.from, m.to, m.seq]), [['opening', 0, 6, 1], ['sale', 6, 4, 2]],
    'step 3: the first server touch writes an opening movement in the same transaction');
  assert.deepEqual(await checkShop(legacy.db, uid), []);
});
