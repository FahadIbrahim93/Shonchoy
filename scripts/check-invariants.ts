// Read-only ledger check (design §13 step 1). Reads every shop (or one, with
// --owner=<uid>) through the Admin SDK and prints one JSON line per violation,
// then a summary line. Exits 1 when any invariant fails. It never writes.
//
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8713 GCLOUD_PROJECT=demo-shonchoy node scripts/check-invariants.ts [--owner=<uid>]
//
// It refuses to run without FIRESTORE_EMULATOR_HOST: running it against staging
// needs a separate approval (and then an explicit --hosted flag with the #25 guard).
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { checkLedger, type Violation } from '../domain/invariants.ts';

export async function checkShop(db: Firestore, uid: string): Promise<Violation[]> {
  const rows = async (collection: string) =>
    (await db.collection(collection).where('ownerId', '==', uid).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const [invoices, payments, creditNotes, items, stockMovements, counter, cnCounter] = await Promise.all([
    rows('invoices'), rows('payments'), rows('creditNotes'), rows('items'), rows('stockMovements'),
    db.doc(`users/${uid}/counters/invoice`).get(), db.doc(`users/${uid}/counters/creditNote`).get(),
  ]);
  return checkLedger({
    invoices, payments, creditNotes, items, stockMovements,
    invoiceCounter: counter.exists ? Number(counter.get('value')) : undefined,
    creditNoteCounter: cnCounter.exists ? Number(cnCounter.get('value')) : undefined,
  });
}

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, '').split('=')));
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    console.error('check-invariants: FIRESTORE_EMULATOR_HOST is required (emulator fixtures only in B-1).');
    process.exit(2);
  }
  const app = getApps()[0] ?? initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-shonchoy' });
  const db = getFirestore(app);
  const shops = args.owner ? [args.owner] : (await db.collection('users').listDocuments()).map((ref) => ref.id);
  let failures = 0;
  for (const uid of shops) {
    for (const v of await checkShop(db, uid)) {
      failures += 1;
      console.log(JSON.stringify({ severity: 'ERROR', event: 'ledger-invariant', owner: uid, ...v }));
    }
  }
  console.log(JSON.stringify({ severity: failures ? 'ERROR' : 'INFO', event: 'ledger-invariant-summary', shops: shops.length, violations: failures }));
  process.exitCode = failures ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
