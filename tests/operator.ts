import type { Express } from 'express';
import request from 'supertest';

export function operatorAgent(app: Express) {
  const agent = request.agent(app);
  return agent
    .post('/api/v1/session')
    .send({ password: process.env.OPERATOR_PASSWORD })
    .expect(200)
    .then(() => agent);
}
