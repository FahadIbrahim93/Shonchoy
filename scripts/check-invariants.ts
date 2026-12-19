/**
 * Read-only invariant check for synthetic shops (design §13).
 * Writes nothing. Exit 0 when clean; exit 1 with findings; exit 2 when the
 * input is refused or cannot be read.
 *
 * Emulator mode (unchanged):
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8713 npx tsx scripts/check-invariants.ts
 * Optional: SHONCHOY_INVARIANT_OWNER=<uid> to check one owner only.
 *
 * Offline file mode: checks an owner's backup JSON (Business & Account →
 * Export Backup, v1 or v2). No emulator, no Firebase project, no credentials:
 *   npx tsx scripts/check-invariants.ts --file <backup.json>
 *   npm run check:invariants -- --file=<backup.json>
 */
import { readFileSync } from 'node:fs';
import { checkShopInvariants, type InvariantFinding } from '../domain/invariants.ts';

type Row = Record<string, unknown>;

function usageError(message: string): never {
  console.error(`check-invariants: ${message}`);
  process.exit(2);
}

/** Returns undefined when --file is absent, the path (or '') when present. */
function fileArgument(argv: string[]): string | undefined {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--file') {
      const next = argv[index + 1];
      return next && !next.startsWith('--') ? next : '';
    }
    if (arg.startsWith('--file=')) return arg.slice('--file='.length);
  }
  return undefined;
}

function rowsOf(value: unknown, label: string, required: boolean): Row[] {
  if (value === undefined && !required) return [];
  if (!Array.isArray(value) || value.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) {
    throw new Error(`The backup's ${label} list is missing or not readable.`);
  }
  return value as Row[];
}

export type BackupCheckResult = {
  ok: boolean;
  source: 'file';
  version: number;
  counts: { items: number; customers: number; invoices: number; payments: number; creditNotes: number };
  findings: InvariantFinding[];
  notChecked: string[];
};

/**
 * Runs the ledger invariants on a parsed backup file, offline.
 * A backup export carries no stock movements and no invoice counter, so those
 * checks run only when the file happens to include them; otherwise they are
 * listed under notChecked. Summary counts, when present, must match the lists,
 * which catches a truncated or hand-edited file.
 */
export function checkBackupFile(backup: unknown): BackupCheckResult {
  if (!backup || typeof backup !== 'object' || Array.isArray(backup)) {
    throw new Error('The file is not a Shonchoy backup.');
  }
  const b = backup as Row;
  const version = b.version === undefined ? 1 : Number(b.version);
  if (version !== 1 && version !== 2) {
    throw new Error(`Unknown backup version ${String(b.version)}.`);
  }
  const profile = b.businessProfile;
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    throw new Error('The file is not a Shonchoy backup (businessProfile is missing).');
  }
  const items = rowsOf(b.items, 'items', true);
  const customers = rowsOf(b.customers, 'customers', true);
  const invoices = rowsOf(b.invoices, 'invoices', true);
  const payments = rowsOf(b.payments, 'payments', true);
  const creditNotes = rowsOf(b.creditNotes, 'credit notes', false);
  const movements = b.stockMovements === undefined ? null : rowsOf(b.stockMovements, 'stock movements', false);
  const counters = b.counters && typeof b.counters === 'object' ? (b.counters as Row) : {};
  const invoiceCounter =
    typeof counters.invoice === 'number' && Number.isFinite(counters.invoice) ? counters.invoice : null;

  const ownerId = typeof (profile as Row).uid === 'string' ? String((profile as Row).uid) : '';
  const findings: InvariantFinding[] = checkShopInvariants({
    ownerId,
    invoices: invoices as never,
    // Receipts still under review are not counted as collected.
    payments: payments.filter((p) => p.status === undefined || p.status === 'completed') as never,
    items: items as never,
    movements: (movements ?? []) as never,
    invoiceCounter,
  }).map((finding) => ({ ...finding }));

  const summary = b.summary && typeof b.summary === 'object' ? (b.summary as Row) : null;
  if (summary) {
    const lists: Array<[string, Row[]]> = [
      ['itemsCount', items],
      ['customersCount', customers],
      ['invoicesCount', invoices],
      ['paymentsCount', payments],
      ['creditNotesCount', creditNotes],
    ];
    for (const [key, list] of lists) {
      if (typeof summary[key] === 'number' && summary[key] !== list.length) {
        findings.push({
          code: 'backup-summary-mismatch',
          message: `The summary says ${key} ${summary[key]} but the file holds ${list.length}.`,
          ref: key,
        });
      }
    }
  }

  const notChecked: string[] = [];
  if (movements === null) notChecked.push('stock-movement-chain');
  if (invoiceCounter === null) notChecked.push('invoice-counter');

  return {
    ok: findings.length === 0,
    source: 'file',
    version,
    counts: {
      items: items.length,
      customers: customers.length,
      invoices: invoices.length,
      payments: payments.length,
      creditNotes: creditNotes.length,
    },
    findings,
    notChecked,
  };
}

function runOnFile(path: string): void {
  if (!path) usageError('--file needs a path to a backup JSON file.');
  let result: BackupCheckResult;
  try {
    result = checkBackupFile(JSON.parse(readFileSync(path, 'utf8')));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    const reason = code === 'ENOENT' ? 'The file does not exist.' : (error as Error).message;
    console.error(`check-invariants: cannot check ${path}: ${reason}`);
    process.exit(2);
  }
  const output = JSON.stringify(result, null, 2);
  if (result.ok) console.log(output);
  else console.error(output);
  process.exit(result.ok ? 0 : 1);
}

async function runOnEmulator(): Promise<void> {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host || !/^127\.0\.0\.1:\d+$/.test(host)) {
    console.error(
      'Refusing to run without a loopback FIRESTORE_EMULATOR_HOST. To check a backup offline, pass --file <backup.json>.'
    );
    process.exit(2);
  }

  // Loaded only in emulator mode so file mode never touches the Firebase SDK.
  const { initializeApp, getApps, deleteApp } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');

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
}

const filePath = fileArgument(process.argv.slice(2));
if (filePath !== undefined) runOnFile(filePath);
else await runOnEmulator();
