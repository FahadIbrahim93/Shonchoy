import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import type { Agent } from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { operatorAgent } from './operator';

describe('POST /api/v1/payments', () => {
  let app: import('express').Express;
  let agent: Agent;

  beforeAll(async () => {
    delete process.env.SHONCHOY_DB;
    process.env.SHONCHOY_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'shonchoy-pay-'));
    const { createApp } = await import('../server');
    app = await createApp();
    agent = await operatorAgent(app);
  });

  it('records 1 taka without marking INV-2026-1003 paid', async () => {
    const created = await agent.post('/api/v1/payments').send({
      invoiceId: 'inv-1003',
      method: 'cash',
      transactionId: 'AUDIT-PARTIAL-1',
      amount: 1,
    });
    expect(created.status).toBe(201);
    expect(created.body.data.amount).toBe(1);
    const invoices = await agent.get('/api/v1/invoices');
    const invoice = invoices.body.data.find((row: { id: string }) => row.id === 'inv-1003');
    expect(invoice.paid).toBe(false);
    expect(invoice.total).toBe(22680);
  });

  it('rejects an unknown method and a non-finite amount', async () => {
    const method = await agent.post('/api/v1/payments').send({
      invoiceId: 'inv-1005',
      method: 'bitcoin',
      transactionId: 'AUDIT-BITCOIN-1',
      amount: 10,
    });
    expect(method.status).toBe(400);
    const infinite = await agent
      .post('/api/v1/payments')
      .set('Content-Type', 'application/json')
      .send(
        '{"invoiceId":"inv-1005","method":"cash","transactionId":"AUDIT-INF-1","amount":1e309}'
      );
    expect(infinite.status).toBe(400);
  });

  it('rejects a repeated transaction id', async () => {
    const again = await agent.post('/api/v1/payments').send({
      invoiceId: 'inv-1005',
      method: 'cash',
      transactionId: 'AUDIT-PARTIAL-1',
      amount: 1,
    });
    expect(again.status).toBe(409);
  });
});
