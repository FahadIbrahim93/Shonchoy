import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('Firebase config declares ledger indexes and loopback emulators', async () => {
  const configUrl = new URL('../firebase.json', import.meta.url);
  const config = JSON.parse(await readFile(configUrl, 'utf8'));
  assert.equal(config.firestore.rules, 'firestore.rules');
  assert.equal(config.firestore.indexes, 'firestore.indexes.json');
  assert.deepEqual(config.emulators, {
    auth: { host: '127.0.0.1', port: 9099 },
    firestore: { host: '127.0.0.1', port: 8080 },
    ui: { enabled: true, host: '127.0.0.1', port: 4000 },
    singleProjectMode: true,
  });

  const indexUrl = new URL(config.firestore.indexes, configUrl);
  const indexes = JSON.parse(await readFile(indexUrl, 'utf8'));
  assert.deepEqual(indexes.fieldOverrides, []);
  const groups = indexes.indexes.map((entry) => entry.collectionGroup).sort();
  assert.deepEqual(groups, [
    'auditEvents',
    'creditNotes',
    'invoices',
    'stockMovements',
    'stockMovements',
  ]);
  const invoiceIndex = indexes.indexes.find(
    (entry) =>
      entry.collectionGroup === 'invoices' &&
      entry.fields?.[1]?.fieldPath === 'invoiceNumber'
  );
  assert.ok(invoiceIndex, 'owner-scoped invoice number index is required');
  assert.equal(invoiceIndex.queryScope, 'COLLECTION');
  assert.deepEqual(invoiceIndex.fields, [
    { fieldPath: 'ownerId', order: 'ASCENDING' },
    { fieldPath: 'invoiceNumber', order: 'ASCENDING' },
  ]);
});
