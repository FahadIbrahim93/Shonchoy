// Restored (B7) unchanged from the unmerged feat/ledger-b2-followups branch (a6feabc).
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore, connectFirestoreEmulator, doc, runTransaction, serverTimestamp, terminate } from 'firebase/firestore';
import { initializeApp as adminApp, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getFirestore as adminStore, Timestamp } from 'firebase-admin/firestore';
import { createAdminLedgerStore } from '../server/ledger/adminStore.ts';

// B-1 added the server path next to main's browser writes; B-2 closes the
// browser side. An old client still running #32's delete-with-restock must
// never restock an invoice (cancelled by the server or open): the B-2 rules
// deny every client invoice delete and every client quantity write, so the
// whole browser transaction aborts and nothing changes. The transaction below
// is #32's deleteInvoiceWithoutPayments (b77b022) verbatim in its writes;
// the browser store no longer ships it.
const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';
const admin = adminApp({ projectId }, 'admin-coexistence');
const db = adminStore(admin);
const ledger = createAdminLedgerStore(db);

const uid = 'coexist' + crypto.randomUUID().replaceAll('-', '').slice(0, 20);
const client = initializeApp({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
const clientDb = getFirestore(client);
connectFirestoreEmulator(clientDb, '127.0.0.1', Number(host.split(':')[1]), { mockUserToken: { sub: uid, email_verified: true } });
after(async () => { await terminate(clientDb); await deleteApp(client); await deleteAdmin(admin); });

// #32 (b77b022) services/firestoreStore.ts deleteInvoiceWithoutPayments: read
// the invoice and its items, write quantity + updatedAt back, delete the invoice.
async function oldBrowserDeleteWithRestock(invoiceId) {
  await runTransaction(clientDb, async (tx) => {
    const invoiceRef = doc(clientDb, 'invoices', invoiceId);
    const snap = await tx.get(invoiceRef);
    if (!snap.exists()) return;
    const restore = new Map();
    for (const line of snap.data().items) restore.set(line.itemId, (restore.get(line.itemId) || 0) + line.quantity);
    const next = new Map();
    for (const [itemId, qty] of restore) next.set(itemId, (await tx.get(doc(clientDb, 'items', itemId))).data().quantity + qty);
    for (const [itemId, quantity] of next) tx.update(doc(clientDb, 'items', itemId), { quantity, updatedAt: serverTimestamp() });
    tx.delete(invoiceRef);
  });
}

const qty = async (id) => (await db.doc(`items/${id}`).get()).get('quantity');

test('main\'s browser delete cannot restock a server-cancelled invoice or an open one; nothing changes', async () => {
  const now = Timestamp.now();
  await db.doc(`users/${uid}`).set({ uid, invoicePrefix: 'INV-2026', defaultVatRate: 0, createdAt: now, updatedAt: now });
  const itemId = `rice-${uid}`;
  await db.doc(`items/${itemId}`).set({ ownerId: uid, name: 'Rice', sku: 'RICE', category: 'General', quantity: 5, price: 100, lowStockThreshold: 1, createdAt: now, updatedAt: now });

  const cancelled = await ledger.createSale(uid, { requestId: 'co-1', customerName: 'Coexist one', items: [{ itemId, quantity: 2 }], paid: false });
  const open = await ledger.createSale(uid, { requestId: 'co-2', customerName: 'Coexist two', items: [{ itemId, quantity: 1 }], paid: false });
  await ledger.cancelInvoice(uid, { requestId: 'co-cancel', invoiceId: cancelled.invoiceId, reason: 'Returned' });
  assert.equal(await qty(itemId), 4, '5 - 2 - 1 + 2 restocked by the credit note');
  const movementsBefore = (await db.collection('stockMovements').where('ownerId', '==', uid).get()).size;

  for (const id of [cancelled.invoiceId, open.invoiceId]) {
    await assert.rejects(oldBrowserDeleteWithRestock(id), (e) => e.code === 'permission-denied');
    assert.equal((await db.doc(`invoices/${id}`).get()).exists, true, 'the invoice is kept');
  }
  assert.equal(await qty(itemId), 4, 'no double restock');
  assert.equal((await db.collection('stockMovements').where('ownerId', '==', uid).get()).size, movementsBefore);
  assert.equal((await db.doc(`invoices/${cancelled.invoiceId}`).get()).get('cancelled'), true);
});
