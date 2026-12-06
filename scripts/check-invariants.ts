/**
 * Read-only invariant check for synthetic emulator shops (design §13).
 * Writes nothing. Exit 0 when clean; exit 1 with findings otherwise.
 *
 * Usage:
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8713 npx tsx scripts/check-invariants.ts
 * Optional: SHONCHOY_INVARIANT_OWNER=<uid> to check one owner only.
 */
import { initializeApp, getApps, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { checkShopInvariants } from '../domain/invariants.ts';

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host || !/^127\.0\.0\.1:\d+$/.test(host)) {
  console.error('Refusing to run without a loopback FIRESTORE_EMULATOR_HOST.');
  process.exit(2);
}

const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'demo-shonchoy';
const onlyOwner = process.env.SHONCHOY_INVARIANT_OWNER || '';
const createdApp = getApps().length === 0;
const app = createdApp ? initializeApp({ projectId }) : getApps()[0];
const db = getFirestore(app);

async function listOwners(): Promise<string[]> {
  if (onlyOwner) return [onlyOwner];
  const snap = await db.collection('users').get();
  const ids = snap.docs.map((doc) => doc.id);
  if (ids.length) return ids;
  const items = await db.collection('items').select('ownerId').get();
  return [...new Set(items.docs.map((doc) => String(doc.data().ownerId || '')).filter(Boolean))];
}

async function shopSnapshot(ownerId: string) {
  const [invoices, payments, items, movements, counter] = await Promise.all([
    db.collection('invoices').where('ownerId', '==', ownerId).get(),
    db.collection('payments').where('ownerId', '==', ownerId).get(),
    db.collection('items').where('ownerId', '==', ownerId).get(),
    db.collection('stockMovements').where('ownerId', '==', ownerId).get(),
    db.doc(`users/${ownerId}/counters/invoice`).get(),
  ]);
  return {
    ownerId,
    invoices: invoices.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
    payments: payments.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
    items: items.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
    movements: movements.docs.map((doc) => ({ id: doc.id, ...doc.data() })),
    invoiceCounter: counter.exists ? Number(counter.data()?.value) : null,
  };
}

const ownerIds = await listOwners();
const findings = [];
for (const ownerId of ownerIds) {
  const shop = await shopSnapshot(ownerId);
  for (const finding of checkShopInvariants(shop)) {
    findings.push({ ownerId, ...finding });
  }
}

if (findings.length) {
  console.error(JSON.stringify({ ok: false, findings }, null, 2));
  if (createdApp) await deleteApp(app).catch(() => undefined);
  process.exit(1);
}

console.log(JSON.stringify({ ok: true, ownersChecked: ownerIds.length }));
if (createdApp) await deleteApp(app).catch(() => undefined);
