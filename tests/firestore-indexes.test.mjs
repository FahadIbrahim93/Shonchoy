import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('Firebase config declares the owner-scoped invoice, receipt and credit-note indexes and loopback emulators', async () => {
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
  assert.deepEqual(JSON.parse(await readFile(indexUrl, 'utf8')), {
    indexes: [{
      collectionGroup: 'invoices',
      queryScope: 'COLLECTION',
      fields: [
        { fieldPath: 'ownerId', order: 'ASCENDING' },
        { fieldPath: 'invoiceNumber', order: 'ASCENDING' },
      ],
    }, {
      // B-2 (design §10): the server's receipt lookup by Transaction ID.
      collectionGroup: 'payments',
      queryScope: 'COLLECTION',
      fields: [
        { fieldPath: 'ownerId', order: 'ASCENDING' },
        { fieldPath: 'transactionId', order: 'ASCENDING' },
      ],
    }, {
      // B-2 (design §10): the credit-note number collision check.
      collectionGroup: 'creditNotes',
      queryScope: 'COLLECTION',
      fields: [
        { fieldPath: 'ownerId', order: 'ASCENDING' },
        { fieldPath: 'number', order: 'ASCENDING' },
      ],
    }],
    fieldOverrides: [],
  });
});
