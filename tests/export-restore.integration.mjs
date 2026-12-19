// B7: export-to-restore round trip against the loopback Firestore emulator.
// Synthetic shops only.
//
// Restores the round trip of the unmerged feat/ledger-b2-followups branch
// (a6feabc, tests/export-restore.integration.mjs) on current main's APIs: a
// backup shaped like the Account screen export (AccountView
// handleExportBackup: version 2, summary counts, credit notes) restores into
// an empty ledger and reconciles, a repeat is a no-op, a v1 export still
// restores, and broken files are refused with nothing written.
//
// Differences from the old suite, all current-main behaviour:
// - Restore writes no 'restore' audit event on main (draft B5 adds it), so
//   that assertion is left out.
// - The export is built from stored rows in the Account screen's shape,
//   because the browser store no longer exposes the old export helpers.
// - The truncated-file case records what main does today; draft B1 adds the
//   refusal.
process.env.TZ = 'Asia/Dhaka';
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { registerHooks } from 'node:module';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore, connectFirestoreEmulator, terminate } from 'firebase/firestore';
import { Timestamp } from 'firebase-admin/firestore';
import { restoreLedger } from '../server/restoreLedger.ts';
import { createAdminLedger, seedItem } from './admin-ledger-harness.mjs';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';
const port = Number(host.split(':')[1]);
const rand = () => crypto.randomUUID().replaceAll('-', '').slice(0, 16);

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
  const admin = createAdminLedger(`export-${name}`, { projectId: id });
  cleanup.push(() => admin.dispose());
  return { id, db: admin.db, store: admin.store };
}

// The owner's browser session, for reading the restored shop the way the app does.
globalThis.b7ExportSessions = {};
registerHooks({ resolve(spec, ctx, next) {
  const session = /firestoreStore\.ts\?session=([\w-]+)$/.exec(ctx.parentURL || '');
  if (spec === './firebase' && session) return {
    url: 'data:text/javascript,' + encodeURIComponent(
      `export const {db,auth,OperationType,handleFirestoreError}=globalThis.b7ExportSessions[${JSON.stringify(session[1])}];`),
    shortCircuit: true };
  return next(spec, ctx);
} });

async function subscribed(proj, uid) {
  const guard = setTimeout(() => { console.error('subscribe timed out'); process.exit(3); }, 60_000);
  guard.unref?.();
  const name = `s-${rand()}`;
  const app = initializeApp({ projectId: proj.id, apiKey: 'demo', appId: 'demo' }, name);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', port, { mockUserToken: { sub: uid, email_verified: true } });
  cleanup.push(async () => { await terminate(db); await deleteApp(app); });
  globalThis.b7ExportSessions[name] = { db, auth: {}, OperationType: {}, handleFirestoreError(e) { throw e; } };
  const store = await import(`../services/firestoreStore.ts?session=${name}`);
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

const iso = (value) => (value instanceof Timestamp ? value.toDate().toISOString() : value);
const jsonSafe = (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, iso(v)]));
const owned = async (db, uid, name) =>
  (await db.collection(name).where('ownerId', '==', uid).get()).docs.map((d) => ({ id: d.id, ...jsonSafe(d.data()) }));

// The Account screen export (components/AccountView.tsx handleExportBackup).
async function accountExport(db, uid) {
  const [items, customers, invoices, payments, creditNotes] = await Promise.all(
    ['items', 'customers', 'invoices', 'payments', 'creditNotes'].map((name) => owned(db, uid, name)),
  );
  const profile = jsonSafe((await db.doc(`users/${uid}`).get()).data() ?? { uid });
  return JSON.parse(JSON.stringify({
    version: 2,
    exportedAt: new Date().toISOString(),
    businessProfile: { ...profile, uid },
    summary: {
      itemsCount: items.length, customersCount: customers.length, invoicesCount: invoices.length,
      paymentsCount: payments.length, creditNotesCount: creditNotes.length,
    },
    items, customers, invoices, payments, creditNotes,
  }));
}

const summary = (s) => ({
  counts: [s.items.length, s.customers.length, s.invoices.length, s.payments.length, s.creditNotes.length],
  numbers: s.invoices.map((i) => i.invoiceNumber).sort(),
  cancelled: s.invoices.filter((i) => i.cancelled).map((i) => [i.invoiceNumber, i.creditNoteNumber]),
  notes: s.creditNotes.map((n) => [n.number, n.invoiceNumber, n.total, n.collected, n.refundMethod]),
  stock: Object.fromEntries(s.items.map((i) => [i.sku, i.quantity])),
  receipts: s.payments.reduce((t, p) => t + p.amount, 0),
});

async function seedTradingShop(source, uid) {
  await source.db.doc(`users/${uid}`).set({
    uid, email: `${uid}@example.invalid`, displayName: 'Synthetic Owner', role: 'owner', onboardingCompleted: true,
    invoicePrefix: 'INV-2026', defaultVatRate: 0,
  });
  const rice = await seedItem(source.db, uid, { name: 'Rice', sku: 'X-RICE', quantity: 10, price: 250 });
  const soap = await seedItem(source.db, uid, { name: 'Old soap', sku: 'X-SOAP', quantity: 3, price: 40 });
  const kept = await source.store.createSale(uid, { requestId: crypto.randomUUID(), customerName: 'Keeps', customerPhone: '01700000021',
    items: [{ itemId: rice.id, quantity: 2 }], paid: false });
  await source.store.recordPayment(uid, { invoiceId: kept.invoiceId, method: 'cash', transactionId: 'EXP-1', amount: 200 });
  const returned = await source.store.createSale(uid, { requestId: crypto.randomUUID(), customerName: 'Returns', customerPhone: '01700000022',
    items: [{ itemId: rice.id, quantity: 1 }], paid: true, paymentMethod: 'bkash', transactionId: 'EXP-2' });
  await source.store.cancelInvoice(uid, { invoiceId: returned.invoiceId, reason: 'returned', refundMethod: 'bkash', requestId: crypto.randomUUID() });
  await source.store.archiveItem(uid, { requestId: crypto.randomUUID(), id: soap.id });
  return { rice, soap, kept, returned };
}

test('a v2 Account export with a credit note restores into an empty ledger, reconciles, and a repeat is a no-op', async () => {
  const source = await project('source');
  const uid = 'export' + rand();
  const { rice } = await seedTradingShop(source, uid);

  const backup = await accountExport(source.db, uid);
  assert.equal(backup.version, 2);
  const before = summary(await subscribed(source, uid));
  assert.deepEqual(before, {
    counts: [2, 2, 2, 2, 1], numbers: ['INV-2026-1001', 'INV-2026-1002'],
    cancelled: [['INV-2026-1002', 'CN-1001']], notes: [['CN-1001', 'INV-2026-1002', 250, 250, 'bkash']],
    stock: { 'X-RICE': 8, 'X-SOAP': 3 }, receipts: 450,
  });

  // Never overwrite: the populated source shop and another owner are refused.
  await assert.rejects(restoreLedger(source.db, uid, backup), /empty shop ledger/);
  await assert.rejects(restoreLedger(source.db, 'other' + rand(), backup), /belonging to this shop/);

  const dest = await project('restore');
  assert.deepEqual(await restoreLedger(dest.db, uid, backup), { restored: true });
  const movements = async () => owned(dest.db, uid, 'stockMovements');
  assert.equal((await movements()).length, 2);
  assert.deepEqual(await restoreLedger(dest.db, uid, backup), { restored: false }, 'a repeat restore is a no-op');
  assert.equal((await movements()).length, 2, 'the repeat wrote no new movements');

  // History restarts at opening: one movement per item, 0 -> restored quantity.
  for (const item of await owned(dest.db, uid, 'items')) {
    const forItem = (await movements()).filter((m) => m.itemId === item.id);
    assert.equal(forItem.length, 1);
    assert.deepEqual([forItem[0].kind, forItem[0].from, forItem[0].to], ['opening', 0, item.quantity]);
  }
  assert.equal((await owned(dest.db, uid, 'creditNotes')).length, 1, 'the credit note is restored');

  // Restore does not write the profile document, so give the destination the
  // exported profile before reading it through the owner's subscription.
  await dest.db.doc(`users/${uid}`).set({ ...backup.businessProfile, uid });
  const restored = summary(await subscribed(dest, uid));
  assert.deepEqual(restored, before, 'totals reconcile after restore');

  // The restored shop keeps trading: numbering continues after the restored ledger.
  const next = await dest.store.createSale(uid, { requestId: crypto.randomUUID(), customerName: 'After restore', customerPhone: '01700000023',
    items: [{ itemId: rice.id, quantity: 1 }], paid: false });
  assert.equal(next.invoiceNumber, 'INV-2026-1003');
  const note = await dest.store.cancelInvoice(uid, { invoiceId: next.invoiceId, reason: 'restore check', requestId: crypto.randomUUID() });
  assert.equal(note.creditNoteNumber, 'CN-1002');
  const riceMoves = (await movements()).filter((m) => m.itemId === rice.id);
  assert.deepEqual(riceMoves.map((m) => [m.kind, m.from, m.to]).sort(), [['cancel', 7, 8], ['opening', 0, 8], ['sale', 8, 7]]);
  assert.deepEqual(summary(await subscribed(source, uid)), before, 'the source shop is untouched');
});

test('archived items and customers stay archived after the round trip', async () => {
  const source = await project('source');
  const uid = 'archive' + rand();
  const { soap, returned } = await seedTradingShop(source, uid);
  const customerId = (await source.db.doc(`invoices/${returned.invoiceId}`).get()).get('customerId');
  await source.store.archiveCustomer(uid, { requestId: crypto.randomUUID(), id: customerId });
  const backup = await accountExport(source.db, uid);
  const dest = await project('archive');
  assert.deepEqual(await restoreLedger(dest.db, uid, backup), { restored: true });
  const flag = async (db, path) => (await db.doc(path).get()).get('archived') ?? false;
  console.log(JSON.stringify({
    event: 'archive-round-trip',
    sourceItemArchived: await flag(source.db, `items/${soap.id}`),
    exportedItemArchived: backup.items.find((i) => i.id === soap.id)?.archived ?? null,
    restoredItemArchived: await flag(dest.db, `items/${soap.id}`),
    sourceCustomerArchived: await flag(source.db, `customers/${customerId}`),
    exportedCustomerArchived: backup.customers.find((c) => c.id === customerId)?.archived ?? null,
    restoredCustomerArchived: await flag(dest.db, `customers/${customerId}`),
  }));
  assert.equal(await flag(source.db, `items/${soap.id}`), true);
  assert.equal(await flag(source.db, `customers/${customerId}`), true);
  assert.equal(backup.items.find((i) => i.id === soap.id)?.archived, true, 'the stored-row export carries the item archive flag');
  assert.equal(await flag(dest.db, `items/${soap.id}`), true, 'the restored item stays archived');
  assert.equal(await flag(dest.db, `customers/${customerId}`), true, 'the restored customer stays archived');
});

test('a v1 export (before credit notes) still restores, with opening movements; another owner is refused', async () => {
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
  await assert.rejects(restoreLedger(dest.db, 'other' + rand(), v1), /belonging to this shop/);
  assert.deepEqual(await restoreLedger(dest.db, uid, v1), { restored: true });
  assert.deepEqual(await restoreLedger(dest.db, uid, v1), { restored: false });
  const [movement] = await owned(dest.db, uid, 'stockMovements');
  assert.deepEqual([movement.kind, movement.to], ['opening', 4]);
  assert.equal((await owned(dest.db, uid, 'creditNotes')).length, 0);
  const next = await dest.store.createSale(uid, { requestId: crypto.randomUUID(), customerId: 'lc' + uid, customerName: 'Legacy',
    items: [{ itemId: 'li' + uid, quantity: 1 }], paid: false });
  assert.equal(next.invoiceNumber, 'INV-2026-1002');
});

test('broken files are refused and write nothing: cancelled invoice without its credit note, receipt without its invoice, cut-off JSON', async () => {
  const dest = await project('broken');
  const uid = 'broken' + rand();
  const date = '2026-12-03T10:00:00.000Z';
  const broken = {
    version: 2, businessProfile: { uid }, exportedAt: date,
    items: [{ id: 'gone', name: 'Gone', sku: 'G', category: 'Synthetic', quantity: 1, price: 10, lowStockThreshold: 1, updatedAt: date }],
    customers: [{ id: 'bc' + uid, name: 'B', phone: '', currentAddress: '', addressHistory: [], createdAt: date, updatedAt: date }],
    invoices: [{ id: 'bv' + uid, invoiceNumber: 'INV-2026-1001', customerId: 'bc' + uid, customerName: 'B',
      items: [{ itemId: 'gone', name: 'Gone', sku: 'G', quantity: 1, price: 10 }], subtotal: 10, vatRate: 0, vat: 0, total: 10,
      paid: false, createdAt: date, cancelled: true, creditNoteNumber: 'CN-1001' }],
    payments: [], creditNotes: [],
  };
  await assert.rejects(restoreLedger(dest.db, uid, broken), /missing its credit note/);
  const orphan = { ...broken, invoices: [{ ...broken.invoices[0], cancelled: false, creditNoteNumber: undefined }],
    payments: [{ id: 'bp' + uid, invoiceId: 'nobody', invoiceNumber: 'INV-2026-1001', customerName: 'B', method: 'cash',
      transactionId: 'BRK-1', amount: 5, status: 'completed', createdAt: date }] };
  await assert.rejects(restoreLedger(dest.db, uid, orphan), /missing invoice/);

  // A download cut off mid-file is not valid JSON, so the route never reaches restore.
  const source = await project('source');
  const cutUid = 'cut' + rand();
  await seedTradingShop(source, cutUid);
  const text = JSON.stringify(await accountExport(source.db, cutUid));
  assert.throws(() => JSON.parse(text.slice(0, Math.floor(text.length * 0.6))), SyntaxError);

  for (const name of ['items', 'customers', 'invoices', 'payments', 'creditNotes']) {
    assert.equal((await owned(dest.db, uid, name)).length, 0, name);
  }
});

// Truncated file: an export that lost its oldest paid invoice and that
// invoice's receipt, while its summary still counts them. Each remaining row
// is consistent, so only a completeness check can catch the loss.
// This pins CURRENT MAIN (82c0ac3): the truncated file is accepted and the
// lost invoice is silently missing. Draft B1 refuses truncated restores; when
// B1 lands, this test must change to expect that refusal and no writes.
test('truncated export (oldest paid invoice and its receipt missing): current main restores it; B1 will refuse it', async () => {
  const source = await project('source');
  const uid = 'trunc' + rand();
  await source.db.doc(`users/${uid}`).set({ uid, invoicePrefix: 'INV-2026', defaultVatRate: 0 });
  const rice = await seedItem(source.db, uid, { name: 'Rice', sku: 'T-RICE', quantity: 50, price: 100 });
  for (let i = 0; i < 4; i++) {
    await source.store.createSale(uid, { requestId: crypto.randomUUID(), customerName: `Trunc ${i}`, customerPhone: `0170000010${i}`,
      items: [{ itemId: rice.id, quantity: 1 }], paid: true, paymentMethod: 'cash', transactionId: `TRUNC-${i}` });
  }
  const full = await accountExport(source.db, uid);
  const sorted = [...full.invoices].sort((a, b) => a.invoiceNumber.localeCompare(b.invoiceNumber));
  const lost = sorted[0];
  const truncated = {
    ...full,
    invoices: sorted.slice(1),
    payments: full.payments.filter((p) => p.invoiceId !== lost.id),
  };
  assert.equal(truncated.summary.invoicesCount, 4);
  assert.equal(truncated.invoices.length, 3, 'the file lost one invoice but its summary still says 4');

  const dest = await project('truncated');
  assert.deepEqual(await restoreLedger(dest.db, uid, truncated), { restored: true },
    'current main accepts the truncated file (see B1)');
  const restoredNumbers = (await owned(dest.db, uid, 'invoices')).map((i) => i.invoiceNumber).sort();
  assert.deepEqual(restoredNumbers, ['INV-2026-1002', 'INV-2026-1003', 'INV-2026-1004']);
  assert.equal((await owned(dest.db, uid, 'payments')).length, 3, 'the lost receipt is missing too');
});
