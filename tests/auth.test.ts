import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { operatorAgent } from './operator';

describe('operator session', () => {
  let app: import('express').Express;

  beforeAll(async () => {
    delete process.env.SHONCHOY_DB;
    process.env.SHONCHOY_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'shonchoy-auth-'));
    const { createApp } = await import('../server');
    app = await createApp();
  });

  it('rejects data routes without a session', async () => {
    const customers = await request(app).get('/api/v1/customers');
    expect(customers.status).toBe(401);
    expect(customers.body).toEqual({ error: 'Sign in required.' });
    const payment = await request(app).post('/api/v1/payments').send({
      invoiceId: 'inv-1003',
      method: 'cash',
      transactionId: 'NO-SESSION',
      amount: 1,
    });
    expect(payment.status).toBe(401);
  });

  it('rejects the wrong password and sets no cookie', async () => {
    const wrong = await request(app).post('/api/v1/session').send({ password: 'not-the-password' });
    expect(wrong.status).toBe(401);
    expect(wrong.headers['set-cookie']).toBeUndefined();
  });

  it('accepts the operator password and then rejects a tampered cookie', async () => {
    const agent = await operatorAgent(app);
    const customers = await agent.get('/api/v1/customers');
    expect(customers.status).toBe(200);
    expect(Array.isArray(customers.body.data)).toBe(true);
    const tampered = await request(app)
      .get('/api/v1/customers')
      .set('Cookie', 'shonchoy_session=1.not-a-session.tampered');
    expect(tampered.status).toBe(401);
  });
});
