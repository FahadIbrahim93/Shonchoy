import path from 'path';
import express from 'express';
import { requireOperator } from './auth/gate.ts';
import { issueSession, passwordMatches, sessionCookieName } from './auth/session.ts';
import { assistantRouter } from './routes/assistant.ts';
import { customersRouter } from './routes/customers.ts';
import { forecastRouter } from './routes/forecast.ts';
import { invoicesRouter } from './routes/invoices.ts';
import { itemsRouter } from './routes/items.ts';
import { paymentsRouter } from './routes/payments.ts';
import { openAppStore } from './store/open.ts';
import type { Store } from './store/types.ts';

export interface AppOptions {
  store?: Store;
  complete?: (prompt: string) => Promise<string>;
}

function cookieOptions(): {
  httpOnly: true;
  sameSite: 'lax';
  path: string;
  secure: boolean;
} {
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: process.env.NODE_ENV === 'production',
  };
}

export async function createApp(options: AppOptions = {}) {
  let store = options.store;
  if (!store) {
    try {
      store = openAppStore();
    } catch (error) {
      console.error(error);
      if (process.env.SHONCHOY_DISABLE_LISTEN === '1') throw error;
      process.exit(1);
    }
  }

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const started = Date.now();
    const requestPath = req.originalUrl.split('?')[0] || req.path;
    res.on('finish', () => {
      console.log(
        `request method=${req.method} path=${requestPath} status=${res.statusCode} durationMs=${Date.now() - started}`
      );
    });
    next();
  });

  app.get('/api/v1/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/v1/session', (req, res) => {
    if (!passwordMatches(String(req.body?.password ?? ''))) {
      res.status(401).json({ error: 'Sign in required.' });
      return;
    }
    const session = issueSession();
    res.cookie(sessionCookieName(), session.token, { ...cookieOptions(), maxAge: session.maxAgeMs });
    res.json({ ok: true });
  });

  app.post('/api/v1/session/logout', (_req, res) => {
    res.clearCookie(sessionCookieName(), cookieOptions());
    res.json({ ok: true });
  });

  app.use('/api/v1', requireOperator);
  app.use(itemsRouter(store));
  app.use(customersRouter(store));
  app.use(invoicesRouter(store));
  app.use(paymentsRouter(store));
  app.use(forecastRouter(store));
  app.use(assistantRouter(store, options.complete));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = process.env.SHONCHOY_DIST_DIR
      ? path.resolve(process.env.SHONCHOY_DIST_DIR)
      : path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else if (process.env.SHONCHOY_DISABLE_LISTEN !== '1') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  return app;
}
