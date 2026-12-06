import type { NextFunction, Request, Response } from 'express';

// A small fixed-window limiter kept in this process's memory. It bounds abuse
// from one account on one server instance only. It is NOT a security boundary
// on Vercel or any multi-instance host: each function instance keeps its own
// counts, and a cold start resets them. A global limit needs a shared store,
// which is a separate, approved change.
export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  key: (req: Request) => string | undefined;
  now?: () => number;
}) {
  const hits = new Map<string, { start: number; count: number }>();
  const now = options.now ?? Date.now;
  return (req: Request, res: Response, next: NextFunction) => {
    const key = options.key(req);
    if (!key) return next();
    const t = now();
    // Drop expired windows so the map cannot grow without bound.
    if (hits.size > 10_000) {
      for (const [k, v] of hits) if (t - v.start >= options.windowMs) hits.delete(k);
    }
    const entry = hits.get(key);
    if (!entry || t - entry.start >= options.windowMs) {
      hits.set(key, { start: t, count: 1 });
      return next();
    }
    entry.count += 1;
    if (entry.count > options.max) {
      const retryAfter = Math.ceil((entry.start + options.windowMs - t) / 1000);
      res.setHeader('Retry-After', String(Math.max(1, retryAfter)));
      return res.status(429).json({ error: 'Too many requests. Please wait and try again.' });
    }
    return next();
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
