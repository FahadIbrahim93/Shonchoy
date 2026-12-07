// Shared Admin SDK harness for B-2 emulator suites. Synthetic owners only.
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { createAdminLedgerStore } from '../server/ledger/adminStore.ts';

const projectId = 'demo-shonchoy';

export function createAdminLedger(label = 'ledger', options = {}) {
  const name = `${label}-${crypto.randomUUID()}`;
  const app = initializeApp({ projectId: options.projectId || projectId }, name);
  const db = getFirestore(app);
  return {
    app,
    db,
    store: createAdminLedgerStore(db),
    async dispose() {
      await deleteApp(app).catch(() => undefined);
    },
  };
}

export async function seedOwnerProfile(db, uid, invoicePrefix = 'INV-2026') {
  await db.doc(`users/${uid}`).set({
    uid,
    email: `${uid}@shonchoy.test`,
    displayName: 'Synthetic Owner',
    role: 'owner',
    onboardingCompleted: true,
    invoicePrefix,
  });
}

export async function seedItem(db, ownerId, fields) {
  const ref = db.collection('items').doc();
  await ref.set({
    ownerId,
    name: fields.name,
    sku: fields.sku,
    category: fields.category || 'Synthetic',
    quantity: fields.quantity,
    price: fields.price,
    lowStockThreshold: fields.lowStockThreshold ?? 1,
    archived: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return { id: ref.id, ...fields, category: fields.category || 'Synthetic' };
}
