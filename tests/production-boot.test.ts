import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('production boot', () => {
  const previousNodeEnv = process.env.NODE_ENV;
  let app: import('express').Express;

  beforeAll(async () => {
    const dist = mkdtempSync(path.join(tmpdir(), 'shonchoy-dist-'));
    writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>prod</title>', 'utf-8');
    process.env.SHONCHOY_DIST_DIR = dist;
    delete process.env.SHONCHOY_DB;
    process.env.SHONCHOY_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'shonchoy-prod-'));
    process.env.NODE_ENV = 'production';
    const { createApp } = await import('../server');
    app = await createApp();
  });

  afterAll(() => {
    process.env.NODE_ENV = previousNodeEnv;
  });

  it('registers routes and serves the spa shell', async () => {
    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ ok: true });
    const page = await request(app).get('/');
    expect(page.status).toBe(200);
    expect(page.text).toContain('prod');
  });
});