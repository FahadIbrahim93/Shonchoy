import path from 'path';
import { readFileSync } from 'node:fs';
import { getFirestore } from 'firebase-admin/firestore';
import { ZodError } from 'zod';
import { restoreLedger, RestoreConflict } from './server/restoreLedger.ts';
import express, { type NextFunction, type Request, type Response } from 'express';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { applyEmulatorEnvironment, resolveFirebaseTarget, STAGING_MARKER_FILE } from './services/firebaseTarget.ts';
import { resolveStagingRuntime } from './server/stagingFirebase.ts';
import {
  createFirestoreRateLimitStore,
  createRateLimiter,
  securityHeaders,
} from './server/httpGuards.ts';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();

const firebaseTarget = resolveFirebaseTarget(process.env);
if (firebaseTarget.mode === 'emulator') {
  applyEmulatorEnvironment(process.env, firebaseTarget);
  console.log(
    `Shonchoy local Firebase: emulator project ${firebaseTarget.projectId}, Firestore ${firebaseTarget.firestoreEmulatorHost}, Auth ${firebaseTarget.authEmulatorHost}. Set SHONCHOY_ALLOW_HOSTED_FIREBASE=1 to use the hosted project instead.`
  );
} else if (process.env.NODE_ENV !== 'production') {
  console.warn(
    `Shonchoy local Firebase: using hosted project ${firebaseTarget.projectId} because SHONCHOY_ALLOW_HOSTED_FIREBASE=1.`
  );
}

const staging = resolveStagingRuntime(
  firebaseTarget, process.env, () => readFileSync(path.resolve(process.cwd(), 'dist', STAGING_MARKER_FILE), 'utf8')
);
function initStagingApp(options: NonNullable<typeof staging>) {
  try {
    return initializeApp({ projectId: firebaseTarget.projectId, credential: cert(options) }, 'shonchoy-staging');
  } catch {
    throw new Error('Unable to initialize Firebase Admin with the dedicated staging service account.');
  }
}
const adminApp = staging
  ? initStagingApp(staging)
  : getApps().length ? getApp() : initializeApp({ projectId: firebaseTarget.projectId });
const adminAuth = getAuth(adminApp);

interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing authentication token.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: Empty authentication token.' });
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.user = decoded;
    return next();
  } catch (err) {
    console.error('Firebase ID token verification failed:', err);
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired session.' });
  }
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

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(
    securityHeaders({
      production: process.env.NODE_ENV === 'production',
      enforceCsp: process.env.SHONCHOY_CSP_ENFORCE === '1',
    })
  );
  const database =
    firebaseTarget.mode === 'hosted' && firebaseTarget.firestoreDatabaseId
      ? getFirestore(adminApp, firebaseTarget.firestoreDatabaseId)
      : getFirestore(adminApp);
  // Per-owner limits shared across instances and cold starts through Firestore
  // fixed-window counters (see server/httpGuards.ts). Keys stay on the verified uid.
  const rateLimits = createFirestoreRateLimitStore(database);
  const perOwner = (windowMs: number, max: number, scope: string) =>
    createRateLimiter({
      windowMs,
      max,
      scope,
      store: rateLimits,
      key: (req) => (req as AuthRequest).user?.uid,
    });
  app.post('/api/v1/restore', requireAuth, perOwner(10 * 60_000, 5, 'restore'), express.json({ limit: '4mb' }), async (req: AuthRequest, res) => {
    if (!req.user?.email_verified) return res.status(403).json({error: 'A verified owner account is required.'});
    try {
      return res.json(await restoreLedger(database, req.user.uid, req.body));
    } catch (error) {
      if (error instanceof ZodError) return res.status(400).json({error: 'Invalid backup at ' + error.issues[0].path.join('.')});
      if (error instanceof RestoreConflict) return res.status(409).json({error: error.message});
      return res.status(409).json({error: 'Restore could not commit. Check database access, backup size and record conflicts.'});
    }
  });
  app.use(express.json({ limit: '100kb' }));

  // Authenticated Server-Side Gemini AI Assistant Endpoint
  // The advisor sends shop data to an outside model provider, so it stays off
  // until SHONCHOY_ENABLE_ADVISOR=1 is set after a data-handling review.
  const advisorEnabled = process.env.SHONCHOY_ENABLE_ADVISOR === '1';
  app.post('/api/v1/assistant', requireAuth, perOwner(60 * 60_000, 20, 'advisor'), async (req: AuthRequest, res: Response) => {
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

    const apiKey = process.env.GEMINI_API_KEY;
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
      console.error('Gemini assistant error:', err);
      return res.status(502).json({
        error: 'Unable to generate AI insights right now. Please try again shortly.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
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

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Shonchoy server running on http://0.0.0.0:${port}`);
  });
}

startServer();
