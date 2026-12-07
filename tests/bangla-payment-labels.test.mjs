// Follow-up F2 (wording pending Fahad's OK): in Bangla, cash is 'ক্যাশ' and
// 'নগদ' means only the Nagad wallet, so an owner can't pick the wrong one.
// Adapted for main: CancelInvoiceDialog is not present on this branch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const sources = ['i18n.ts', ...readdirSync(new URL('components/', root)).flatMap((f) => {
  const path = `components/${f}`;
  const abs = new URL(path, root);
  try {
    return readdirSync(abs).map((child) => `${path}/${child}`);
  } catch {
    return [path];
  }
}), ...readdirSync(new URL('services/', root)).map((f) => `services/${f}`)].filter((f) => /\.(ts|tsx)$/.test(f));
const read = (file) => readFileSync(new URL(file, root), 'utf8');

test('the Bangla method labels say ক্যাশ for cash and নগদ for Nagad', () => {
  assert.match(read('components/DayEndReport.tsx'), /cash: 'ক্যাশ', bkash: 'বিকাশ', nagad: 'নগদ'/);
  if (existsSync(new URL('components/CancelInvoiceDialog.tsx', root))) {
    assert.match(read('components/CancelInvoiceDialog.tsx'), /cash: 'ক্যাশ', bkash: 'বিকাশ', nagad: 'নগদ'/);
  }
  assert.match(read('components/PaymentsView.tsx'), /'ক্যাশ \(নিট\)'/);
});

test('every remaining use of নগদ refers to the Nagad wallet, never to cash', () => {
  const offenders = [];
  for (const file of sources) {
    read(file).split('\n').forEach((line, index) => {
      if (!line.includes('নগদ')) return;
      const nagad = /nagad|Nagad|বিকাশ\/নগদ|বিকাশ বা নগদ|নগদ মার্চেন্ট|নগদ \(নিট\)/.test(line);
      if (!nagad || line.includes('নগদ টাকা')) offenders.push(`${file}:${index + 1}`);
    });
  }
  assert.deepEqual(offenders, []);
});
