import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { registerHooks } from 'node:module';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore, connectFirestoreEmulator, terminate } from 'firebase/firestore';
import { initializeApp as adminApp, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getFirestore as adminStore, Timestamp } from 'firebase-admin/firestore';
import { adminLedgerStore } from '../server/ledger/adminStore.ts';
import { createSale } from '../server/ledger/ledger.ts';
import { cancelInvoice } from '../server/ledger/corrections.ts';

// B-1 is additive and the browser rules are unchanged, so both write paths can
// meet on the same shop. Main's browser delete (#32) restores stock; it must
// never restock an invoice the server already cancelled (a double restock).
// The unchanged rules refuse it because a server-touched item carries
// server-only fields, so the whole browser transaction aborts.
const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';
const admin = adminApp({ projectId }, 'admin-coexistence');
const db = adminStore(admin);
const ledger = adminLedgerStore(db);

const uid = 'coexist' + crypto.randomUUID().replaceAll('-', '').slice(0, 20);
const client = initializeApp({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
const clientDb = getFirestore(client);
connectFirestoreEmulator(clientDb, '127.0.0.1', Number(host.split(':')[1]), { mockUserToken: { sub: uid, email_verified: true } });
globalThis.coexistFixture = { db: clientDb, auth: {}, OperationType: {}, handleFirestoreError(e) { throw e; } };
registerHooks({ resolve(spec, ctx, next) {
  if (spec === './firebase' && ctx.parentURL?.endsWith('firestoreStore.ts')) return {
    url: 'data:text/javascript,export const {db,auth,OperationType,handleFirestoreError}=globalThis.coexistFixture', shortCircuit: true };
  return next(spec, ctx);
} });
const browser = await import('../services/firestoreStore.ts');
after(async () => { await terminate(clientDb); await deleteApp(client); await deleteAdmin(admin); });

const qty = async (id) => (await db.doc(`items/${id}`).get()).get('quantity');
const invoiceFor = async (id) => ({ id, ...(await db.doc(`invoices/${id}`).get()).data(), paid: false, amountPaid: 0 });

test('main\'s browser delete cannot restock a server-cancelled invoice or a server-touched item; nothing changes', async () => {
  const now = Timestamp.now();
  await db.doc(`users/${uid}`).set({ uid, invoicePrefix: 'INV-2026', defaultVatRate: 0, createdAt: now, updatedAt: now });
  const itemId = `rice-${uid}`;
  await db.doc(`items/${itemId}`).set({ ownerId: uid, name: 'Rice', sku: 'RICE', category: 'General', quantity: 5, price: 100, lowStockThreshold: 1, createdAt: now, updatedAt: now });

  const cancelled = await createSale(ledger, uid, { requestId: 'co-1', customerName: 'Coexist one', items: [{ itemId, quantity: 2 }], paid: false });
  const open = await createSale(ledger, uid, { requestId: 'co-2', customerName: 'Coexist two', items: [{ itemId, quantity: 1 }], paid: false });
  await cancelInvoice(ledger, uid, { requestId: 'co-cancel', invoiceId: cancelled.id, reason: 'Returned' });
  assert.equal(await qty(itemId), 4, '5 - 2 - 1 + 2 restocked by the credit note');
  const movementsBefore = (await db.collection('stockMovements').where('ownerId', '==', uid).get()).size;

  for (const id of [cancelled.id, open.id]) {
    await assert.rejects(browser.deleteInvoiceWithoutPayments(await invoiceFor(id), []), (e) => e.code === 'permission-denied');
    assert.equal((await db.doc(`invoices/${id}`).get()).exists, true, 'the invoice is kept');
  }
  assert.equal(await qty(itemId), 4, 'no double restock');
  assert.equal((await db.collection('stockMovements').where('ownerId', '==', uid).get()).size, movementsBefore);
  assert.equal((await db.doc(`invoices/${cancelled.id}`).get()).get('cancelled'), true);
});
