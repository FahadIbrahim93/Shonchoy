import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// Offline --file mode of scripts/check-invariants. Synthetic backup only.
const root = resolve(import.meta.dirname, '..');
const script = join(root, 'scripts', 'check-invariants.ts');
// Run tsx through node so Windows works too (the .bin/tsx shim is a .cmd there).
const tsxCli = join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const dir = mkdtempSync(join(tmpdir(), 'shonchoy-invariants-file-'));
const date = '2026-12-01T04:00:00.000Z';

function syntheticBackup() {
  return {
    version: 2,
    exportedAt: date,
    businessProfile: { uid: 'synthetic-owner', shopName: 'Synthetic Shop' },
    summary: { itemsCount: 1, customersCount: 1, invoicesCount: 1, paymentsCount: 1, creditNotesCount: 0 },
    items: [{
      id: 'itm-1', name: 'Rice', sku: 'RICE', category: 'Grocery',
      quantity: 8, price: 100, lowStockThreshold: 1, updatedAt: date,
    }],
    customers: [{
      id: 'cus-1', name: 'Synthetic Buyer', phone: '', currentAddress: '',
      addressHistory: [], createdAt: date, updatedAt: date,
    }],
    invoices: [{
      id: 'inv-1', invoiceNumber: 'INV-2026-1001', customerId: 'cus-1',
      customerName: 'Synthetic Buyer', customerPhone: '', customerAddress: '',
      items: [{ itemId: 'itm-1', name: 'Rice', sku: 'RICE', quantity: 2, price: 100 }],
      subtotal: 200, vatRate: 0, vat: 0, total: 200,
      paid: false, amountPaid: 50, paymentMethod: '', createdAt: date,
    }],
    payments: [{
      id: 'pay-1', invoiceId: 'inv-1', invoiceNumber: 'INV-2026-1001',
      customerName: 'Synthetic Buyer', method: 'cash', transactionId: 'PAY-1',
      amount: 50, status: 'completed', createdAt: date,
    }],
    creditNotes: [],
  };
}

function writeBackup(name, data) {
  const path = join(dir, name);
  writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data, null, 2));
  return path;
}

/** Run the checker with no emulator and no Firebase project in the environment. */
function runOffline(args) {
  const env = { ...process.env };
  for (const key of [
    'FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST', 'GCLOUD_PROJECT',
    'GOOGLE_CLOUD_PROJECT', 'GOOGLE_APPLICATION_CREDENTIALS', 'FIREBASE_CONFIG',
  ]) delete env[key];
  return spawnSync(process.execPath, [tsxCli, script, ...args], { cwd: root, env, encoding: 'utf8', timeout: 60_000 });
}

test('--file passes a consistent synthetic backup with no emulator and no project', () => {
  const path = writeBackup('good.json', syntheticBackup());
  for (const args of [['--file', path], [`--file=${path}`]]) {
    const result = runOffline(args);
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.ok, true);
    assert.equal(output.source, 'file');
    assert.deepEqual(output.findings, []);
    assert.deepEqual(output.counts, { items: 1, customers: 1, invoices: 1, payments: 1, creditNotes: 0 });
    // An export carries no movements or counter; say so instead of implying they passed.
    assert.deepEqual(output.notChecked, ['stock-movement-chain', 'invoice-counter']);
  }
});

test('--file fails a backup whose invoice total and receipts do not match', () => {
  const backup = syntheticBackup();
  backup.invoices[0].total = 250;
  backup.payments[0].amount = 20;
  const result = runOffline(['--file', writeBackup('bad-money.json', backup)]);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  const output = JSON.parse(result.stderr);
  assert.equal(output.ok, false);
  const codes = output.findings.map((f) => f.code).sort();
  assert.deepEqual(codes, ['invoice-total-mismatch', 'receipt-sum-mismatch']);
});

test('--file fails a truncated backup whose summary counts no longer match', () => {
  const backup = syntheticBackup();
  backup.summary.invoicesCount = 3;
  const result = runOffline(['--file', writeBackup('truncated.json', backup)]);
  assert.equal(result.status, 1);
  const output = JSON.parse(result.stderr);
  assert.deepEqual(output.findings.map((f) => f.code), ['backup-summary-mismatch']);
});

test('--file fails negative stock in the backup', () => {
  const backup = syntheticBackup();
  backup.items[0].quantity = -2;
  const result = runOffline(['--file', writeBackup('negative.json', backup)]);
  assert.equal(result.status, 1);
  assert.deepEqual(JSON.parse(result.stderr).findings.map((f) => f.code), ['negative-stock']);
});

test('--file exits 2 for a missing, unreadable or non-backup file', () => {
  const missing = runOffline(['--file', join(dir, 'does-not-exist.json')]);
  assert.equal(missing.status, 2);
  const broken = runOffline(['--file', writeBackup('broken.json', '{ "version": 2, ')]);
  assert.equal(broken.status, 2);
  const other = runOffline(['--file', writeBackup('other.json', { hello: 'world' })]);
  assert.equal(other.status, 2);
  assert.match(other.stderr, /not a Shonchoy backup/);
  const noPath = runOffline(['--file']);
  assert.equal(noPath.status, 2);
});

test('emulator mode still refuses to run without a loopback emulator', () => {
  const result = runOffline([]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /loopback FIRESTORE_EMULATOR_HOST/);
});
