// Terms/privacy acceptance records against a disposable loopback emulator.
// Synthetic owners only; no hosted project.
import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeApp as initClient, deleteApp as deleteClient } from 'firebase/app';
import { connectFirestoreEmulator, doc, getDoc, getFirestore as getClientDb, setDoc, terminate } from 'firebase/firestore';
import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { createFirestoreConsentStore } from '../server/legal.ts';
import { LEGAL_VERSION } from '../domain/legal.ts';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');
const projectId = 'demo-shonchoy';
const denied = (error) => error?.code === 'permission-denied';

test('the server writes one acceptance per owner and version, and keeps the first', async () => {
  const app = initializeApp({ projectId }, `legal-${crypto.randomUUID()}`);
  const db = getFirestore(app);
  const store = createFirestoreConsentStore(db);
  const uid = 'legal' + crypto.randomUUID().replace(/-/g, '');
  try {
    assert.equal(await store.get(uid, LEGAL_VERSION), null);
    const first = await store.accept(uid, LEGAL_VERSION, 'bn', new Date('2026-12-11T06:00:00Z'));
    assert.deepEqual(first, { version: LEGAL_VERSION, locale: 'bn', acceptedAt: '2026-12-11T06:00:00.000Z' });
    const again = await Promise.all([
      store.accept(uid, LEGAL_VERSION, 'en', new Date('2026-12-12T06:00:00Z')),
      store.accept(uid, LEGAL_VERSION, 'en', new Date('2026-12-13T06:00:00Z')),
    ]);
    for (const record of again) assert.deepEqual(record, first);
    assert.deepEqual(await store.get(uid, LEGAL_VERSION), first);
    assert.equal(await store.get(uid, 'another-version'), null);
    const raw = (await db.doc(`users/${uid}/legalConsents/${LEGAL_VERSION}`).get()).data();
    assert.equal(raw.uid, uid);
  } finally {
    await deleteApp(app).catch(() => undefined);
  }
});

test('clients can neither read nor forge their own acceptance record', async () => {
  const uid = 'legal' + crypto.randomUUID().replace(/-/g, '');
  const app = initClient({ projectId, apiKey: 'demo', appId: 'demo' }, uid);
  const db = getClientDb(app);
  connectFirestoreEmulator(db, '127.0.0.1', Number(host.split(':')[1]), {
    mockUserToken: { sub: uid, email_verified: true },
  });
  try {
    const ref = doc(db, 'users', uid, 'legalConsents', LEGAL_VERSION);
    await assert.rejects(setDoc(ref, { version: LEGAL_VERSION, locale: 'en', acceptedAt: new Date('2020-01-01') }), denied);
    await assert.rejects(getDoc(ref), denied);
  } finally {
    await terminate(db).catch(() => undefined);
    await deleteClient(app).catch(() => undefined);
  }
});
