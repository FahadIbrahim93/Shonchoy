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
  const groups = indexes.indexes.map((entry) => entry.collectionGroup);
  for (const name of ['auditEvents', 'creditNotes', 'invoices', 'payments', 'stockMovements']) {
    assert.ok(groups.includes(name), `${name} index group is required`);
  }
  const invoiceNumberIndex = indexes.indexes.find(
    (entry) =>
      entry.collectionGroup === 'invoices' &&
      entry.fields?.[1]?.fieldPath === 'invoiceNumber'
  );
  assert.ok(invoiceNumberIndex, 'owner-scoped invoice number index is required');
  assert.equal(invoiceNumberIndex.queryScope, 'COLLECTION');
  assert.deepEqual(invoiceNumberIndex.fields, [
    { fieldPath: 'ownerId', order: 'ASCENDING' },
    { fieldPath: 'invoiceNumber', order: 'ASCENDING' },
  ]);
  const invoiceCreatedIndex = indexes.indexes.find(
    (entry) =>
      entry.collectionGroup === 'invoices' &&
      entry.fields?.[1]?.fieldPath === 'createdAt' &&
      entry.fields?.[1]?.order === 'DESCENDING'
  );
  assert.ok(invoiceCreatedIndex, 'owner-scoped invoice createdAt desc index is required for live listeners');
  const paymentsCreatedIndex = indexes.indexes.find(
    (entry) =>
      entry.collectionGroup === 'payments' &&
      entry.fields?.[1]?.fieldPath === 'createdAt'
  );
  assert.ok(paymentsCreatedIndex, 'owner-scoped payment createdAt index is required');
});
