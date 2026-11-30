import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { operatorAgent } from './operator';

describe('request log', () => {
  let app: import('express').Express;

  beforeAll(async () => {
    delete process.env.SHONCHOY_DB;
    process.env.SHONCHOY_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'shonchoy-log-'));
    const { createApp } = await import('../server');
    app = await createApp();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs method, path, status, and duration for health', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((message?: unknown) => {
      lines.push(String(message));
    });
    const { default: request } = await import('supertest');
    await request(app).get('/api/v1/health');
    const logged = lines.filter((line) => line.startsWith('request '));
    expect(logged).toEqual([
      expect.stringMatching(/^request method=GET path=\/api\/v1\/health status=200 durationMs=\d+$/),
    ]);
  });

  it('does not log a payment body or transaction id', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((message?: unknown) => {
      lines.push(String(message));
    });
    const agent = await operatorAgent(app);
    const txn = 'LOG-SHOULD-NOT-APPEAR';
    await agent.post('/api/v1/payments').send({
      invoiceId: 'inv-1005',
      method: 'cash',
      transactionId: txn,
      amount: 1,
    });
    const logged = lines.filter((line) => line.startsWith('request ')).join('\n');
    expect(logged).not.toContain(txn);
    expect(logged).not.toContain('invoiceId');
    expect(logged).toMatch(/method=POST path=\/api\/v1\/payments status=\d+ durationMs=\d+/);
  });
});
