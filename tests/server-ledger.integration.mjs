import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { spawnSync } from 'node:child_process';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore, connectFirestoreEmulator, doc, getDoc, terminate } from 'firebase/firestore';
import { initializeApp as adminApp, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getFirestore as adminStore, Timestamp } from 'firebase-admin/firestore';
import { adminLedgerStore } from '../server/ledger/adminStore.ts';
import { createSale, recordPayment } from '../server/ledger/ledger.ts';
import { adjustStock, archive, cancelInvoice, createItem } from '../server/ledger/corrections.ts';
import { checkShop } from '../scripts/check-invariants.ts';

// B-1 server ledger on the Admin SDK path against a disposable emulator.
// Synthetic shops only. Browser rules are unchanged in B-1; the client reads
// at the end show server-written documents stay readable by their owner.
const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';
const port = Number(host.split(':')[1]);
const admin = adminApp({ projectId }, 'admin-server-ledger');
const db = adminStore(admin);
const store = adminLedgerStore(db);
const clients = [];
after(async () => {
  for (const { app, db: clientDb } of clients) { await terminate(clientDb); await deleteApp(app); }
  await deleteAdmin(admin);
});

let buyer = 0;
const sale = (overrides = {}) => ({ requestId: `req-${crypto.randomUUID()}`, customerName: `Synthetic ${++buyer}`, items: [{ itemId: 'rice', quantity: 1 }], paid: false, ...overrides });

async function shop(prefix, { quantity = 5, price = 250, vat = 0, legacyInvoices = [] } = {}) {
  const uid = prefix + crypto.randomUUID().replaceAll('-', '').slice(0, 20);
  const now = Timestamp.now();
  await db.doc(`users/${uid}`).set({ uid, invoicePrefix: 'INV-2026', defaultVatRate: vat, createdAt: now, updatedAt: now });
  const itemId = `rice-${uid}`;
  await db.doc(`items/${itemId}`).set({ ownerId: uid, name: 'Rice', sku: 'RICE', category: 'General', quantity, price, lowStockThreshold: 1, createdAt: now, updatedAt: now });
  for (const n of legacyInvoices) {
    await db.doc(`invoices/legacy-${uid}-${n}`).set({
      ownerId: uid, invoiceNumber: `INV-2026-${n}`, customerId: `c-${uid}`, customerName: 'Legacy', customerPhone: '', customerAddress: '',
      items: [], subtotal: 0, vatRate: 0, vat: 0, total: 0, paid: false, paymentMethod: '', createdAt: now, updatedAt: now,
    });
  }
  return { uid, itemId, line: (quantity) => [{ itemId, quantity }] };
}
const qty = async (itemId) => (await db.doc(`items/${itemId}`).get()).get('quantity');
const ownerRows = async (collection, uid) => (await db.collection(collection).where('ownerId', '==', uid).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const invariantsClean = async (uid) => assert.deepEqual(await checkShop(db, uid), [], `invariants for ${uid}`);

test('one of two concurrent 4-of-5 sales commits; stock ends at 1 and the loser gets insufficient-stock', async () => {
  const s = await shop('race');
  const attempts = await Promise.allSettled([
    createSale(store, s.uid, sale({ items: s.line(4) })),
    createSale(store, s.uid, sale({ items: s.line(4) })),
  ]);
  assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 1);
  assert.equal(attempts.find((a) => a.status === 'rejected').reason.code, 'shonchoy/insufficient-stock');
  assert.equal(await qty(s.itemId), 1);
  await invariantsClean(s.uid);
});

test('a payment retry creates no duplicate receipt, and an overpayment is refused', async () => {
  const s = await shop('pay');
  const inv = await createSale(store, s.uid, sale({ items: s.line(2) }));
  const body = { invoiceId: inv.id, method: 'bkash', transactionId: 'BK-RETRY-1', amount: 200 };
  const [a, b] = await Promise.all([recordPayment(store, s.uid, body), recordPayment(store, s.uid, { ...body })]);
  assert.equal(a.paymentId, b.paymentId);
  assert.equal((await ownerRows('payments', s.uid)).length, 1);
  await assert.rejects(recordPayment(store, s.uid, { invoiceId: inv.id, method: 'cash', transactionId: 'OVER', amount: 300.01 }),
    { code: 'shonchoy/payment-exceeds-due' });
  await assert.rejects(recordPayment(store, s.uid, { ...body, amount: 201 }), { code: 'shonchoy/payment-conflict' });
  await invariantsClean(s.uid);
});

test('three concurrent first sales on a ledger holding 1001-1003 with no counter mint exactly 1004-1006, over 20 fresh shops', async () => {
  let failures = 0;
  const report = [];
  for (let round = 0; round < 20; round++) {
    const s = await shop(`first${round}-`, { quantity: 50, legacyInvoices: [1001, 1002, 1003] });
    const results = await Promise.allSettled([0, 1, 2].map(() => createSale(store, s.uid, sale({ items: s.line(1) }))));
    const numbers = results.filter((r) => r.status === 'fulfilled').map((r) => r.value.invoiceNumber).sort();
    const ok = numbers.join() === 'INV-2026-1004,INV-2026-1005,INV-2026-1006'
      && (await db.doc(`users/${s.uid}/counters/invoice`).get()).get('value') === 6;
    if (!ok) {
      failures++;
      report.push({ round, numbers, errors: results.filter((r) => r.status === 'rejected').map((r) => `${r.reason?.code ?? ''} ${r.reason?.message ?? r.reason}`) });
    }
  }
  console.log(JSON.stringify({ event: 'first-sale-loop', shops: 20, salesPerShop: 3, failures, report }));
  assert.equal(failures, 0, JSON.stringify(report));
});

test('cancel unpaid and cancel paid: stock back to 5, invoice kept and cancelled, numbered CNs, receipts kept, refund method recorded', async () => {
  const s = await shop('cancel');
  const unpaid = await createSale(store, s.uid, sale({ items: s.line(2) }));
  assert.equal(await qty(s.itemId), 3);
  const cn1 = await cancelInvoice(store, s.uid, { requestId: 'cancel-unpaid', invoiceId: unpaid.id, reason: 'Returned unopened' });
  assert.equal(cn1.number, 'CN-1001');
  assert.equal(await qty(s.itemId), 5);
  const paid = await createSale(store, s.uid, sale({ items: s.line(2), paid: true, paymentMethod: 'nagad' }));
  const cn2 = await cancelInvoice(store, s.uid, { requestId: 'cancel-paid', invoiceId: paid.id, reason: 'Wrong size', refundMethod: 'nagad' });
  assert.deepEqual([cn2.number, cn2.collected, cn2.refundMethod], ['CN-1002', 500, 'nagad']);
  assert.equal(await qty(s.itemId), 5);
  for (const id of [unpaid.id, paid.id]) {
    const inv = await db.doc(`invoices/${id}`).get();
    assert.equal(inv.exists, true, 'invoices are never deleted');
    assert.equal(inv.get('cancelled'), true);
  }
  assert.equal((await ownerRows('payments', s.uid)).length, 1, 'the receipt is kept');
  assert.equal((await db.doc(`users/${s.uid}/counters/creditNote`).get()).get('value'), 2);
  await assert.rejects(cancelInvoice(store, s.uid, { requestId: 'cancel-again', invoiceId: paid.id, reason: 'Again' }), { code: 'shonchoy/invoice-cancelled' });
  await invariantsClean(s.uid);
});

test('cancel of a legacy invoice with a deleted item skips that restock, records it and issues the CN; archived items restock', async () => {
  const s = await shop('legacy');
  const now = Timestamp.now();
  await db.doc(`invoices/old-${s.uid}`).set({
    ownerId: s.uid, invoiceNumber: 'INV-2026-1001', customerId: 'c', customerName: 'Legacy', customerPhone: '', customerAddress: '',
    items: [{ itemId: s.itemId, name: 'Rice', sku: 'RICE', quantity: 1, price: 250 }, { itemId: `gone-${s.uid}`, name: 'Gone', sku: 'GONE', quantity: 3, price: 10 }],
    subtotal: 280, vatRate: 0, vat: 0, total: 280, paid: false, paymentMethod: '', createdAt: now, updatedAt: now,
  });
  await archive(store, s.uid, 'items', { requestId: 'arch', id: s.itemId });
  const cn = await cancelInvoice(store, s.uid, { requestId: 'c-legacy', invoiceId: `old-${s.uid}`, reason: 'Legacy return' });
  assert.equal(cn.number, 'CN-1001');
  assert.deepEqual(cn.skippedRestock, [{ itemId: `gone-${s.uid}`, sku: 'GONE', quantity: 3 }]);
  assert.equal(await qty(s.itemId), 6);
  const events = await ownerRows('auditEvents', s.uid);
  assert.deepEqual(events.find((e) => e.action === 'cancel').summary.skippedRestock, cn.skippedRestock);
  await invariantsClean(s.uid);
});

test('a stock count racing a sale is refused or lands first; deltas compose; the sale is never un-sold', async () => {
  for (let round = 0; round < 5; round++) {
    const s = await shop(`adj${round}-`);
    const [sold, counted] = await Promise.allSettled([
      createSale(store, s.uid, sale({ items: s.line(1) })),
      adjustStock(store, s.uid, { requestId: `count-${round}`, itemId: s.itemId, kind: 'count', expectedFrom: 5, quantity: 8 }),
    ]);
    assert.equal(sold.status, 'fulfilled');
    const after = await qty(s.itemId);
    if (counted.status === 'fulfilled') assert.equal(after, 7);
    else { assert.equal(counted.reason.code, 'shonchoy/stock-changed'); assert.equal(after, 4); }
    await adjustStock(store, s.uid, { requestId: `dmg-${round}`, itemId: s.itemId, kind: 'damage', delta: -1 });
    assert.equal(await qty(s.itemId), after - 1);
    await invariantsClean(s.uid);
  }
});

test('the same key with a different payload is refused on every keyed route', async () => {
  const s = await shop('keys');
  const inv = await createSale(store, s.uid, sale({ requestId: 'k-sale', customerName: 'Key Buyer', items: s.line(1) }));
  await assert.rejects(createSale(store, s.uid, { requestId: 'k-sale', customerName: 'Key Buyer', items: s.line(2), paid: false }), { code: 'shonchoy/key-conflict' });
  await adjustStock(store, s.uid, { requestId: 'k-stock', itemId: s.itemId, kind: 'received', delta: 1 });
  await assert.rejects(adjustStock(store, s.uid, { requestId: 'k-stock', itemId: s.itemId, kind: 'received', delta: 2 }), { code: 'shonchoy/key-conflict' });
  const row = { requestId: 'k-item', name: 'Oil', sku: 'oil-1', price: 99.5, quantity: 4 };
  const [a, b] = await Promise.all([createItem(store, s.uid, row), createItem(store, s.uid, { ...row })]);
  assert.equal(a.itemId, b.itemId);
  assert.equal((await ownerRows('items', s.uid)).length, 2, 'a CSV retry does not create a second item');
  assert.equal((await ownerRows('stockMovements', s.uid)).filter((m) => m.itemId === a.itemId).length, 1);
  await assert.rejects(createItem(store, s.uid, { ...row, quantity: 5 }), { code: 'shonchoy/key-conflict' });
  await archive(store, s.uid, 'items', { requestId: 'k-arch', id: a.itemId });
  await assert.rejects(archive(store, s.uid, 'customers', { requestId: 'k-arch', id: inv.customerId }), { code: 'shonchoy/key-conflict' });
  await cancelInvoice(store, s.uid, { requestId: 'k-cancel', invoiceId: inv.id, reason: 'First reason' });
  await assert.rejects(cancelInvoice(store, s.uid, { requestId: 'k-cancel', invoiceId: inv.id, reason: 'Other reason' }), { code: 'shonchoy/key-conflict' });
  await invariantsClean(s.uid);
});

test('a counter ahead of the highest invoice is advanced, never reduced', async () => {
  const s = await shop('ahead', { legacyInvoices: [1001] });
  await db.doc(`users/${s.uid}/counters/invoice`).set({ value: 9, updatedAt: Timestamp.now() });
  const inv = await createSale(store, s.uid, sale({ items: s.line(1) }));
  assert.equal(inv.invoiceNumber, 'INV-2026-1010');
  assert.equal((await db.doc(`users/${s.uid}/counters/invoice`).get()).get('value'), 10);
});

test('every operation writes its movement and audit event in the same transaction', async () => {
  const s = await shop('audit', { vat: 5 });
  const inv = await createSale(store, s.uid, sale({ items: s.line(2) }));
  assert.deepEqual([inv.vatRate, inv.vat, inv.total], [5, 25, 525]);
  await recordPayment(store, s.uid, { invoiceId: inv.id, method: 'cash', transactionId: 'A-1', amount: 25 });
  await adjustStock(store, s.uid, { requestId: 'aud-adj', itemId: s.itemId, kind: 'received', delta: 4 });
  await cancelInvoice(store, s.uid, { requestId: 'aud-cn', invoiceId: inv.id, reason: 'Audit check', refundMethod: 'cash' });
  const actions = (await ownerRows('auditEvents', s.uid)).map((e) => e.action).sort();
  assert.deepEqual(actions, ['cancel', 'payment', 'sale', 'stock-adjust']);
  const kinds = (await ownerRows('stockMovements', s.uid)).sort((a, b) => a.seq - b.seq).map((m) => [m.kind, m.from, m.to]);
  assert.deepEqual(kinds, [['opening', 0, 5], ['sale', 5, 3], ['adjust', 3, 7], ['cancel', 7, 9]]);
  await invariantsClean(s.uid);

  // The owner's browser can still read what the server wrote (rules unchanged in B-1).
  const app = initializeApp({ projectId, apiKey: 'demo', appId: 'demo' }, `reader-${s.uid}`);
  const clientDb = getFirestore(app);
  connectFirestoreEmulator(clientDb, '127.0.0.1', port, { mockUserToken: { sub: s.uid, email_verified: true } });
  clients.push({ app, db: clientDb });
  const seen = await getDoc(doc(clientDb, 'invoices', inv.id));
  assert.equal(seen.get('total'), 525);
  assert.equal(seen.get('cancelled'), true);
  assert.equal((await getDoc(doc(clientDb, 'items', s.itemId))).get('quantity'), 9);
});

test('the read-only invariant script passes on these fixtures and flags a broken one', async () => {
  const broken = await shop('broken');
  await db.doc(`invoices/bad-${broken.uid}`).set({
    ownerId: broken.uid, invoiceNumber: 'INV-2026-1001', customerId: 'c', customerName: 'Bad', items: [{ itemId: 'x', quantity: 1, price: 10 }],
    subtotal: 10, vatRate: 0, vat: 0, total: 12, paid: false, createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
  });
  const env = { ...process.env, GCLOUD_PROJECT: projectId };
  const flagged = spawnSync(process.execPath, ['scripts/check-invariants.ts', `--owner=${broken.uid}`], { env, encoding: 'utf8' });
  assert.equal(flagged.status, 1);
  assert.match(flagged.stdout, /"rule":"totals-add-up"/);
  await db.doc(`invoices/bad-${broken.uid}`).delete();
  await db.doc(`users/${broken.uid}`).delete();
  const all = spawnSync(process.execPath, ['scripts/check-invariants.ts'], { env, encoding: 'utf8' });
  for (const line of all.stdout.trim().split('\n')) console.log(`check-invariants: ${line}`);
  assert.equal(all.status, 0, all.stdout + all.stderr);
  assert.match(all.stdout, /"event":"ledger-invariant-summary","shops":\d+,"violations":0/);
});
