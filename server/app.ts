import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { ZodError } from 'zod';
import { GoogleGenAI } from '@google/genai';
import { restoreLedger, RestoreConflict } from './restoreLedger.ts';
import {
  createFirestoreRateLimitStore, createRateLimiter, safeErrorFields, securityHeaders, uidHash,
  type RateLimitFailPolicy, type RateLimitStore,
} from './httpGuards.ts';
import { adminLedgerStore } from './ledger/adminStore.ts';
import { ledgerRouter, type LedgerScope } from './ledger/routes.ts';
import type { LedgerStore } from './ledger/port.ts';

interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

export interface AppDeps {
  verifyIdToken: (token: string) => Promise<DecodedIdToken>;
  db: () => Firestore;
  /** Ledger storage; defaults to the Admin SDK store on db(). */
  ledgerStore?: () => LedgerStore;
  /** Rate-limit counters; defaults to Firestore `rateLimits` on db(). */
  rateLimitStore?: RateLimitStore;
  now?: () => number;
  /** Limiter store timeout; defaults to RATE_LIMIT_TIMEOUT_MS (tests shorten it). */
  rateLimitTimeoutMs?: number;
  log?: (entry: Record<string, unknown>) => void;
}

export interface AppOptions {
  env?: NodeJS.ProcessEnv;
  /** Serve dist/ and the SPA fallback (npm start). Vercel serves public/** itself. */
  serveDist?: boolean;
  deps?: AppDeps;
}

/** Per-scope limits and the policy when the limiter store itself fails (design §7). */
export const RATE_LIMITS: Record<LedgerScope | 'restore' | 'advisor', { windowMs: number; max: number; failPolicy: RateLimitFailPolicy }> = {
  sale: { windowMs: 60_000, max: 120, failPolicy: 'open' },
  payment: { windowMs: 60_000, max: 120, failPolicy: 'open' },
  correction: { windowMs: 60_000, max: 60, failPolicy: 'open' },
  'item-create': { windowMs: 10 * 60_000, max: 300, failPolicy: 'open' },
  restore: { windowMs: 10 * 60_000, max: 5, failPolicy: 'closed' },
  advisor: { windowMs: 60 * 60_000, max: 20, failPolicy: 'closed' },
};

async function defaultDeps(env: NodeJS.ProcessEnv): Promise<AppDeps> {
  // The guard (#25) runs inside firebaseRuntime() before any Admin call.
  const { firebaseRuntime } = await import('./runtime.ts');
  const runtime = firebaseRuntime(env);
  return { verifyIdToken: (token) => runtime.auth.verifyIdToken(token), db: () => runtime.db };
}

function sanitizeText(value: unknown, maxLen = 200): string {
  return String(value ?? '')
    .trim()
    .slice(0, maxLen);
}

function safeFinite(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function sanitizeSnapshot(raw: unknown) {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const unpaidCustomers = Array.isArray(s.unpaidCustomers)
    ? s.unpaidCustomers.slice(0, 20).map((c) => {
        const row = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
        return {
          invoiceNumber: sanitizeText(row.invoiceNumber, 64),
          customerName: sanitizeText(row.customerName, 160),
          total: safeFinite(row.total),
        };
      })
    : [];

  const lowStockItems = Array.isArray(s.lowStockItems)
    ? s.lowStockItems.slice(0, 25).map((it) => {
        const row = (it && typeof it === 'object' ? it : {}) as Record<string, unknown>;
        return {
          name: sanitizeText(row.name, 160),
          sku: sanitizeText(row.sku, 64),
          quantity: safeFinite(row.quantity),
          threshold: safeFinite(row.threshold),
          price: safeFinite(row.price),
        };
      })
    : [];

  const recentPaymentMethods = Array.isArray(s.recentPaymentMethods)
    ? s.recentPaymentMethods.slice(0, 10).map((p) => {
        const row = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
        return {
          method: sanitizeText(row.method, 32),
          amount: safeFinite(row.amount),
        };
      })
    : [];

  return {
    currency: 'BDT (৳)',
    totalRevenue: safeFinite(s.totalRevenue),
    unpaidCount: safeFinite(s.unpaidCount),
    unpaidTotal: safeFinite(s.unpaidTotal),
    unpaidCustomers,
    lowStockItems,
    inventoryCount: safeFinite(s.inventoryCount),
    recentPaymentMethods,
  };
}


/** Builds the Express app without listening. server.ts listens; api/index.ts exports it to Vercel. */
export async function createApp(options: AppOptions = {}) {
  const env = options.env ?? process.env;
  const deps = options.deps ?? await defaultDeps(env);
  const log = deps.log ?? ((entry: Record<string, unknown>) => console.log(JSON.stringify(entry)));
  let limiterStore: RateLimitStore | undefined = deps.rateLimitStore;
  const limiterStoreFor = (): RateLimitStore => {
    limiterStore ??= createFirestoreRateLimitStore(deps.db());
    return limiterStore;
  };
  const limit = (scope: keyof typeof RATE_LIMITS) => {
    const policy = RATE_LIMITS[scope];
    return createRateLimiter({
      ...policy,
      scope,
      // Resolved per call so a Firestore client is only created when needed.
      store: { consume: (input) => limiterStoreFor().consume(input) },
      key: (req) => (req as AuthRequest).user?.uid,
      now: deps.now,
      timeoutMs: deps.rateLimitTimeoutMs,
      log,
    });
  };

  const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Unauthorized: Missing authentication token.', code: 'shonchoy/unauthenticated' });
    }
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      return res.status(401).json({ error: 'Unauthorized: Empty authentication token.', code: 'shonchoy/unauthenticated' });
    }
    try {
      req.user = await deps.verifyIdToken(token);
      return next();
    } catch (err) {
      log({ severity: 'WARNING', event: 'auth-rejected', code: (err as { code?: string })?.code ?? 'unknown' });
      return res.status(401).json({ error: 'Unauthorized: Invalid or expired session.', code: 'shonchoy/unauthenticated' });
    }
  };

  const app = express();
  app.disable('x-powered-by');
  app.use(
    securityHeaders({
      production: env.NODE_ENV === 'production',
      enforceCsp: env.SHONCHOY_CSP_ENFORCE === '1',
    })
  );

  // No auth, no data, no Firestore read.
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  app.use('/api/v1/ledger', ledgerRouter({
    store: deps.ledgerStore ?? (() => adminLedgerStore(deps.db())),
    requireAuth: requireAuth as never,
    limit: (scope) => limit(scope),
    log,
  }));

  // Restore keeps its 4 MB cap; its limiter is the shared Firestore one and fails closed.
  app.post('/api/v1/restore', requireAuth, limit('restore'), express.json({ limit: '4mb' }), async (req: AuthRequest, res) => {
    if (!req.user?.email_verified) return res.status(403).json({error: 'A verified owner account is required.'});
    try {
      return res.json(await restoreLedger(deps.db(), req.user.uid, req.body));
    } catch (error) {
      if (error instanceof ZodError) return res.status(400).json({error: 'Invalid backup at ' + error.issues[0].path.join('.')});
      if (error instanceof RestoreConflict) return res.status(409).json({error: error.message});
      log({ severity: 'ERROR', event: 'restore-failed', uidHash: uidHash(req.user.uid), ...safeErrorFields(error) });
      return res.status(409).json({error: 'Restore could not commit. Check database access, backup size and record conflicts.'});
    }
  });
  app.use(express.json({ limit: '100kb' }));

  // Authenticated Server-Side Gemini AI Assistant Endpoint
  // The advisor sends shop data to an outside model provider, so it stays off
  // until SHONCHOY_ENABLE_ADVISOR=1 is set after a data-handling review.
  const advisorEnabled = env.SHONCHOY_ENABLE_ADVISOR === '1';
  const advisorOff = (_req: Request, res: Response, next: NextFunction) =>
    advisorEnabled ? next() : res.status(503).json({ error: 'The business advisor is turned off for this shop.' });
  app.post('/api/v1/assistant', requireAuth, advisorOff, limit('advisor'), async (req: AuthRequest, res: Response) => {
    if (!req.user?.email_verified) {
      return res.status(403).json({ error: 'A verified owner account is required.' });
    }
    const { question, locale = 'en', snapshot: rawSnapshot } = req.body ?? {};
    const cleanQuestion = sanitizeText(question, 1000);
    if (!cleanQuestion) {
      return res.status(400).json({ error: 'Please enter a question for the business advisor.' });
    }
    const safeLocale = locale === 'bn' ? 'bn' : 'en';

    const apiKey = env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'PLACEHOLDER_API_KEY') {
      return res.status(503).json({
        error: 'Gemini API key is not configured. Please set GEMINI_API_KEY in Settings > Secrets.',
      });
    }

    try {
      const snapshot = sanitizeSnapshot(rawSnapshot);
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const languageRule =
        safeLocale === 'bn'
          ? 'Respond in clear, natural Bengali (বাংলা) using ৳ for Taka amounts.'
          : 'Respond in clear, concise English using ৳ for Taka amounts.';

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `STORE DATA SNAPSHOT:\n${JSON.stringify(snapshot, null, 2)}\n\nSHOP OWNER QUESTION:\n${cleanQuestion}`,
        config: {
          systemInstruction: `You are Shonchoy AI Business Advisor for a retail/wholesale business in Bangladesh. ${languageRule} Give direct, actionable recommendations grounded strictly in the store snapshot numbers (inventory levels, unpaid invoices, bKash/Nagad/Cash payments, and sales figures). Keep responses concise and practical.`,
        },
      });

      return res.json({ answer: response.text ?? '' });
    } catch (err) {
      log({ severity: 'ERROR', event: 'advisor-failed', uidHash: uidHash(req.user.uid), ...safeErrorFields(err) });
      return res.status(502).json({
        error: 'Unable to generate AI insights right now. Please try again shortly.',
      });
    }
  });


  if (options.serveDist) {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }
  return app;
}
