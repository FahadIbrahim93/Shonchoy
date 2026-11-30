import type { NextFunction, Request, Response } from 'express';
import { readCookie, readSession, sessionCookieName } from './session.ts';

export function requireOperator(req: Request, res: Response, next: NextFunction): void {
  const token = readCookie(req.header('cookie'), sessionCookieName());
  const session = readSession(token);
  if (!session) {
    res.status(401).json({ error: 'Sign in required.' });
    return;
  }
  res.locals.sessionId = session.id;
  next();
}
