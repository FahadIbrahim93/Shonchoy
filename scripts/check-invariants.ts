// Read-only ledger check (design §13 step 1). It never writes.
//
// Offline, on an owner's JSON backup (Business & Account → Export Backup, v1 or
// v2). No Firebase access or credentials; use it to verify a staging shop
// before and after a rollback, or a backup before a restore:
//
//   node scripts/check-invariants.ts --file=<backup.json>
//
// On the emulator, through the Admin SDK, every shop (or one, with --owner=<uid>):
//
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8713 GCLOUD_PROJECT=demo-shonchoy node scripts/check-invariants.ts [--owner=<uid>]
//
// It prints one JSON line per violation, then a summary line, and exits 1 when
// any invariant fails (2 when the input can't be read). The emulator mode
// refuses to run without FIRESTORE_EMULATOR_HOST: running it against staging
// needs a separate approval (and then an explicit --hosted flag with the #25 guard).
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { readFileSync } from 'node:fs';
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

type Row = Record<string, unknown> & { id: string };
const rowsOf = (value: unknown, label: string): Row[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((row) => !row || typeof row !== 'object' || typeof (row as Row).id !== 'string')) {
    throw new Error(`The backup's ${label} list is not readable.`);
  }
  return value as Row[];
};

export interface BackupCheck {
  owner: string;
  schemaVersion: number;
  violations: Violation[];
  /** What an export cannot prove: it carries no stock movements. */
  notChecked: string[];
}

/**
 * Runs the ledger invariants on a parsed backup file (v1 or v2), offline.
 * The stock-movement chain is not in an export, so it is reported as not
 * checked; everything else (receipts, totals, paid flags, credit notes,
 * numbering, counters, negative stock) is.
 */
export function checkBackup(backup: unknown): BackupCheck {
  if (!backup || typeof backup !== 'object' || Array.isArray(backup)) throw new Error('The file is not a Shonchoy backup.');
  const b = backup as Record<string, unknown>;
  if (!Array.isArray(b.invoices) || !Array.isArray(b.payments) || !Array.isArray(b.items)) {
    throw new Error('The file is not a Shonchoy backup (items, invoices and payments are required).');
  }
  const schemaVersion = b.schemaVersion === undefined ? 1 : Number(b.schemaVersion);
  if (schemaVersion !== 1 && schemaVersion !== 2) throw new Error(`Unknown backup schema version ${String(b.schemaVersion)}.`);
  const counters = (b.counters && typeof b.counters === 'object' ? b.counters : {}) as Record<string, unknown>;
  const counter = (value: unknown) => (typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined);
  const snapshot = {
    invoices: rowsOf(b.invoices, 'invoices'),
    payments: rowsOf(b.payments, 'payments'),
    creditNotes: rowsOf(b.creditNotes, 'credit notes'),
    items: rowsOf(b.items, 'items'),
    stockMovements: [] as Row[],
    invoiceCounter: counter(counters.invoice),
    creditNoteCounter: counter(counters.creditNote),
  };
  // Items in an export carry no movement fields, so the chain check skips them.
  const violations = checkLedger({ ...snapshot, items: snapshot.items.map(({ lastMovementId: _l, movementSeq: _m, ...item }) => item as Row) });
  // A truncated or hand-edited file: the summary counts must match the lists.
  const summary = (b.summary && typeof b.summary === 'object' ? b.summary : {}) as Record<string, unknown>;
  const lists: [string, unknown[]][] = [
    ['itemsCount', snapshot.items], ['invoicesCount', snapshot.invoices], ['paymentsCount', snapshot.payments],
    ['creditNotesCount', snapshot.creditNotes], ['customersCount', Array.isArray(b.customers) ? b.customers : []],
  ];
  for (const [key, list] of lists) {
    if (typeof summary[key] === 'number' && summary[key] !== list.length) {
      violations.push({ rule: 'backup-summary-mismatch', entity: key, message: `The summary says ${summary[key]} but the file holds ${list.length}.` });
    }
  }
  const profile = (b.businessProfile && typeof b.businessProfile === 'object' ? b.businessProfile : {}) as Record<string, unknown>;
  return {
    owner: typeof profile.uid === 'string' ? profile.uid : '',
    schemaVersion,
    violations,
    notChecked: ['stock-movements-chain'],
  };
}

function runOnFile(path: string) {
  let result: BackupCheck;
  try {
    result = checkBackup(JSON.parse(readFileSync(path, 'utf8')));
  } catch (error) {
    console.error(`check-invariants: ${(error as Error).message}`);
    process.exitCode = 2;
    return;
  }
  // No owner id or customer detail is printed: rules, entities (invoice/CN numbers, SKUs) and counts only.
  for (const v of result.violations) console.log(JSON.stringify({ severity: 'ERROR', event: 'ledger-invariant', source: 'backup', ...v }));
  console.log(JSON.stringify({
    severity: result.violations.length ? 'ERROR' : 'INFO', event: 'ledger-invariant-summary', source: 'backup',
    schemaVersion: result.schemaVersion, violations: result.violations.length, notChecked: result.notChecked,
  }));
  process.exitCode = result.violations.length ? 1 : 0;
}

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.replace(/^--/, '').split('=');
    return [key, rest.join('=')];
  }));
  if (args.file) return runOnFile(args.file);
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    console.error('check-invariants: FIRESTORE_EMULATOR_HOST is required for the emulator mode. To check a backup offline, pass --file=<backup.json>.');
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
