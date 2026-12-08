import path from 'path';
import { readFileSync } from 'node:fs';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { ZodError } from 'zod';
import express, {
  type Express,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import { GoogleGenAI } from '@google/genai';
import { cert, getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth, type DecodedIdToken } from 'firebase-admin/auth';
import {
  applyEmulatorEnvironment,
  PRODUCTION_MARKER_FILE,
  resolveFirebaseTarget,
  STAGING_MARKER_FILE,
  type FirebaseTarget,
} from '../services/firebaseTarget.ts';
import { resolveProductionRuntime } from './productionFirebase.ts';
import { resolveStagingRuntime } from './stagingFirebase.ts';
import { restoreLedger, RestoreConflict } from './restoreLedger.ts';
import {
  createFirestoreRateLimitStore,
  createRateLimiter,
  securityHeaders,
  type RateLimitStore,
} from './httpGuards.ts';
import { createAdminLedgerStore } from './ledger/adminStore.ts';
import { createLedgerLogger } from './ledger/log.ts';
import { mountLedgerRoutes } from './ledger/routes.ts';
import { createPlanGuard, loadPlanAccess } from './plan.ts';
import { GRACE_DAYS, TRIAL_DAYS } from '../domain/plan.ts';

export type AuthRequest = Request & {
  user?: DecodedIdToken;
};

export type CreateAppOptions = {
  env?: NodeJS.ProcessEnv;
  adminApp?: App;
  adminAuth?: Auth;
  database?: Firestore;
  rateLimitStore?: RateLimitStore;
  serveSpa?: boolean;
};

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

function initFirebase(env: NodeJS.ProcessEnv): {
  target: FirebaseTarget;
  adminApp: App;
  adminAuth: Auth;
  database: Firestore;
} {
  const target = resolveFirebaseTarget(env);
  if (target.mode === 'emulator') {
    applyEmulatorEnvironment(env, target);
  }
  const staging = resolveStagingRuntime(target, env, () =>
    readFileSync(path.resolve(process.cwd(), 'dist', STAGING_MARKER_FILE), 'utf8')
  );
  const production = staging
    ? null
    : resolveProductionRuntime(target, env, () =>
        readFileSync(path.resolve(process.cwd(), 'dist', PRODUCTION_MARKER_FILE), 'utf8')
      );
  let adminApp: App;
  if (staging) {
    try {
      adminApp = initializeApp(
        { projectId: target.projectId, credential: cert(staging) },
        'shonchoy-staging'
      );
    } catch {
      throw new Error('Unable to initialize Firebase Admin with the dedicated staging service account.');
    }
  } else if (production) {
    try {
      adminApp = initializeApp(
        { projectId: target.projectId, credential: cert(production) },
        'shonchoy-production'
      );
    } catch {
      throw new Error('Unable to initialize Firebase Admin with the dedicated production service account.');
    }
  } else {
    adminApp = getApps().length ? getApp() : initializeApp({ projectId: target.projectId });
  }
  const database =
    target.mode === 'hosted' && target.firestoreDatabaseId
      ? getFirestore(adminApp, target.firestoreDatabaseId)
      : getFirestore(adminApp);
  return { target, adminApp, adminAuth: getAuth(adminApp), database };
}

/**
 * Build the Express app without listening. Used by local `server.ts` and the
 * Vercel `api/entry.ts` → bundled `api/index.js` entry. Additive B-1 ledger routes are mounted; browser
 * Firestore writes remain unchanged until B-2.
 */
export async function createApp(options: CreateAppOptions = {}): Promise<Express> {
  const env = options.env ?? process.env;
  const boot =
    options.adminApp && options.adminAuth && options.database
      ? {
          target: resolveFirebaseTarget(env),
          adminApp: options.adminApp,
          adminAuth: options.adminAuth,
          database: options.database,
        }
      : initFirebase(env);

  if (!options.adminApp && boot.target.mode === 'emulator') {
    console.log(
      `Shonchoy local Firebase: emulator project ${boot.target.projectId}, Firestore ${boot.target.firestoreEmulatorHost}, Auth ${boot.target.authEmulatorHost}. Set SHONCHOY_ALLOW_HOSTED_FIREBASE=1 to use the hosted project instead.`
    );
  } else if (!options.adminApp && env.NODE_ENV !== 'production' && boot.target.mode === 'hosted') {
    console.warn(
      `Shonchoy local Firebase: using hosted project ${boot.target.projectId} because SHONCHOY_ALLOW_HOSTED_FIREBASE=1.`
    );
  }

  const app = express();
  app.disable('x-powered-by');
  app.use(
    securityHeaders({
      production: env.NODE_ENV === 'production',
      enforceCsp: env.SHONCHOY_CSP_ENFORCE === '1',
    })
  );

  const requireAuth: RequestHandler = async (req, res, next) => {
    const authReq = req as AuthRequest;
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Unauthorized: Missing authentication token.' });
    }
    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      return res.status(401).json({ error: 'Unauthorized: Empty authentication token.' });
    }
    try {
      authReq.user = await boot.adminAuth.verifyIdToken(token);
      return next();
    } catch (err) {
      console.error('Firebase ID token verification failed:', err);
      return res.status(401).json({ error: 'Unauthorized: Invalid or expired session.' });
    }
  };

  const rateLimits = options.rateLimitStore ?? createFirestoreRateLimitStore(boot.database);
  const perOwner = (
    windowMs: number,
    max: number,
    scope: string,
    onStoreError: 'fail-open' | 'fail-closed'
  ) =>
    createRateLimiter({
      windowMs,
      max,
      scope,
      store: rateLimits,
      onStoreError,
      key: (req) => (req as AuthRequest).user?.uid,
    });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Subscription state for the owner banner. The same plan document is read
  // again by the write guard below, so the browser can never talk itself out
  // of a view-only lock.
  app.get('/api/v1/plan', requireAuth, async (req: AuthRequest, res) => {
    try {
      const access = await loadPlanAccess(boot.database, req.user!.uid);
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({ ...access, trialDays: TRIAL_DAYS, graceDays: GRACE_DAYS });
    } catch (error) {
      console.error('Plan status lookup failed:', error);
      return res.status(503).json({
        error: 'Plan status is unavailable. Please try again.',
        code: 'shonchoy/plan-unavailable',
      });
    }
  });

  app.post(
    '/api/v1/restore',
    requireAuth,
    perOwner(10 * 60_000, 5, 'restore', 'fail-closed'),
    express.json({ limit: '4mb' }),
    async (req: AuthRequest, res) => {
      if (!req.user?.email_verified) {
        return res.status(403).json({ error: 'A verified owner account is required.' });
      }
      try {
        return res.json(await restoreLedger(boot.database, req.user.uid, req.body));
      } catch (error) {
        if (error instanceof ZodError) {
          return res.status(400).json({ error: 'Invalid backup at ' + error.issues[0].path.join('.') });
        }
        if (error instanceof RestoreConflict) {
          return res.status(409).json({ error: error.message });
        }
        return res
          .status(409)
          .json({ error: 'Restore could not commit. Check database access, backup size and record conflicts.' });
      }
    }
  );

  app.use(express.json({ limit: '100kb' }));

  mountLedgerRoutes({
    app,
    requireAuth,
    guardWrite: createPlanGuard({ database: boot.database }),
    store: createAdminLedgerStore(boot.database),
    log: createLedgerLogger(),
    limiters: {
      sale: perOwner(60_000, 120, 'sale', 'fail-open'),
      payment: perOwner(60_000, 120, 'payment', 'fail-open'),
      correction: perOwner(60_000, 60, 'correction', 'fail-open'),
      itemCreate: perOwner(10 * 60_000, 300, 'item-create', 'fail-open'),
    },
  });

  const advisorEnabled = env.SHONCHOY_ENABLE_ADVISOR === '1';
  app.post(
    '/api/v1/assistant',
    requireAuth,
    perOwner(60 * 60_000, 20, 'advisor', 'fail-closed'),
    async (req: AuthRequest, res: Response) => {
      if (!advisorEnabled) {
        return res.status(503).json({ error: 'The business advisor is turned off for this shop.' });
      }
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
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        const languageRule =
          safeLocale === 'bn'
            ? 'Respond in clear, natural Bengali (বাংলা) using ৳ for Taka amounts.'
            : 'Respond in clear, concise English using ৳ for Taka amounts.';
        const response = await ai.models.generateContent({
          model: 'gemini-2.0-flash',
          contents: `STORE DATA SNAPSHOT:\n${JSON.stringify(snapshot, null, 2)}\n\nSHOP OWNER QUESTION:\n${cleanQuestion}`,
          config: {
            systemInstruction: `You are Shonchoy AI Business Advisor for a retail/wholesale business in Bangladesh. ${languageRule} Give direct, actionable recommendations grounded strictly in the store snapshot numbers (inventory levels, unpaid invoices, bKash/Nagad/Cash payments, and sales figures). Keep responses concise and practical.`,
          },
        });
        return res.json({ answer: response.text ?? '' });
      } catch (err) {
        console.error('Gemini assistant error:', err);
        return res.status(502).json({
          error: 'Unable to generate AI insights right now. Please try again shortly.',
        });
      }
    }
  );

  const serveSpa = options.serveSpa !== false;
  if (serveSpa) {
    if (env.NODE_ENV !== 'production') {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distPath));
      app.get('/{*path}', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  return app;
}
