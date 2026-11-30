import type { Request, Response } from 'express';
import { ValidationError } from '../domain/money.ts';
import type { ListQuery } from './store/types.ts';

export class NotFoundError extends Error {
  readonly status = 404;
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class ConflictError extends Error {
  readonly status = 409;
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

export function paramId(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export function parseListQuery(query: Request['query']): ListQuery {
  const limitRaw = Array.isArray(query.limit) ? query.limit[0] : query.limit;
  const cursorRaw = Array.isArray(query.cursor) ? query.cursor[0] : query.cursor;
  return {
    limit: limitRaw === undefined ? undefined : Number(limitRaw),
    cursor: cursorRaw === undefined ? null : String(cursorRaw),
  };
}

export function sendKnownError(res: Response, error: unknown): boolean {
  if (
    error instanceof ValidationError ||
    error instanceof NotFoundError ||
    error instanceof ConflictError
  ) {
    res.status(error.status).json({ error: error.message });
    return true;
  }
  return false;
}
