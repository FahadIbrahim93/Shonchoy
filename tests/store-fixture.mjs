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
  return {
    set(key, value) { writes.set(key, value); },
    update(key, patch) { writes.set(key, { ...rows.get(key), ...patch }); },
    commit() { for (const [key, value] of writes) rows.set(key, value); },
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
export const collection = null, deleteDoc = null, getDoc = null, getDocFromServer = null, onSnapshot = null,
  query = null, setDoc = null, Timestamp = null, updateDoc = null, where = null, updateProfile = null;
