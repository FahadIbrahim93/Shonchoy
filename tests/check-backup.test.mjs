// Follow-up F4: the read-only invariant check runs offline on an owner's backup
// file (no Firebase, no credentials), so a staging rollback can be verified from
// exports taken before and after. Synthetic records only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { checkBackup } = await import('../scripts/check-invariants.ts');
const { buildBackupExport } = await import('../services/backupExport.ts');

const uid = 'offline-owner-7f3a';
const at = '2026-12-05T04:00:00.000Z';
const line = (quantity, price) => ({ itemId: 'rice', name: 'Rice', sku: 'RICE', quantity, price });
function backup() {
  return JSON.parse(JSON.stringify(buildBackupExport({
    exportedAt: at,
    profile: { uid, businessName: 'Synthetic Shop' },
    items: [{ id: 'rice', name: 'Rice', sku: 'RICE', category: 'Grocery', quantity: 7, price: 100, lowStockThreshold: 1, updatedAt: at }],
    customers: [{ id: 'c1', name: 'Buyer', phone: '01700000041', currentAddress: '', addressHistory: [], createdAt: at, updatedAt: at }],
    invoices: [
      { id: 'i1', invoiceNumber: 'INV-2026-1001', customerId: 'c1', customerName: 'Buyer', items: [line(2, 100)],
        subtotal: 200, vatRate: 5, vat: 10, total: 210, amountPaid: 100, paid: false, createdAt: at },
      { id: 'i2', invoiceNumber: 'INV-2026-1002', customerId: 'c1', customerName: 'Buyer', items: [line(1, 100)],
        subtotal: 100, vatRate: 0, vat: 0, total: 100, amountPaid: 100, paid: true, paymentMethod: 'bkash', createdAt: at,
        cancelled: true, cancelledAt: at, creditNoteId: 'n1', creditNoteNumber: 'CN-1001' },
    ],
    payments: [
      { id: 'p1', invoiceId: 'i1', invoiceNumber: 'INV-2026-1001', customerName: 'Buyer', method: 'cash', transactionId: 'T-1', amount: 100, status: 'completed', createdAt: at },
      { id: 'p2', invoiceId: 'i2', invoiceNumber: 'INV-2026-1002', customerName: 'Buyer', method: 'bkash', transactionId: 'T-2', amount: 100, status: 'completed', createdAt: at },
    ],
    creditNotes: [{ id: 'n1', number: 'CN-1001', invoiceId: 'i2', invoiceNumber: 'INV-2026-1002', customerId: 'c1', customerName: 'Buyer',
      reason: 'returned', lines: [line(1, 100)], subtotal: 100, vat: 0, total: 100, collected: 100, refundMethod: 'bkash', skippedRestock: [], createdAt: at }],
    counters: { invoice: 2, creditNote: 1 },
  })));
}
const rules = (result) => result.violations.map((v) => v.rule).sort();

test('a consistent v2 backup is clean; the stock chain is reported as not checked offline', () => {
  const result = checkBackup(backup());
  assert.deepEqual(result.violations, []);
  assert.equal(result.schemaVersion, 2);
  assert.deepEqual(result.notChecked, ['stock-movements-chain']);
});

test('a v1 backup (before B-2) is checked too', () => {
  const { schemaVersion: _v, creditNotes: _n, counters: _c, ...v1 } = backup();
  v1.invoices = v1.invoices.filter((inv) => !inv.cancelled);
  v1.payments = v1.payments.filter((p) => p.invoiceId === 'i1');
  delete v1.summary;
  const result = checkBackup(v1);
  assert.equal(result.schemaVersion, 1);
  assert.deepEqual(result.violations, []);
});

test('it finds what a rollback can break: an orphaned credit note, receipts, a counter behind, a truncated file', () => {
  const orphaned = backup();
  orphaned.invoices = orphaned.invoices.filter((inv) => inv.id !== 'i2'); // an old client deleted the cancelled invoice
  orphaned.payments = orphaned.payments.filter((p) => p.invoiceId !== 'i2');
  assert.deepEqual(rules(checkBackup(orphaned)), ['backup-summary-mismatch', 'backup-summary-mismatch', 'credit-note-orphaned']);

  const reopened = backup();
  reopened.invoices[1].cancelled = false; // the cancel was undone but the credit note stays
  assert.deepEqual(rules(checkBackup(reopened)), ['credit-note-orphaned']);

  const broken = backup();
  broken.invoices[0].amountPaid = 150;
  broken.counters.invoice = 1;
  broken.counters.creditNote = 0;
  assert.deepEqual(rules(checkBackup(broken)), ['counter-behind-ledger', 'receipts-match-collected']);
});

test('the CLI runs offline on a file: exit 0 clean, 1 with violations, 2 unreadable; no owner id in the output', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shonchoy-check-'));
  const file = (name, data) => { const path = join(dir, name); writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data)); return path; };
  const env = { PATH: process.env.PATH }; // no FIRESTORE_EMULATOR_HOST, no credentials
  const run = (path) => spawnSync(process.execPath, ['scripts/check-invariants.ts', `--file=${path}`], { env, encoding: 'utf8' });

  const clean = run(file('clean.json', backup()));
  assert.equal(clean.status, 0, clean.stderr);
  const summary = JSON.parse(clean.stdout.trim().split('\n').at(-1));
  assert.deepEqual([summary.event, summary.source, summary.violations, summary.schemaVersion], ['ledger-invariant-summary', 'backup', 0, 2]);

  const bad = backup();
  bad.invoices[1].cancelled = false;
  const dirty = run(file('dirty.json', bad));
  assert.equal(dirty.status, 1);
  const lines = dirty.stdout.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.filter((l) => l.event === 'ledger-invariant').map((l) => [l.rule, l.entity]), [['credit-note-orphaned', 'CN-1001']]);
  for (const out of [clean.stdout, dirty.stdout]) {
    assert.ok(!out.includes(uid), 'no owner id');
    assert.ok(!out.includes('01700000041') && !out.includes('Buyer'), 'no customer details');
  }

  assert.equal(run(file('junk.json', '{not json')).status, 2);
  assert.equal(run(file('other.json', { hello: 'world' })).status, 2);
  assert.equal(run(join(dir, 'missing.json')).status, 2);
  // Without --file the emulator mode still refuses to run without an emulator.
  assert.equal(spawnSync(process.execPath, ['scripts/check-invariants.ts'], { env, encoding: 'utf8' }).status, 2);
});
