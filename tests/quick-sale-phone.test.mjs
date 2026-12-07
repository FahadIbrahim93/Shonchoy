import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { errorMessage } from '../services/ledgerErrors.ts';

const dialogSource = readFileSync(
  fileURLToPath(new URL('../components/QuickSaleDialog.tsx', import.meta.url)),
  'utf8'
);

test('Quick Sale server-down copy fits a phone-width footer and keeps Retry', () => {
  const en = errorMessage({ code: 'shonchoy/server-unavailable' }, 'en');
  const bn = errorMessage({ code: 'shonchoy/server-unavailable' }, 'bn');
  assert.match(en, /Nothing was saved/);
  assert.match(en, /Retry/i);
  assert.match(bn, /সেভ হয়নি|সেভ হয়নি/);
  // Keep messages short enough for a 390px alert without needing horizontal scroll.
  assert.ok(en.length <= 120, `en too long for phone alert: ${en.length}`);
  assert.ok(bn.length <= 120, `bn too long for phone alert: ${bn.length}`);

  assert.match(dialogSource, /role="alert"/);
  assert.match(dialogSource, /break-words/);
  assert.match(dialogSource, /w-full[^"]*sm:w-auto/);
  assert.match(dialogSource, /pending \? copy\.retry/);
  assert.match(dialogSource, /Keep cart, confirmation, and requestId/);
});

test('phone fixture documents the 390px server-down banner layout', () => {
  const fixture = readFileSync(
    fileURLToPath(new URL('./fixtures/quick-sale-server-down-390.html', import.meta.url)),
    'utf8'
  );
  assert.match(fixture, /role="alert"/);
  assert.match(fixture, /Retry the same sale/);
  assert.match(fixture, /w-\[calc\(100%_-_1rem\)\]/);
});
