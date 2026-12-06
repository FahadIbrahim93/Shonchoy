import { randomUUID } from 'node:crypto';
import { FieldValue, type DocumentSnapshot, type Firestore, type Query, type Transaction } from 'firebase-admin/firestore';
import type { Doc, Filter, LedgerStore, LedgerTx, Snapshot } from './port.ts';

const wrap = (snap: DocumentSnapshot): Snapshot => ({
  id: snap.id,
  path: snap.ref.path,
  exists: snap.exists,
  data: () => snap.data() as Doc | undefined,
});

function build(db: Firestore, collection: string, filters: readonly Filter[], limit?: number): Query {
  let q: Query = db.collection(collection);
  for (const [field, value] of filters) q = q.where(field, '==', value);
  return limit ? q.limit(limit) : q;
}

export function adminLedgerStore(db: Firestore): LedgerStore {
  return {
    serverTime: () => FieldValue.serverTimestamp(),
    newId: (prefix) => `${prefix}-${randomUUID()}`,
    async query(collection, filters, limit) {
      return (await build(db, collection, filters, limit).get()).docs.map(wrap);
    },
    runTransaction(fn) {
      return db.runTransaction((t: Transaction) => {
        const tx: LedgerTx = {
          get: async (path) => wrap(await t.get(db.doc(path))),
          query: async (collection, filters, limit) => (await t.get(build(db, collection, filters, limit))).docs.map(wrap),
          create: (path, data) => { t.create(db.doc(path), data); },
          set: (path, data) => { t.set(db.doc(path), data); },
          update: (path, data) => { t.update(db.doc(path), data as Record<string, FieldValue | Partial<unknown> | undefined>); },
        };
        return fn(tx);
      });
    },
  };
}
