import fs from 'fs';
import path from 'path';
import { storePath } from './jsonStore.ts';
import { migrateJsonFile, openDatabase, seedIfEmpty } from './sqlite.ts';
import type { Store } from './types.ts';

export function databasePath(): string {
  if (process.env.SHONCHOY_DB) return path.resolve(process.env.SHONCHOY_DB);
  return path.join(path.dirname(storePath()), 'shonchoy.sqlite');
}

export function openAppStore(): Store {
  const file = databasePath();
  const fresh = file !== ':memory:' && !fs.existsSync(file);
  const store = openDatabase(file);
  try {
    const jsonPath = storePath();
    if (fs.existsSync(jsonPath)) {
      migrateJsonFile(jsonPath, store);
    } else if (fresh) {
      seedIfEmpty(store);
    }
    return store;
  } catch (error) {
    store.close();
    if (fresh && file !== ':memory:' && fs.existsSync(file)) fs.unlinkSync(file);
    throw error;
  }
}
