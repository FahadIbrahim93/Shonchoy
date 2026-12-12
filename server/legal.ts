import type { Express, NextFunction, Request, RequestHandler, Response } from 'express';
import type { Firestore } from 'firebase-admin/firestore';
import { LEGAL_VERSION, isLegalLocale, type LegalLocale } from '../domain/legal.ts';
import { captureServerError } from './observability.ts';

export type ConsentRecord = {
  version: string;
  locale: LegalLocale;
  acceptedAt: string;
};

/**
 * Where acceptances live. One record per owner per document version; a record
 * is written once and never changed, so it stands as evidence of what the owner
 * agreed to and when (server clock, not the browser's).
 */
export interface ConsentStore {
  get(uid: string, version: string): Promise<ConsentRecord | null>;
  /** Idempotent: a second acceptance of the same version returns the first record. */
  accept(uid: string, version: string, locale: LegalLocale, now: Date): Promise<ConsentRecord>;
}

export function createMemoryConsentStore(): ConsentStore {
  const records = new Map<string, ConsentRecord>();
  return {
    async get(uid, version) {
      return records.get(`${uid}/${version}`) ?? null;
    },
    async accept(uid, version, locale, now) {
      const key = `${uid}/${version}`;
      const existing = records.get(key);
      if (existing) return existing;
      const record = { version, locale, acceptedAt: now.toISOString() };
      records.set(key, record);
      return record;
    },
  };
}

function toIso(value: unknown): string {
  if (value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (value instanceof Date) return value.toISOString();
  return String(value ?? '');
}

/** Firestore path: users/{uid}/legalConsents/{version}. Clients can neither read nor write it. */
export function createFirestoreConsentStore(db: Firestore): ConsentStore {
  const ref = (uid: string, version: string) =>
    db.collection('users').doc(uid).collection('legalConsents').doc(version);
  const read = (data: Record<string, unknown>): ConsentRecord => ({
    version: String(data.version),
    locale: isLegalLocale(data.locale) ? data.locale : 'en',
    acceptedAt: toIso(data.acceptedAt),
  });
  return {
    async get(uid, version) {
      const snap = await ref(uid, version).get();
      return snap.exists ? read(snap.data() as Record<string, unknown>) : null;
    },
    async accept(uid, version, locale, now) {
      const doc = ref(uid, version);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(doc);
        if (snap.exists) return read(snap.data() as Record<string, unknown>);
        tx.create(doc, { version, locale, acceptedAt: now, uid });
        return { version, locale, acceptedAt: now.toISOString() };
      });
    },
  };
}

type AuthRequest = Request & { user?: { uid?: string; email_verified?: boolean } };

function requireVerifiedOwner(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.user?.uid) {
    return res.status(401).json({ error: 'Unauthorized: Missing authentication token.', code: 'shonchoy/unauthorized' });
  }
  if (!req.user.email_verified) {
    return res.status(403).json({ error: 'A verified owner account is required.', code: 'shonchoy/forbidden' });
  }
  return next();
}

/**
 * Gate for the server write routes: the owner must have a record for the current
 * legal version. A missing record answers 403 shonchoy/consent-required; a
 * store that cannot answer fails closed with 503, because an unreadable record
 * must not count as consent.
 */
export function requireLegalConsent(store: ConsentStore, version: string = LEGAL_VERSION): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const uid = (req as AuthRequest).user?.uid;
    try {
      const record = await store.get(uid!, version);
      if (record) return next();
      return res.status(403).json({
        error: 'Please read and accept the Terms of Service and Privacy Policy before continuing.',
        code: 'shonchoy/consent-required',
        version,
      });
    } catch (error) {
      captureServerError(error, {
        route: req.path,
        status: 503,
        requestId: (req as Request & { requestId?: string }).requestId,
        uid,
      });
      return res
        .status(503)
        .json({ error: 'Could not reach the account service. Please try again.', code: 'shonchoy/unavailable' });
    }
  };
}

/**
 * GET  /api/v1/legal/consent  → { version, accepted, acceptedAt }
 * POST /api/v1/legal/consent  { version, locale } → { version, accepted: true, acceptedAt }
 *
 * The POST must name the current version, so a browser showing old text cannot
 * record acceptance of new text (409 shonchoy/legal-version-changed).
 */
export function mountLegalRoutes(deps: {
  app: Express;
  requireAuth: RequestHandler;
  limiter: RequestHandler;
  store: ConsentStore;
  version?: string;
  now?: () => Date;
}): void {
  const { app, requireAuth, limiter, store } = deps;
  const version = deps.version ?? LEGAL_VERSION;
  const now = deps.now ?? (() => new Date());
  const failed = (res: Response, error: unknown, req: AuthRequest) => {
    captureServerError(error, {
      route: '/api/v1/legal/consent',
      status: 503,
      requestId: (req as Request & { requestId?: string }).requestId,
      uid: req.user?.uid,
    });
    return res.status(503).json({ error: 'Could not reach the account service. Please try again.', code: 'shonchoy/unavailable' });
  };

  app.get('/api/v1/legal/consent', requireAuth, requireVerifiedOwner, limiter, async (req: AuthRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const record = await store.get(req.user!.uid!, version);
      return res.json({ version, accepted: Boolean(record), acceptedAt: record?.acceptedAt ?? null });
    } catch (error) {
      return failed(res, error, req);
    }
  });

  app.post('/api/v1/legal/consent', requireAuth, requireVerifiedOwner, limiter, async (req: AuthRequest, res) => {
    const body = (req.body ?? {}) as { version?: unknown; locale?: unknown };
    if (typeof body.version !== 'string' || !isLegalLocale(body.locale)) {
      return res.status(400).json({ error: 'Invalid request.', code: 'shonchoy/invalid-request' });
    }
    if (body.version !== version) {
      return res.status(409).json({
        error: 'The terms have changed. Please read the new version.',
        code: 'shonchoy/legal-version-changed',
        version,
      });
    }
    try {
      const record = await store.accept(req.user!.uid!, version, body.locale, now());
      return res.json({ version, accepted: true, acceptedAt: record.acceptedAt });
    } catch (error) {
      return failed(res, error, req);
    }
  });
}
