import type { NextFunction, Request, Response } from 'express';
import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';

export type RateLimitDecision =
  | { ok: true }
  | { ok: false; retryAfterSec: number };

// Shared fixed-window counter used by every server instance. The document id is
// uid + scope + window bucket, so two processes and a cold start share one count.
export type RateLimitStore = {
  consume(input: {
    uid: string;
    scope: string;
    windowMs: number;
    max: number;
    now: number;
  }): Promise<RateLimitDecision>;
};

function bucketId(uid: string, scope: string, bucket: number): string {
  const raw = `${uid}_${scope}_${bucket}`;
  return raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 700);
}

export function createMemoryRateLimitStore(): RateLimitStore {
  const hits = new Map<string, { count: number; expiresAt: number }>();
  return {
    async consume({ uid, scope, windowMs, max, now }) {
      const bucket = Math.floor(now / windowMs);
      const id = bucketId(uid, scope, bucket);
      if (hits.size > 10_000) {
        for (const [key, value] of hits) if (value.expiresAt <= now) hits.delete(key);
      }
      const entry = hits.get(id);
      const count = entry && entry.expiresAt > now ? entry.count : 0;
      if (count >= max) {
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil(((bucket + 1) * windowMs - now) / 1000)) };
      }
      hits.set(id, { count: count + 1, expiresAt: (bucket + 1) * windowMs });
      return { ok: true };
    },
  };
}

export function createFirestoreRateLimitStore(db: Firestore): RateLimitStore {
  return {
    async consume({ uid, scope, windowMs, max, now }) {
      const bucket = Math.floor(now / windowMs);
      const ref = db.collection('rateLimits').doc(bucketId(uid, scope, bucket));
      const expiresAt = new Date((bucket + 1) * windowMs);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const count = snap.exists ? Number(snap.data()?.count || 0) : 0;
        if (count >= max) {
          return {
            ok: false as const,
            retryAfterSec: Math.max(1, Math.ceil(((bucket + 1) * windowMs - now) / 1000)),
          };
        }
        tx.set(ref, { count: count + 1, expiresAt, scope, uid }, { merge: true });
        return { ok: true as const };
      });
    },
  };
}

export type RateLimitFailPolicy = 'open' | 'closed';

/** How long the limiter waits for its store before treating it as unavailable (B2-4). */
export const RATE_LIMIT_TIMEOUT_MS = 1_500;

/**
 * The only error fields that may reach a log line (B2-5). Firestore and gRPC
 * messages can quote document paths, which carry the owner's uid, so the
 * message is never logged: only the error's class name and a short code.
 */
export function safeErrorFields(error: unknown): { errorName: string; errorCode?: string } {
  const name = error instanceof Error ? error.name : typeof error;
  const raw = (error as { code?: unknown } | null)?.code;
  const code = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw : '';
  return {
    errorName: /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(name) ? name : 'Error',
    ...(/^[A-Za-z0-9/_.-]{1,64}$/.test(code) ? { errorCode: code } : {}),
  };
}

class RateLimitTimeout extends Error {
  code = 'ratelimit-timeout';
  constructor() { super('The rate limiter did not answer in time.'); this.name = 'RateLimitTimeout'; }
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new RateLimitTimeout()), ms); });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/** sha256 of the uid, truncated: lets a person find one owner's log lines without logging the uid. */
export function uidHash(uid: string): string {
  return createHash('sha256').update(uid).digest('hex').slice(0, 16);
}

// Per-owner fixed-window limiter (from PR #32, commit 986c81f, plus a fail
// policy per scope). Pass a shared store (Firestore, or an in-memory store
// that outlives one middleware instance) so counts survive process restarts
// and multiple instances. Without a store, a private in-memory map is used for
// local/unit paths only.
//
// It runs as middleware before the route handler, so its one read and one
// write are their own short transaction and never part of a ledger
// transaction: a limiter failure can't abort or retry a sale.
//
// If the store call fails or takes longer than `timeoutMs` (default 1.5 s): `open` lets the request through and logs one
// structured `ratelimit-unavailable` line (till routes: blocking a sale is
// worse than a missed limit); `closed` answers 503 (restore, advisor).
export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  scope: string;
  key: (req: Request) => string | undefined;
  now?: () => number;
  store?: RateLimitStore;
  failPolicy?: RateLimitFailPolicy;
  log?: (entry: Record<string, unknown>) => void;
  timeoutMs?: number;
}) {
  const store = options.store ?? createMemoryRateLimitStore();
  const timeoutMs = options.timeoutMs ?? RATE_LIMIT_TIMEOUT_MS;
  const now = options.now ?? Date.now;
  const failPolicy = options.failPolicy ?? 'closed';
  const log = options.log ?? ((entry: Record<string, unknown>) => console.warn(JSON.stringify(entry)));
  return (req: Request, res: Response, next: NextFunction) => {
    const uid = options.key(req);
    if (!uid) return next();
    let consumed: Promise<RateLimitDecision>;
    try {
      consumed = Promise.resolve(store.consume({
        uid,
        scope: options.scope,
        windowMs: options.windowMs,
        max: options.max,
        now: now(),
      }));
    } catch (error) {
      consumed = Promise.reject(error);
    }
    // A slow store must not hold the till: past the timeout it counts as unavailable.
    withTimeout(consumed, timeoutMs)
      .then(
        (decision) => {
          if (decision.ok === false) {
            res.setHeader('Retry-After', String(decision.retryAfterSec));
            return res.status(429).json({ error: 'Too many requests. Please wait and try again.', code: 'shonchoy/rate-limited' });
          }
          return next();
        },
        (error: unknown) => {
          log({
            severity: 'WARNING',
            event: 'ratelimit-unavailable',
            scope: options.scope,
            uidHash: uidHash(uid),
            failPolicy,
            ...safeErrorFields(error),
          });
          if (failPolicy === 'open') return next();
          return res.status(503).json({
            error: 'This action is paused for a moment. Nothing was changed. Please try again shortly.',
            code: 'shonchoy/rate-limit-unavailable',
          });
        }
      );
  };
}

// Origins the app needs: Firebase Auth's Google popup, Firestore and Google
// APIs for the optional Workspace link, and the Google Fonts stylesheet and
// font files that index.html loads.
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' https://apis.google.com https://www.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com",
  "frame-src https://*.firebaseapp.com https://accounts.google.com https://apis.google.com https://docs.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

// The policy ships in report-only mode: browsers log violations to the
// console without blocking anything. Switch SHONCHOY_CSP_ENFORCE=1 on only after
// Google sign-in and the Workspace link have been checked on staging with it.
export function securityHeaders(options: { production: boolean; enforceCsp: boolean }) {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    if (options.production) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      res.setHeader(
        options.enforceCsp ? 'Content-Security-Policy' : 'Content-Security-Policy-Report-Only',
        contentSecurityPolicy
      );
    }
    next();
  };
}
