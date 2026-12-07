import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

test('live ledger window bounds are finite and declared in the store', () => {
  const source = readFileSync(
    fileURLToPath(new URL('../services/firestoreStore.ts', import.meta.url)),
    'utf8'
  );
  assert.match(source, /export const LIVE_LEDGER_LIMIT = 400/);
  assert.match(source, /export const OPEN_INVOICE_LIMIT = 200/);
  assert.match(source, /orderBy\('createdAt', 'desc'\)/);
  assert.match(source, /limit\(LIVE_LEDGER_LIMIT\)/);
  assert.match(source, /where\('paid', '==', false\)/);
  assert.match(source, /limit\(OPEN_INVOICE_LIMIT\)/);
});

test('firestore indexes declare ownerId+createdAt listeners for money collections', () => {
  const indexes = JSON.parse(
    readFileSync(fileURLToPath(new URL('../firestore.indexes.json', import.meta.url)), 'utf8')
  );
  const key = (entry) =>
    `${entry.collectionGroup}:${entry.fields.map((f) => `${f.fieldPath}:${f.order}`).join(',')}`;
  const keys = new Set(indexes.indexes.map(key));
  assert.ok(keys.has('invoices:ownerId:ASCENDING,createdAt:DESCENDING'));
  assert.ok(keys.has('invoices:ownerId:ASCENDING,paid:ASCENDING'));
  assert.ok(keys.has('payments:ownerId:ASCENDING,createdAt:DESCENDING'));
  assert.ok(keys.has('creditNotes:ownerId:ASCENDING,createdAt:DESCENDING'));
});
