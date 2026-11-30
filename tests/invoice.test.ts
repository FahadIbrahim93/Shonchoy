import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import type { Agent } from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { allocateInvoiceNumber } from '../domain/invoiceNumber';
import { operatorAgent } from './operator';

describe('allocateInvoiceNumber', () => {
  it('uses the UTC year and the next sequence', () => {
    const allocated = allocateInvoiceNumber(1005, new Date('2027-01-02T00:00:00.000Z'));
    expect(allocated).toEqual({ seq: 1006, invoiceNumber: 'INV-2027-1006' });
  });

  it('does not derive the sequence from a list length', () => {
    const first = allocateInvoiceNumber(1005, new Date('2026-11-27T00:00:00.000Z'));
    const second = allocateInvoiceNumber(first.seq, new Date('2026-11-27T00:00:00.000Z'));
    expect(second.invoiceNumber).toBe('INV-2026-1007');
  });
});

describe('POST /api/v1/invoices', () => {
  let app: import('express').Express;
  let agent: Agent;

  beforeAll(async () => {
    delete process.env.SHONCHOY_DB;
    process.env.SHONCHOY_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'shonchoy-inv-'));
    const { createApp } = await import('../server');
    app = await createApp();
    agent = await operatorAgent(app);
  });

  it('rejects a non-numeric quantity and leaves stock unchanged', async () => {
    const created = await agent
      .post('/api/v1/invoices')
      .send({
        customerName: 'Audit Probe',
        items: [{ itemId: 'itm-1', quantity: 'nope', price: 1 }],
        vatRate: 5,
        paid: false,
      });
    expect(created.status).toBe(400);
    const items = await agent.get('/api/v1/items');
    const rice = items.body.data.find((row: { id: string }) => row.id === 'itm-1');
    expect(rice.quantity).toBe(42);
  });

  it('copies the catalog price onto the line', async () => {
    const created = await agent
      .post('/api/v1/invoices')
      .send({
        customerName: 'Audit Probe',
        items: [{ itemId: 'itm-1', quantity: 1, price: 1 }],
        vatRate: 5,
        paid: false,
      });
    expect(created.status).toBe(201);
    expect(created.body.data.items[0].price).toBe(3450);
    const items = await agent.get('/api/v1/items');
    const rice = items.body.data.find((row: { id: string }) => row.id === 'itm-1');
    expect(rice.quantity).toBe(41);
  });
});
