// The ledger core talks to storage through this small port, so the same code
// runs on Firestore (Admin SDK) in production and on an in-memory store in
// unit tests. Every transaction must finish all reads before its first write.

export type Doc = Record<string, unknown>;

export interface Snapshot {
  id: string;
  path: string;
  exists: boolean;
  data(): Doc | undefined;
}

export type Filter = readonly [field: string, value: unknown];

export interface LedgerTx {
  get(path: string): Promise<Snapshot>;
  /** Equality query read inside the transaction. */
  query(collection: string, filters: readonly Filter[], limit?: number): Promise<Snapshot[]>;
  /** Fails the transaction if the document already exists. */
  create(path: string, data: Doc): void;
  set(path: string, data: Doc): void;
  update(path: string, data: Doc): void;
}

export interface LedgerStore {
  runTransaction<T>(fn: (tx: LedgerTx) => Promise<T>): Promise<T>;
  /** Equality query outside any transaction. */
  query(collection: string, filters: readonly Filter[], limit?: number): Promise<Snapshot[]>;
  /** Value the store turns into the commit time. */
  serverTime(): unknown;
  newId(prefix: string): string;
}
