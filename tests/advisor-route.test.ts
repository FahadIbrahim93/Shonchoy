import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { seedIfEmpty, openDatabase } from '../server/store/sqlite';
import { operatorAgent } from './operator';

const phone = '+880 1711-482910';

async function shop(complete?: (prompt: string) => Promise<string>) {
  const dir = mkdtempSync(path.join(tmpdir(), 'shonchoy-advisor-'));
  const store = openDatabase(path.join(dir, 'advisor.sqlite'));
  seedIfEmpty(store);
  const app = await createApp({ store, complete });
  const agent = await operatorAgent(app);
  return { app, agent };
}

describe('POST /api/v1/assistant', () => {
  beforeEach(() => {
    delete process.env.GEMINI_API_KEY;
  });

  it('returns the briefing when the API key is missing', async () => {
    const { agent } = await shop();
    const response = await agent.post('/api/v1/assistant').send({
      question: 'Which items need restocking urgently?',
      locale: 'en',
    });
    expect(response.status).toBe(200);
    expect(response.body.source).toBe('briefing');
    expect(JSON.stringify(response.body)).not.toContain(phone);
  });

  it('replaces an ungrounded model answer with the briefing', async () => {
    const { agent } = await shop(async () => 'Reorder 40 units');
    const response = await agent.post('/api/v1/assistant').send({
      question: 'Which items need restocking urgently?',
      locale: 'en',
    });
    expect(response.status).toBe(200);
    expect(response.body.source).toBe('briefing');
    expect(response.body.grounded).toBe(false);
  });

  it('keeps a model answer that repeats a memo quantity', async () => {
    const { agent } = await shop(async () => 'SHN-OIL-005 has 8 on hand');
    const response = await agent.post('/api/v1/assistant').send({
      question: 'Which items need restocking urgently?',
      locale: 'en',
    });
    expect(response.status).toBe(200);
    expect(response.body.source).toBe('model');
    expect(response.body.answer).toContain('8');
  });

  it('rejects a question longer than 1000 characters', async () => {
    const { agent } = await shop(async () => '8');
    const response = await agent.post('/api/v1/assistant').send({
      question: 'a'.repeat(1001),
      locale: 'en',
    });
    expect(response.status).toBe(400);
  });

  it('returns 429 on the 21st call in the window', async () => {
    const { agent } = await shop(async () => 'SHN-OIL-005 has 8 on hand');
    let last = 200;
    for (let i = 0; i < 21; i += 1) {
      const response = await agent.post('/api/v1/assistant').send({
        question: 'Which items need restocking urgently?',
        locale: 'en',
      });
      last = response.status;
    }
    expect(last).toBe(429);
  });

  it('requires a session', async () => {
    const { app } = await shop();
    const response = await request(app).post('/api/v1/assistant').send({
      question: 'Which items need restocking urgently?',
      locale: 'en',
    });
    expect(response.status).toBe(401);
  });
});
