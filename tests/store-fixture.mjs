// Optimistic reads, buffered writes and conflict retries against disposable records.
export const rows = new Map();
export const db = {};
export const auth = {};
export const OperationType = {};
export function handleFirestoreError(error) { throw error; }
export const doc = (_, ...parts) => parts.join('/');
export const serverTimestamp = () => new Date();
export function writeBatch() {
  const writes = new Map();
  const deletes = new Set();
  return {
    set(key, value) { deletes.delete(key); writes.set(key, value); },
    update(key, patch) { deletes.delete(key); writes.set(key, { ...rows.get(key), ...patch }); },
    delete(key) { writes.delete(key); deletes.add(key); },
    commit() {
      for (const [key, value] of writes) rows.set(key, value);
      for (const key of deletes) rows.delete(key);
    },
  };
}
export async function runTransaction(_, callback) {
  for (;;) {
    const reads = new Map();
    const batch = writeBatch();
    const result = await callback({ ...batch, async get(key) {
      const value = rows.get(key);
      reads.set(key, value);
      return { exists: () => value !== undefined, data: () => value };
    } });
    if ([...reads].some(([key, value]) => rows.get(key) !== value)) continue;
    batch.commit();
    return result;
  }
}
// Equality-only collection queries over the same disposable records.
export const collection = (_, name) => name;
export const where = (field, op, value) => ({ field, op, value });
export const limit = (count) => ({ limit: count });
export const orderBy = (field, direction = 'asc') => ({ orderBy: field, direction });
export const query = (name, ...clauses) => ({ name, clauses });
export async function getDocsFromServer({ name, clauses }) {
  const max = clauses.find((c) => 'limit' in c)?.limit ?? Infinity;
  const docs = [...rows]
    .filter(([key, value]) => key.startsWith(name + '/') && key.split('/').length === 2
      && clauses.every((c) => !('field' in c) || (c.op === '==' && value?.[c.field] === c.value)))
    .slice(0, max)
    .map(([key, value]) => ({ id: key.split('/')[1], data: () => value }));
  return { docs, empty: docs.length === 0, size: docs.length };
}
// Stored dates here are plain ISO strings, never Firestore Timestamps.
export class Timestamp {}
export const deleteDoc = null, getDoc = null, getDocFromServer = null, onSnapshot = null,
  setDoc = null, updateDoc = null, updateProfile = null;
