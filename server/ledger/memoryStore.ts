import { randomUUID } from 'node:crypto';
import type { Doc, Filter, LedgerStore, LedgerTx, Snapshot } from './port.ts';

// An optimistic in-memory store for tests: a transaction re-runs when a
// document it read changed before it committed, as Firestore's would.
export class MemoryLedgerStore implements LedgerStore {
  readonly docs = new Map<string, { version: number; data: Doc }>();
  private clock = 0;

  seed(path: string, data: Doc) {
    this.docs.set(path, { version: ++this.clock, data: structuredClone(data) });
  }
  read(path: string): Doc | undefined {
    const entry = this.docs.get(path);
    return entry && structuredClone(entry.data);
  }
  list(collection: string): { id: string; data: Doc }[] {
    return [...this.docs]
      .filter(([path]) => path.startsWith(collection + '/') && path.split('/').length === collection.split('/').length + 1)
      .map(([path, entry]) => ({ id: path.split('/').at(-1)!, data: structuredClone(entry.data) }));
  }
  serverTime() {
    return new Date(Date.UTC(2026, 11, 5, 6, 0, 0, ++this.clock));
  }
  newId(prefix: string) {
    return `${prefix}-${randomUUID()}`;
  }

  private snapshot(path: string): Snapshot {
    const entry = this.docs.get(path);
    return { id: path.split('/').at(-1)!, path, exists: Boolean(entry), data: () => entry && structuredClone(entry.data) };
  }

  async query(collection: string, filters: readonly Filter[], limit = Infinity): Promise<Snapshot[]> {
    return this.list(collection)
      .filter(({ data }) => filters.every(([field, value]) => data[field] === value))
      .slice(0, limit)
      .map(({ id }) => this.snapshot(`${collection}/${id}`));
  }

  async runTransaction<T>(fn: (tx: LedgerTx) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 25; attempt++) {
      const seen = new Map<string, number | undefined>();
      const writes: { kind: 'create' | 'set' | 'update'; path: string; data: Doc }[] = [];
      let writing = false;
      const note = (path: string) => { if (!seen.has(path)) seen.set(path, this.docs.get(path)?.version); };
      const tx: LedgerTx = {
        get: async (path) => {
          if (writing) throw new Error('Transaction reads must come before writes.');
          note(path);
          return this.snapshot(path);
        },
        query: async (collection, filters, limit) => {
          if (writing) throw new Error('Transaction reads must come before writes.');
          const rows = await this.query(collection, filters, limit);
          rows.forEach((row) => note(row.path));
          return rows;
        },
        create: (path, data) => { writing = true; writes.push({ kind: 'create', path, data }); },
        set: (path, data) => { writing = true; writes.push({ kind: 'set', path, data }); },
        update: (path, data) => { writing = true; writes.push({ kind: 'update', path, data }); },
      };
      const result = await fn(tx);
      // Let other transactions interleave before this one commits.
      await new Promise((resolve) => setImmediate(resolve));
      if ([...seen].some(([path, version]) => this.docs.get(path)?.version !== version)) continue;
      for (const write of writes) {
        const current = this.docs.get(write.path);
        if (write.kind === 'create' && current) throw Object.assign(new Error(`${write.path} already exists`), { code: 'already-exists' });
        if (write.kind === 'update' && !current) throw Object.assign(new Error(`${write.path} not found`), { code: 'not-found' });
      }
      for (const write of writes) {
        const base = write.kind === 'update' ? this.docs.get(write.path)!.data : {};
        this.docs.set(write.path, { version: ++this.clock, data: { ...base, ...structuredClone(write.data) } });
      }
      return result;
    }
    throw new Error('Transaction kept conflicting.');
  }
}
