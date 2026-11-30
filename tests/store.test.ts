import { mkdtempSync, readdirSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';

describe('readStore', () => {
  it('preserves a corrupt file and does not write seed over it', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'shonchoy-corrupt-'));
    process.env.SHONCHOY_DATA_DIR = dir;
    const { readStore, storePath, StoreCorruptError } = await import('../server');
    const file = storePath();
    const { writeFileSync } = await import('fs');
    writeFileSync(file, '{ this is not json', 'utf-8');
    expect(() => readStore()).toThrow(StoreCorruptError);
    const broken = readdirSync(dir).filter((name) => name.startsWith('shonchoy-db.json.broken-'));
    expect(broken).toHaveLength(1);
    expect(readFileSync(path.join(dir, broken[0]), 'utf-8')).toBe('{ this is not json');
    expect(readdirSync(dir).some((name) => name === 'shonchoy-db.json')).toBe(false);
  });

  it('seeds a missing file', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'shonchoy-seed-'));
    process.env.SHONCHOY_DATA_DIR = dir;
    const { readStore } = await import('../server');
    const store = readStore();
    expect(store.items.some((item) => item.id === 'itm-1')).toBe(true);
  });
});
