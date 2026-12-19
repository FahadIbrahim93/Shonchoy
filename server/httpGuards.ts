import { hashOwnerId } from './safeLog.ts';
import type { NextFunction, Request, Response } from 'express';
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
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 700);
}

export function createMemoryRateLimitStore(): RateLimitStore {
  const hits = new Map<string, { count: number; expiresAt: number }>();
  return {
    async consume({ uid, scope, windowMs, max, now }) {
      const bucket = Math.floor(now / windowMs);
      const id = bucketId(uid, scope, bucket);
      if (hits.size >= 10_000) {
        for (const [key, value] of hits) if (value.expiresAt <= now) hits.delete(key);
      }
      // A per-instance fallback must also have a hard memory ceiling. When
      // every slot is active, refuse new keys rather than growing without bound.
      if (!hits.has(id) && hits.size >= 10_000) {
        throw new Error('Rate limit memory store capacity exceeded');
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

export type RateLimitStoreErrorPolicy = 'fail-open' | 'fail-closed';

// A Firestore call that hangs (never resolves or rejects) would otherwise stall
// the request indefinitely. After this deadline the shared-store consume is
// treated exactly like a rejected consume, so the existing onStoreError policy
// from #76 applies unchanged: fail-closed answers 503, fail-open continues
// (still bounded by the per-instance local counter).
export const RATE_LIMIT_STORE_TIMEOUT_MS = 1500;

export class RateLimitStoreTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Rate limit store did not answer within ${timeoutMs} ms`);
    this.name = 'RateLimitStoreTimeoutError';
  }
}

function consumeWithTimeout(
  store: RateLimitStore,
  input: Parameters<RateLimitStore['consume']>[0],
  timeoutMs: number
): Promise<RateLimitDecision> {
  return new Promise<RateLimitDecision>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new RateLimitStoreTimeoutError(timeoutMs));
    }, timeoutMs);
    // A late answer after the timeout is ignored; a late rejection is swallowed
    // so it cannot become an unhandled rejection.
    Promise.resolve()
      .then(() => store.consume(input))
      .then(
        (decision) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(decision);
        },
        (error: unknown) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(error);
        }
      );
  });
}

// Per-owner fixed-window limiter. Pass a shared store (Firestore or an in-memory
// store that outlives one middleware instance) so counts survive process
// restarts and multiple instances. Without a store, a private in-memory map is
// used for local/unit paths only.
//
// onStoreError (default fail-closed): when the shared store throws, fail-closed
// answers 503; fail-open logs and lets the request through (sale/payment/
// correction/item-create must not block the till on a limiter outage).
export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  scope: string;
  key: (req: Request) => string | undefined;
  now?: () => number;
  store?: RateLimitStore;
  onStoreError?: RateLimitStoreErrorPolicy;
  onStoreFailure?: (error: unknown, meta: { uid: string; scope: string }) => void;
  /** Per-instance fallback counter, especially important for fail-open money routes. */
  localStore?: RateLimitStore;
  /** How long to wait for the shared store before treating it as failed. */
  storeTimeoutMs?: number;
}) {
  const store = options.store ?? createMemoryRateLimitStore();
  const now = options.now ?? Date.now;
  const localStore = options.localStore;
  const onStoreError = options.onStoreError ?? 'fail-closed';
  const storeTimeoutMs = options.storeTimeoutMs ?? RATE_LIMIT_STORE_TIMEOUT_MS;
  return async (req: Request, res: Response, next: NextFunction) => {
    const uid = options.key(req);
    if (!uid) return next();
    const input = {
      uid,
      scope: options.scope,
      windowMs: options.windowMs,
      max: options.max,
      now: now(),
    };
    // The local counter protects this instance if the shared Firestore store
    // fails open. It is not a replacement for the shared cross-instance limit.
    if (localStore) {
      let localDecision: RateLimitDecision;
      try {
        localDecision = await localStore.consume(input);
      } catch (error) {
        // The fallback is the only remaining abuse-control boundary when the
        // shared store fails open. If it is unavailable too, fail closed.
        (options.onStoreFailure ?? defaultRateLimitFailureLog)(error, {
          uid,
          scope: options.scope,
        });
        return res.status(503).json({
          error: 'Rate limit service unavailable. Please try again.',
          code: 'shonchoy/rate-limit-unavailable',
        });
      }
      if (localDecision.ok === false) {
        res.setHeader('Retry-After', String(localDecision.retryAfterSec));
        return res.status(429).json({
          error: 'Too many requests. Please wait and try again.',
          code: 'shonchoy/rate-limited',
        });
      }
    }
    consumeWithTimeout(store, input, storeTimeoutMs)
      .then((decision) => {
        if (decision.ok === false) {
          res.setHeader('Retry-After', String(decision.retryAfterSec));
          return res.status(429).json({
            error: 'Too many requests. Please wait and try again.',
            code: 'shonchoy/rate-limited',
          });
        }
        return next();
      })
      .catch((error: unknown) => {
        if (onStoreError === 'fail-open') {
          (options.onStoreFailure ?? defaultRateLimitFailureLog)(error, {
            uid,
            scope: options.scope,
          });
          return next();
        }
        if (onStoreError === 'fail-closed') {
          return res.status(503).json({
            error: 'Rate limit service unavailable. Please try again.',
            code: 'shonchoy/rate-limit-unavailable',
          });
        }
        const _exhaustive: never = onStoreError;
        return next(_exhaustive);
      });
  };
}

function defaultRateLimitFailureLog(
  _error: unknown,
  meta: { uid: string; scope: string }
): void {
  console.warn(
    JSON.stringify({
      type: 'ratelimit-unavailable',
      scope: meta.scope,
      uidHash: hashOwnerId(meta.uid),
    })
  );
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
