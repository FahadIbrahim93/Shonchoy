// VAT default 0% (A1, Fahad 8 Dec 2026): new shops start at 0% VAT, and both
// sale screens show the total the server stores (server VAT is 0 at launch).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  computeInvoiceTotals,
  DEFAULT_VAT_RATE,
  SERVER_SALE_VAT_RATE,
} from '../domain/invoiceMath.ts';
import {
  defaultUserProfileFields,
  mapUserProfileDoc,
} from '../services/storeProfile.ts';

const read = (path) =>
  readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');

test('new shops default to 0% VAT; a saved Settings rate is kept as saved', () => {
  assert.equal(DEFAULT_VAT_RATE, 0);
  assert.equal(defaultUserProfileFields('new@example.test').defaultVatRate, 0);
  assert.equal(mapUserProfileDoc('uid-new', { email: 'new@example.test' }).defaultVatRate, 0);
  // Existing shops that saved a non-zero Default VAT Rate keep it.
  assert.equal(mapUserProfileDoc('uid-old', { email: 'old@example.test', defaultVatRate: 5 }).defaultVatRate, 5);
  assert.equal(mapUserProfileDoc('uid-old', { email: 'old@example.test', defaultVatRate: 7.5 }).defaultVatRate, 7.5);
  assert.equal(mapUserProfileDoc('uid-zero', { email: 'z@example.test', defaultVatRate: 0 }).defaultVatRate, 0);
});

test('the server charges 0% VAT on sales at launch', () => {
  assert.equal(SERVER_SALE_VAT_RATE, 0);
  const sale = read('server/ledger/sale.ts');
  assert.match(sale, /computeInvoiceTotals\(resolvedLines, 0\)/);
});

test('no client default or fallback still says 5% VAT', () => {
  for (const path of [
    'services/storeProfile.ts',
    'components/AccountView.tsx',
    'components/BusinessOnboardingModal.tsx',
    'components/QuickSaleDialog.tsx',
    'components/modals/CreateInvoiceModal.tsx',
  ]) {
    const source = read(path);
    assert.doesNotMatch(source, /defaultVatRate:\s*5\b/, `${path} defaults new shops to 5% VAT`);
    assert.doesNotMatch(source, /defaultVatRate\s*\?\?\s*5\b/, `${path} falls back to 5% VAT`);
    assert.doesNotMatch(source, /vatRate\s*=\s*5\b/, `${path} falls back to 5% VAT`);
  }
  assert.match(read('services/storeProfile.ts'), /defaultVatRate: DEFAULT_VAT_RATE/);
});

test('Quick Sale and the invoice form quote with the shared server math at the server rate', () => {
  const quickSale = read('components/QuickSaleDialog.tsx');
  const form = read('components/modals/CreateInvoiceModal.tsx');
  assert.match(quickSale, /computeInvoiceTotals\(cart, vatRate\)/);
  assert.match(quickSale, /vatRate = SERVER_SALE_VAT_RATE/);
  assert.match(read('App.tsx'), /vatRate=\{0\}/);
  assert.match(form, /computeInvoiceTotals\(lines, vatRate\)/);
  assert.match(form, /const vatRate = SERVER_SALE_VAT_RATE;/);
  // The invoice form does not start from the Settings rate (which may be non-zero).
  assert.doesNotMatch(form, /defaultVatRate \?\?/);
  // The invoice form sends the total check like Quick Sale...
  assert.match(form, /expectedTotal: total,/);
  assert.match(quickSale, /expectedTotal: total,/);
  // ...and no longer offers a per-invoice VAT edit the server would ignore.
  assert.doesNotMatch(form, /setVatRate\(/);
  assert.doesNotMatch(form, /useState\(defaultVatRate/);
  assert.match(form, /<output/);
});

test('a new shop quote equals the subtotal (no VAT added)', () => {
  const lines = [{ quantity: 2, price: 100 }, { quantity: 1, price: 50.5 }];
  const quote = computeInvoiceTotals(lines, SERVER_SALE_VAT_RATE);
  assert.equal(quote.vat, 0);
  assert.equal(quote.total, 250.5);
  // The old 5% quote that used to be shown differs, and the server refuses it.
  assert.equal(computeInvoiceTotals(lines, 5).total, 263.03);
});
