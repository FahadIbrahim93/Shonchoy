import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';

describe('GET /api/v1/health', () => {
  let app: import('express').Express;

  beforeAll(async () => {
    delete process.env.SHONCHOY_DB;
    process.env.SHONCHOY_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'shonchoy-'));
    const { createApp } = await import('../server');
    app = await createApp();
  });

  it('returns ok', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });
});
