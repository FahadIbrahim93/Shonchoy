import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import {
  planDocPath,
  resolvePlanAccess,
  type PlanAccess,
  type PlanRecord,
} from '../domain/plan.ts';

type PlanReader = {
  doc: (path: string) => {
    get: () => Promise<{
      exists: boolean;
      data: () => Record<string, unknown> | undefined;
    }>;
  };
};

const PLAN_STATES = new Set(['trial', 'active', 'grace', 'readOnly']);

function isoString(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  const candidate = value as { toDate?: () => Date };
  if (typeof candidate.toDate === 'function') {
    return candidate.toDate().toISOString();
  }
  return null;
}

/** Normalise a Firestore plan document into the shared plan record shape. */
export function readPlanRecord(
  data: Record<string, unknown> | undefined | null
): PlanRecord {
  if (!data) return {};
  const state = typeof data.state === 'string' && PLAN_STATES.has(data.state)
    ? data.state
    : undefined;
  return {
    state,
    trialEndsAt: isoString(data.trialEndsAt),
    paidThrough: isoString(data.paidThrough),
    graceEndsAt: isoString(data.graceEndsAt),
    note: typeof data.note === 'string' ? data.note : undefined,
  };
}

export async function loadPlanAccess(
  database: Firestore,
  uid: string,
  now: Date = new Date()
): Promise<PlanAccess> {
  const snapshot = await database.doc(planDocPath(uid)).get();
  return resolvePlanAccess(readPlanRecord(snapshot.data()), now);
}

function defaultLookupFailure(error: unknown, meta: { uid: string }): void {
  console.warn(
    JSON.stringify({
      type: 'plan-lookup-unavailable',
      uid: meta.uid,
      reason: error instanceof Error ? error.message.slice(0, 200) : 'unknown',
    })
  );
}

/**
 * Block new ledger writes for a view-only shop. Reads, export and restore stay
 * available: an owner must always be able to see their books and recover them.
 *
 * A plan-store outage fails open, matching the sale/payment rate-limiter
 * policy — the till must not stop because billing state could not be read.
 */
export function createPlanGuard(options: {
  database: Firestore;
  now?: () => Date;
  onLookupError?: (error: unknown, meta: { uid: string }) => void;
}): RequestHandler {
  const clock = options.now ?? (() => new Date());
  return async (req: Request, res: Response, next: NextFunction) => {
    const uid = (req as Request & { user?: { uid?: string } }).user?.uid;
    if (!uid) return next();
    try {
      const access = await loadPlanAccess(options.database, uid, clock());
      if (access.writeAllowed) return next();
      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(403).json({
        error:
          'Your subscription has ended. Your records stay available to view and export, but new sales and changes are paused until payment is recorded.',
        code: 'shonchoy/plan-read-only',
        details: { planState: access.state },
      });
    } catch (error) {
      (options.onLookupError ?? defaultLookupFailure)(error, { uid });
      return next();
    }
  };
}

export type { PlanAccess, PlanRecord } from '../domain/plan.ts';
