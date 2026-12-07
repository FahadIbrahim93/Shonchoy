// Pilot gates 1-4 against disposable loopback emulators with synthetic records.
// Every shop is a fresh random owner; nothing here can reach a hosted project.
//
// FIRESTORE_EMULATOR_HOST (required) is the Firestore emulator under
// firestore.rules. When FIREBASE_AUTH_EMULATOR_HOST is also set, each session
// is a separate Firebase app signed in with email and password on the Auth
// emulator; otherwise each session is a separate app carrying an emulator mock
// token for the same owner. PILOT_GATES_EVIDENCE names an optional JSON file
// for the per-attempt record. PILOT_GATE1_ATTEMPTS overrides the 5 attempts.
process.env.TZ = 'Asia/Dhaka';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { initializeApp as adminApp, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getFirestore as adminStore } from 'firebase-admin/firestore';
import {
  getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocFromServer, getDocs, getDocsFromServer, query, where, updateDoc,
  setDoc, serverTimestamp, terminate,
} from 'firebase/firestore';
import { restoreLedger } from '../server/restoreLedger.ts';
import { collected, due } from '../services/invoiceBalance.ts';
import { invoiceCsvDate } from '../services/invoiceDates.ts';
import { buildBackupExport } from '../services/backupExport.ts';
import { startEmulatorLedger } from './emulator-ledger.mjs';

// B-2: every sale, receipt, stock count and item creation goes through the
// server ledger API (Admin SDK on the same emulator project), called by each
// session's browser store. Gate 2's settled refusal is the stable code
// shonchoy/invoice-settled; gate 3's cross-shop store calls fail with
// shonchoy/not-found while the direct-Firestore denials stay; gate 4's restore
// is unchanged and its follow-up sale goes through the destination's server.

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || '';
if (authHost) assert.match(authHost, /^127\.0\.0\.1:\d+$/, 'The Auth emulator must be loopback.');
const projectId = 'demo-shonchoy';
const port = Number(host.split(':')[1]);
const attempts = Number(process.env.PILOT_GATE1_ATTEMPTS || 5);
const evidence = { firestore: host, auth: authHost || 'mockUserToken', timeZone: process.env.TZ, gates: {} };

// Each session imports its own copy of the store module, bound to its own app.
globalThis.pilotSessions = {};
registerHooks({ resolve(spec, ctx, next) {
  const owner = /firestoreStore\.ts\?session=([\w-]+)$/.exec(ctx.parentURL || '');
  if (spec === './firebase' && owner) return {
    url: 'data:text/javascript,' + encodeURIComponent(
      `export const {db,auth,OperationType,handleFirestoreError}=globalThis.pilotSessions[${JSON.stringify(owner[1])}];`),
    shortCircuit: true };
  return next(spec, ctx);
} });

const opened = [];
const admins = [];
const ledgers = new Map();
// One ledger server per emulator project; `bind` points the browser client at it.
async function ledgerFor(project) {
  if (!ledgers.has(project)) ledgers.set(project, await startEmulatorLedger('pilot', project));
  const server = ledgers.get(project);
  server.bind();
  return server;
}
const sha = (value) => createHash('sha256').update(value).digest('hex');
const sequenceOf = (n) => Number(/(\d+)$/.exec(n || '')?.[1] ?? Number.NaN);
const rand = () => crypto.randomUUID().replaceAll('-', '').slice(0, 20);

async function authAccount(project, email, password) {
  const base = `http://${authHost}/identitytoolkit.googleapis.com/v1`;
  const signUp = await fetch(`${base}/accounts:signUp?key=demo`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  }).then((r) => r.json());
  assert.ok(signUp.localId, 'Auth emulator sign-up failed: ' + JSON.stringify(signUp.error || signUp));
  const verified = await fetch(`${base}/projects/${project}/accounts:update`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer owner' },
    body: JSON.stringify({ localId: signUp.localId, emailVerified: true }),
  });
  assert.equal(verified.status, 200, 'Auth emulator could not mark the synthetic account verified.');
  return signUp.localId;
}

// A shop owner. `sessions` opens that many independent signed-in clients.
async function shop(label, { sessions = 1, project = projectId, uid: fixedUid, email: fixedEmail } = {}) {
  const email = fixedEmail || `${label}-${rand()}@shonchoy.test`;
  const password = 'synthetic-' + rand();
  let uid = fixedUid;
  if (authHost && !uid) uid = await authAccount(project, email, password);
  uid ??= label + rand();
  const clients = [];
  for (let i = 0; i < sessions; i++) {
    const name = `${label}-${i}-${rand()}`;
    const app = initializeApp({ projectId: project, apiKey: 'demo', appId: 'demo' }, name);
    const db = getFirestore(app);
    let auth = {};
    const client = { name, app, db, auth, uid };
    opened.push(client);
    if (authHost && !fixedUid) {
      auth = getAuth(app);
      client.auth = auth;
      connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
      const cred = await signInWithEmailAndPassword(auth, email, password);
      assert.equal(cred.user.uid, uid);
      assert.equal((await cred.user.getIdTokenResult()).claims.email_verified, true);
      connectFirestoreEmulator(db, '127.0.0.1', port);
    } else {
      connectFirestoreEmulator(db, '127.0.0.1', port, { mockUserToken: { sub: uid, email, email_verified: true } });
    }
    globalThis.pilotSessions[name] = { db, auth, OperationType: {}, handleFirestoreError(e) { throw e; } };
    const store = await import(`../services/firestoreStore.ts?session=${name}`);
    client.store = store;
    clients.push(client);
  }
  await ledgerFor(project);
  await clients[0].store.ensureUserProfile({ uid, email });
  // VAT is the shop's Settings rate (B-2); the gate fixtures sell at 0%.
  await clients[0].store.updateUserBusinessProfile(uid, { defaultVatRate: 0 });
  const own = (name, c = clients[0]) => getDocs(query(collection(c.db, name), where('ownerId', '==', uid)));
  const snapshot = async (c = clients[0], { serverOnly = false } = {}) => {
    const rows = async (name) => {
      const result = serverOnly
        ? await getDocsFromServer(query(collection(c.db, name), where('ownerId', '==', uid)))
        : await own(name, c);
      return result.docs.map((d) => ({ id: d.id, ...d.data() }));
    };
    return { items: await rows('items'), customers: await rows('customers'), invoices: await rows('invoices'),
      payments: await rows('payments'), invoicePrefix: 'INV-2026' };
  };
  return { uid, email, clients, store: clients[0].store, db: clients[0].db, own, snapshot };
}

async function addItem(owner, fields) {
  await owner.store.createInventoryItem(owner.uid, [], {
    category: 'Synthetic', lowStockThreshold: 1, ...fields,
  });
  const items = await owner.own('items');
  return items.docs.map((d) => ({ id: d.id, ...d.data() })).find((it) => it.sku === fields.sku);
}

// Mirrors App.tsx `summary` (Overview), CustomersView dues, PaymentsView method
// totals and the InvoicesView date filter and CSV "Date" and "Total" columns.
function reports(state, reportDate) {
  const unpaid = state.invoices.filter((i) => !i.paid);
  const inRange = state.invoices.filter((inv) => {
    const t = new Date(inv.createdAt).getTime();
    return t >= new Date(`${reportDate}T00:00:00`).getTime() && t <= new Date(`${reportDate}T23:59:59.999`).getTime();
  });
  return {
    overviewCollected: state.invoices.reduce((s, i) => s + collected(i), 0),
    overviewUnpaid: unpaid.reduce((s, i) => s + due(i), 0),
    paymentsTotal: state.payments.reduce((s, p) => s + p.amount, 0),
    invoicesTodaySales: inRange.reduce((s, i) => s + i.total, 0),
    csvRows: inRange.map((inv) => ({
      number: inv.invoiceNumber, date: invoiceCsvDate(inv.createdAt),
      total: inv.total.toFixed(2), status: inv.paid ? 'Paid' : 'Unpaid',
    })),
  };
}

// The store's own client state, as the app holds it after subscribing.
function subscribed(owner) {
  return new Promise((resolve, reject) => {
    const state = {};
    const stop = owner.store.subscribeOwnerStore(owner.uid, {
      onProfile: (v) => { state.profile = v; done(); }, onItems: (v) => { state.items = v; done(); },
      onCustomers: (v) => { state.customers = v; done(); }, onInvoices: (v) => { state.invoices = v; done(); },
      onPayments: (v) => { state.payments = v; done(); }, onCreditNotes: (v) => { state.creditNotes = v; done(); },
      onError: (e) => { stop(); reject(e); },
    });
    // Listeners can answer from the local cache first; settle on the state that
    // stays unchanged once the server snapshots have arrived.
    let timer;
    function done() {
      if (!['profile', 'items', 'customers', 'invoices', 'payments', 'creditNotes'].every((k) => state[k])) return;
      clearTimeout(timer);
      timer = setTimeout(() => { stop(); resolve(state); }, 750);
    }
  });
}

// This is an observation deadline, not a retry. A transport failure cannot
// become a successful business-logic assertion.
async function withinGateDeadline(phase, task) {
  let timeout;
  try {
    return await Promise.race([
      task(),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error('25s observation deadline exceeded')), 25_000);
      }),
    ]);
  } catch (error) {
    throw new Error(phase + ': ' + (error?.code ? error.code + ' ' : '') + error?.message, { cause: error });
  } finally {
    clearTimeout(timeout);
  }
}

async function closeClient(client) {
  try {
    if (client.auth.currentUser) await signOut(client.auth).catch(() => {});
    await terminate(client.db);
  } finally {
    await deleteApp(client.app);
    delete globalThis.pilotSessions[client.name];
    const index = opened.indexOf(client);
    if (index >= 0) opened.splice(index, 1);
  }
}

test.after(async () => {
  if (process.env.PILOT_GATES_EVIDENCE) writeFileSync(process.env.PILOT_GATES_EVIDENCE, JSON.stringify(evidence, null, 2));
  for (const c of [...opened]) await withinGateDeadline('Global Firestore cleanup', () => closeClient(c));
  for (const server of ledgers.values()) await server.close();
  for (const a of admins) await deleteAdmin(a);
});

test('gate 1: two signed-in sessions selling 4 of 5 units commit exactly one sale', async () => {
  const runs = [];
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const previousClients = new Set(opened);
    try {
      const owner = await withinGateDeadline('Gate 1 attempt ' + attempt + ' setup', () => shop('gate1', { sessions: 2 }));
      const item = await withinGateDeadline('Gate 1 attempt ' + attempt + ' seed fixture', () =>
        addItem(owner, { name: 'Gate 1 widget', sku: 'G1-WIDGET', quantity: 5, price: 100 }));
      assert.ok(item?.id, 'Seeded Gate 1 item must be visible before both sessions read');
      const requestIds = [crypto.randomUUID(), crypto.randomUUID()];
      // Each session reads its own pre-sale snapshot, then both submit at once.
      const states = await withinGateDeadline(
        'Gate 1 attempt ' + attempt + ' server read (Firestore transport)',
        () => Promise.all(owner.clients.map((c) => owner.snapshot(c, { serverOnly: true }))),
      );
      for (const [index, state] of states.entries()) {
        const observed = state.items.find((row) => row.id === item.id);
        assert.equal(observed?.quantity, 5, 'Gate 1 attempt ' + attempt + ' session ' + (index + 1) + ' must read 5 units from the server before the sale');
      }
      const results = await withinGateDeadline('Gate 1 attempt ' + attempt + ' simultaneous sale', () =>
        Promise.allSettled(owner.clients.map((c, i) => c.store.createInvoiceAtomic(owner.uid, states[i], {
          customerName: 'Gate 1 walk-in', items: [{ itemId: item.id, quantity: 4 }], vatRate: 0, paid: false,
          requestId: requestIds[i],
        }))));
      const after = await withinGateDeadline(
        'Gate 1 attempt ' + attempt + ' post-sale server read (Firestore transport)',
        () => owner.snapshot(owner.clients[0], { serverOnly: true }),
      );
      const [counter, ...keys] = await withinGateDeadline('Gate 1 attempt ' + attempt + ' counter and receipt-key server read', () => Promise.all([
        getDocFromServer(doc(owner.db, 'users', owner.uid, 'counters', 'invoice')),
        ...requestIds.map((id) => getDocFromServer(doc(owner.db, 'users', owner.uid, 'invoiceKeys', sha(id)))),
      ]));
      const won = results.findIndex((r) => r.status === 'fulfilled');
      const run = {
        attempt, owner: owner.uid,
        outcomes: results.map((r) => r.status === 'fulfilled' ? `ok ${r.value.invoiceNumber}` : `rejected: ${r.reason?.code || ''} ${r.reason?.message}`.trim()),
        invoices: after.invoices.map((i) => i.invoiceNumber), stock: after.items[0]?.quantity,
        customers: after.customers.length, payments: after.payments.length,
        counter: counter.exists() ? counter.data().value : null, invoiceKeys: keys.map((k) => k.exists()),
      };
      const ok = results.filter((r) => r.status === 'fulfilled').length === 1
        && /^Insufficient stock for Gate 1 widget \(available: 1\)\.$/.test(results.find((r) => r.status === 'rejected')?.reason?.message || '')
        && run.invoices.length === 1 && run.invoices[0] === 'INV-2026-1001' && run.stock === 1
        && run.customers === 1 && run.payments === 0 && run.counter === 1
        && keys[won]?.exists() && keys[won].data().invoiceId === after.invoices[0].id
        && keys.filter((k) => k.exists()).length === 1
        && after.invoices[0].items[0].quantity === 4 && after.invoices[0].total === 400;
      run.pass = Boolean(ok);
      runs.push(run);
    } finally {
      const attemptClients = opened.filter((client) => !previousClients.has(client));
      await withinGateDeadline('Gate 1 attempt ' + attempt + ' Firestore cleanup', async () => {
        const results = await Promise.allSettled(attemptClients.map(closeClient));
        const errors = results.filter((result) => result.status === 'rejected').map((result) => result.reason);
        if (errors.length) throw new AggregateError(errors, 'Could not close all attempt clients');
      });
    }
  }
  evidence.gates.gate1 = runs;
  console.log('gate 1 attempts', JSON.stringify(runs, null, 1));
  // Keep every attempt, then fail if any one of them did not hold.
  assert.deepEqual(runs.filter((r) => !r.pass), [], 'every attempt must commit exactly one sale');
});

test('gate 2: BDT 1,000 invoice, 400 + retry + 600, and the existing reports agree', async () => {
  const owner = await shop('gate2');
  const item = await addItem(owner, { name: 'Gate 2 rice sack', sku: 'G2-RICE', quantity: 3, price: 1000 });
  const invoice = await owner.store.createInvoiceAtomic(owner.uid, await owner.snapshot(), {
    customerName: 'Gate 2 customer', items: [{ itemId: item.id, quantity: 1 }], vatRate: 0, paid: false,
    requestId: crypto.randomUUID(),
  });
  assert.equal(invoice.total, 1000);
  const reportDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date());
  const read = async () => {
    const state = await subscribed(owner);
    const inv = state.invoices.find((i) => i.id === invoice.id);
    return { state, inv, report: reports(state, reportDate) };
  };
  const steps = [];
  const record = async (label) => {
    const { state, inv, report } = await read();
    const row = { step: label, paid: inv.paid, collected: collected(inv), due: due(inv), sales: report.invoicesTodaySales,
      payments: state.payments.map((p) => `${p.transactionId} ${p.amount}`).sort(), ...report };
    steps.push(row);
    return row;
  };
  const pay = (state, transactionId, amount) => owner.store.recordPaymentAtomic(owner.uid, state,
    { invoiceId: invoice.id, method: 'cash', transactionId, amount });

  await pay({ invoices: [], payments: [] }, 'G2-FIRST', 400);
  let row = await record('after 400');
  assert.deepEqual([row.paid, row.collected, row.due, row.sales], [false, 400, 600, 1000]);

  // The exact same request again: from a stale empty snapshot, from the current
  // snapshot, and two copies at once. None may add a receipt.
  const current = (await read()).state;
  await pay({ invoices: [], payments: [] }, 'G2-FIRST', 400);
  await pay(current, 'G2-FIRST', 400);
  await Promise.all([pay({ invoices: [], payments: [] }, 'G2-FIRST', 400), pay({ invoices: [], payments: [] }, 'G2-FIRST', 400)]);
  row = await record('after retrying 400 four times');
  assert.deepEqual([row.paid, row.collected, row.due, row.sales, row.paymentsTotal], [false, 400, 600, 1000, 400]);
  assert.deepEqual(row.payments, ['G2-FIRST 400']);
  assert.equal(row.overviewCollected, 400);
  assert.equal(row.overviewUnpaid, 600);

  await pay({ invoices: [], payments: [] }, 'G2-SECOND', 600);
  row = await record('after 600');
  assert.deepEqual([row.paid, row.collected, row.due, row.sales, row.paymentsTotal], [true, 1000, 0, 1000, 1000]);
  assert.deepEqual(row.payments, ['G2-FIRST 400', 'G2-SECOND 600']);
  assert.deepEqual([row.overviewCollected, row.overviewUnpaid], [1000, 0]);
  assert.deepEqual(row.csvRows.map((r) => [r.number, r.total, r.status]), [[invoice.invoiceNumber, '1000.00', 'Paid']]);
  await assert.rejects(pay({ invoices: [], payments: [] }, 'G2-THIRD', 1), { code: 'shonchoy/invoice-settled', message: /already marked as paid/ });

  // This uses the same CSV date function as InvoicesView; a 00:30 Dhaka
  // sale must retain its selected local ledger day, not the previous UTC day.
  const early = reports({ invoices: [{ ...invoice, createdAt: '2026-12-04T18:30:00.000Z', paid: true }], payments: [] }, '2026-12-05');
  assert.equal(early.csvRows.length, 1);
  assert.equal(early.csvRows[0].date, '2026-12-05');
  evidence.gates.gate2 = { reportDate, timeZone: 'Asia/Dhaka', steps,
    csvDateForDhakaSaleAt0030: early.csvRows[0]?.date };
  console.log('gate 2', JSON.stringify(evidence.gates.gate2, null, 1));
});

test('gate 3: fresh shops start empty and cannot reach each other', async () => {
  const [a, b] = [await shop('gate3a'), await shop('gate3b')];
  const empty = {};
  for (const owner of [a, b]) {
    const profile = (await getDoc(doc(owner.db, 'users', owner.uid))).data();
    assert.equal(profile.onboardingCompleted, false);
    assert.equal(profile.businessName, '');
    for (const group of ['items', 'customers', 'invoices', 'payments']) assert.equal((await owner.own(group)).size, 0, group);
    assert.equal((await getDoc(doc(owner.db, 'users', owner.uid, 'counters', 'invoice'))).exists(), false);
    empty[owner.uid] = true;
  }
  // Each shop uses its own records.
  const ledgers = {};
  for (const owner of [a, b]) {
    const item = await addItem(owner, { name: 'Gate 3 item', sku: 'G3-ITEM', quantity: 4, price: 250 });
    const inv = await owner.store.createInvoiceAtomic(owner.uid, await owner.snapshot(), {
      customerName: 'Gate 3 customer', items: [{ itemId: item.id, quantity: 2 }], vatRate: 0, paid: false,
      requestId: crypto.randomUUID(),
    });
    await owner.store.recordPaymentAtomic(owner.uid, { invoices: [], payments: [] },
      { invoiceId: inv.id, method: 'cash', transactionId: 'G3-PAY', amount: 100 });
    // A stock count through the server (browser quantity writes are denied).
    await owner.store.adjustInventoryCount(owner.uid, { id: item.id, quantity: 2 }, 3);
    const state = await owner.snapshot();
    assert.equal(state.invoices.length, 1);
    assert.equal(state.invoices[0].invoiceNumber, 'INV-2026-1001');
    assert.equal(state.items[0].quantity, 3);
    ledgers[owner.uid] = { item: item.id, invoice: inv.id, customer: state.customers[0].id, payment: state.payments[0].id };
  }
  const denied = (e) => e.code === 'permission-denied';
  const crossChecks = [];
  for (const [me, other] of [[a, b], [b, a]]) {
    const theirs = ledgers[other.uid];
    for (const group of ['items', 'customers', 'invoices', 'payments']) {
      await assert.rejects(getDocs(query(collection(me.db, group), where('ownerId', '==', other.uid))), denied);
      await assert.rejects(getDocs(collection(me.db, group)), denied);
      const id = theirs[group.slice(0, -1)];
      await assert.rejects(getDoc(doc(me.db, group, id)), denied);
      await assert.rejects(updateDoc(doc(me.db, group, id), { ownerId: me.uid }), denied);
      crossChecks.push(`${group}: list, get, update denied`);
    }
    await assert.rejects(updateDoc(doc(me.db, 'items', theirs.item), { quantity: 99, updatedAt: serverTimestamp() }), denied);
    await assert.rejects(getDoc(doc(me.db, 'users', other.uid)), denied);
    await assert.rejects(getDoc(doc(me.db, 'users', other.uid, 'counters', 'invoice')), denied);
    await assert.rejects(setDoc(doc(me.db, 'users', other.uid, 'counters', 'invoice'), { value: 50, updatedAt: serverTimestamp() }), denied);
    // Selling the other shop's stock through the real service fails and writes nothing.
    const notFound = { code: 'shonchoy/not-found' };
    await assert.rejects(me.store.createInvoiceAtomic(me.uid, { items: [{ id: theirs.item, quantity: 4, name: 'x', sku: 'x', price: 1 }],
      customers: [], invoices: [], payments: [] }, { customerName: 'Cross shop', items: [{ itemId: theirs.item, quantity: 1 }], vatRate: 0, paid: false,
      requestId: crypto.randomUUID() }), notFound);
    await assert.rejects(me.store.recordPaymentAtomic(me.uid, { invoices: [], payments: [] },
      { invoiceId: theirs.invoice, method: 'cash', transactionId: 'G3-CROSS', amount: 1 }), notFound);
    await assert.rejects(me.store.adjustInventoryCount(me.uid, { id: theirs.item, quantity: 3 }, 99), notFound);
    await assert.rejects(me.store.cancelInvoiceWithCreditNote(me.uid, { invoiceId: theirs.invoice, reason: 'cross shop', refundMethod: 'cash', requestId: crypto.randomUUID() }), notFound);
    await assert.rejects(me.store.archiveInventoryItem(me.uid, theirs.item), notFound);
    await assert.rejects(me.store.archiveCustomerRecord(me.uid, theirs.customer), notFound);
  }
  for (const owner of [a, b]) {
    const state = await owner.snapshot();
    assert.deepEqual([state.items.length, state.customers.length, state.invoices.length, state.payments.length], [1, 1, 1, 1]);
    assert.equal(state.items[0].quantity, 3);
    assert.equal(state.invoices[0].amountPaid, 100);
  }
  evidence.gates.gate3 = { shops: 2, startedEmpty: Object.keys(empty).length, crossChecks };
});

test('gate 4: export, restore into a separate empty shop, reconcile, then sell again', async () => {
  const source = await shop('gate4');
  const rice = await addItem(source, { name: 'Gate 4 rice', sku: 'G4-RICE', quantity: 10, price: 250 });
  const oil = await addItem(source, { name: 'Gate 4 oil', sku: 'G4-OIL', quantity: 5, price: 500 });
  const first = await source.store.createInvoiceAtomic(source.uid, await source.snapshot(), {
    customerName: 'Gate 4 customer A', items: [{ itemId: rice.id, quantity: 4 }], vatRate: 0, paid: false,
    requestId: crypto.randomUUID(),
  });
  await source.store.recordPaymentAtomic(source.uid, { invoices: [], payments: [] },
    { invoiceId: first.id, method: 'cash', transactionId: 'G4-A1', amount: 400 });
  const second = await source.store.createInvoiceAtomic(source.uid, await source.snapshot(), {
    customerName: 'Gate 4 customer B', items: [{ itemId: oil.id, quantity: 2 }], vatRate: 0, paid: true, paymentMethod: 'bkash',
    transactionId: 'G4-B1', requestId: crypto.randomUUID(),
  });
  // The Account screen export (AccountView handleExportBackup) built from the app's subscribed state.
  const state = await subscribed(source);
  // B-2: the export is schema v2 (services/backupExport.ts), as AccountView builds it.
  const backup = JSON.parse(JSON.stringify(buildBackupExport({
    profile: state.profile, items: state.items, customers: state.customers,
    invoices: state.invoices, payments: state.payments, creditNotes: state.creditNotes,
  })));
  assert.equal(backup.schemaVersion, 2);
  const ledger = (s) => ({
    counts: [s.items.length, s.customers.length, s.invoices.length, s.payments.length],
    numbers: s.invoices.map((i) => i.invoiceNumber).sort(),
    stock: Object.fromEntries(s.items.map((i) => [i.sku, i.quantity])),
    collected: s.invoices.reduce((t, i) => t + collected(i), 0),
    due: s.invoices.reduce((t, i) => t + due(i), 0),
    receipts: s.payments.reduce((t, p) => t + p.amount, 0),
  });
  const before = ledger(state);
  assert.deepEqual(before, { counts: [2, 2, 2, 2], numbers: ['INV-2026-1001', 'INV-2026-1002'],
    stock: { 'G4-RICE': 6, 'G4-OIL': 3 }, collected: 1400, due: 600, receipts: 1400 });
  assert.equal(second.paid, true);

  // Never overwrite: the populated source shop and another owner are refused.
  const sourceAdmin = adminApp({ projectId }, 'gate4-source-' + rand());
  admins.push(sourceAdmin);
  await assert.rejects(restoreLedger(adminStore(sourceAdmin), source.uid, backup), /empty shop ledger/);
  await assert.rejects(restoreLedger(adminStore(sourceAdmin), 'gate4other' + rand(), backup), /belonging to this shop/);

  // A separate, empty destination: its own emulator project under the same rules.
  const destProject = 'demo-restore-' + rand().slice(0, 10);
  const rules = await fetch(`http://${host}/emulator/v1/projects/${projectId}:securityRules`).then((r) => r.json());
  const put = await fetch(`http://${host}/emulator/v1/projects/${destProject}:securityRules`, {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rules: rules.rules ?? rules }),
  });
  assert.equal(put.status, 200, 'the destination must run under firestore.rules');
  const destAdmin = adminApp({ projectId: destProject }, 'gate4-dest-' + rand());
  admins.push(destAdmin);
  const destDb = adminStore(destAdmin);
  for (const group of ['items', 'customers', 'invoices', 'payments']) {
    assert.equal((await destDb.collection(group).where('ownerId', '==', source.uid).get()).size, 0);
  }
  assert.deepEqual(await restoreLedger(destDb, source.uid, backup), { restored: true });
  assert.deepEqual(await restoreLedger(destDb, source.uid, backup), { restored: false });

  const dest = await shop('gate4dest', { project: destProject, uid: source.uid, email: source.email });
  // The follow-up sale goes through a ledger server on the destination project.
  await ledgerFor(destProject);
  const restored = await subscribed(dest);
  const afterRestore = ledger(restored);
  assert.deepEqual(afterRestore, before, 'the restored shop must reconcile with the export');
  // Rules still deny a tampered "restore" through the client on the destination.
  await assert.rejects(setDoc(doc(dest.db, 'users', dest.uid, 'counters', 'invoice'), { value: 1, updatedAt: serverTimestamp() }),
    (e) => e.code === 'permission-denied');

  const next = await dest.store.createInvoiceAtomic(dest.uid, await dest.snapshot(), {
    customerName: 'Gate 4 customer C', items: [{ itemId: rice.id, quantity: 1 }], vatRate: 0, paid: false,
    requestId: crypto.randomUUID(),
  });
  const final = ledger(await dest.snapshot());
  assert.equal(next.invoiceNumber, 'INV-2026-1003');
  assert.deepEqual(final.numbers, ['INV-2026-1001', 'INV-2026-1002', 'INV-2026-1003']);
  assert.equal(final.stock['G4-RICE'], 5);
  assert.equal(new Set(final.numbers).size, final.numbers.length);
  // The source shop is untouched.
  assert.deepEqual(ledger(await source.snapshot()), before);
  evidence.gates.gate4 = { destination: destProject, before, afterRestore, nextInvoice: next.invoiceNumber, afterNextSale: final };
  console.log('gate 4', JSON.stringify(evidence.gates.gate4, null, 1));
});
