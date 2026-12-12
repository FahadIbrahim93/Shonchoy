import type { Express, NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError } from 'zod';
import { CustomerMatchError } from '../../services/customerMatch.ts';
import { buildDayEndReport } from '../../services/dayEndReport.ts';
import { LedgerError, isLedgerError } from './errors.ts';
import {
  createLedgerLogger,
  outcomeForStatus,
  type LedgerLogger,
} from './log.ts';
import {
  archiveBodySchema,
  cancelBodySchema,
  createItemBodySchema,
  dayEndQuerySchema,
  paymentBodySchema,
  saleBodySchema,
  stockAdjustBodySchema,
} from './schemas.ts';
import type { AdminLedgerStore } from './types.ts';
import { captureServerError } from '../observability.ts';

type AuthRequest = Request & {
  user?: { uid?: string; email_verified?: boolean };
};

export type LedgerRouterDeps = {
  app: Express;
  requireAuth: RequestHandler;
  store: AdminLedgerStore;
  limiters: {
    sale: RequestHandler;
    payment: RequestHandler;
    correction: RequestHandler;
    itemCreate: RequestHandler;
    report: RequestHandler;
  };
  /** Refuses a write until the owner has accepted the current legal documents. */
  requireConsent: RequestHandler;
  log?: LedgerLogger;
};

function requireVerifiedOwner(req: AuthRequest, res: Response, next: NextFunction) {
  if (!req.user?.uid) {
    return res.status(401).json({
      error: 'Unauthorized: Missing authentication token.',
      code: 'shonchoy/unauthorized',
    });
  }
  if (!req.user.email_verified) {
    return res.status(403).json({
      error: 'A verified owner account is required.',
      code: 'shonchoy/forbidden',
    });
  }
  return next();
}

function sendError(res: Response, error: unknown): Response {
  if (error instanceof ZodError) {
    const path = error.issues[0]?.path?.join('.') || '';
    return res.status(400).json({
      error: path ? `Invalid request at ${path}` : 'Invalid request.',
      code: 'shonchoy/invalid-request',
    });
  }
  if (error instanceof CustomerMatchError) {
    return res.status(409).json({
      error: error.message,
      code: error.code,
      customerId: error.customerId,
    });
  }
  if (isLedgerError(error)) {
    return res.status(error.status).json({
      error: error.message,
      code: error.code,
      details: error.details,
    });
  }
  return res.status(500).json({
    error: 'The ledger request could not be completed.',
    code: 'shonchoy/invalid-request',
  });
}

/**
 * Mount additive B-1 ledger routes on an Express app.
 * Does not replace restore/advisor wiring in server.ts.
 */
export function mountLedgerRoutes(deps: LedgerRouterDeps): void {
  const { app, requireAuth, store, limiters, requireConsent } = deps;
  const log = deps.log ?? createLedgerLogger();

  const wrap =
    (
      route: string,
      requestIdOf: (req: Request) => string | undefined,
      handler: (req: AuthRequest, res: Response) => Promise<unknown>
    ): RequestHandler =>
    async (req, res) => {
      const started = Date.now();
      const authReq = req as AuthRequest;
      try {
        const body = await handler(authReq, res);
        if (res.headersSent) return;
        const replayed =
          body && typeof body === 'object' && 'replayed' in body
            ? Boolean((body as { replayed?: boolean }).replayed)
            : false;
        log({
          route,
          uid: authReq.user?.uid,
          requestId: requestIdOf(req),
          outcome: outcomeForStatus(200, replayed),
          ms: Date.now() - started,
        });
        return res.json(body);
      } catch (error) {
        const response = sendError(res, error);
        const status = response.statusCode || 500;
        if (status >= 500) {
          captureServerError(error, {
            route,
            status,
            requestId: (req as Request & { requestId?: string }).requestId,
            uid: authReq.user?.uid,
          });
        }
        const code =
          error instanceof LedgerError
            ? error.code
            : error instanceof CustomerMatchError
              ? error.code
              : error instanceof ZodError
                ? 'shonchoy/invalid-request'
                : undefined;
        log({
          route,
          uid: authReq.user?.uid,
          requestId: requestIdOf(req),
          outcome: outcomeForStatus(status),
          ms: Date.now() - started,
          code,
        });
      }
    };

  const gate = (limiter: RequestHandler) => [requireAuth, requireVerifiedOwner, limiter];
  // Reads stay open; every write must also carry the owner's consent.
  const writeGate = (limiter: RequestHandler) => [...gate(limiter), requireConsent];

  app.post(
    '/api/v1/ledger/sales',
    ...writeGate(limiters.sale),
    wrap(
      '/api/v1/ledger/sales',
      (req) => (req.body as { requestId?: string } | undefined)?.requestId,
      async (req) => {
        const body = saleBodySchema.parse(req.body);
        return store.createSale(req.user!.uid!, body);
      }
    )
  );

  app.post(
    '/api/v1/ledger/payments',
    ...writeGate(limiters.payment),
    wrap(
      '/api/v1/ledger/payments',
      (req) => (req.body as { transactionId?: string } | undefined)?.transactionId,
      async (req) => {
        const body = paymentBodySchema.parse(req.body);
        return store.recordPayment(req.user!.uid!, body);
      }
    )
  );

  app.post(
    '/api/v1/ledger/invoices/:id/cancel',
    ...writeGate(limiters.correction),
    wrap(
      '/api/v1/ledger/invoices/:id/cancel',
      (req) => (req.body as { requestId?: string } | undefined)?.requestId,
      async (req) => {
        const body = cancelBodySchema.parse(req.body);
        const invoiceId = String(req.params.id || '');
        return store.cancelInvoice(req.user!.uid!, { ...body, invoiceId });
      }
    )
  );

  app.post(
    '/api/v1/ledger/stock-adjustments',
    ...writeGate(limiters.correction),
    wrap(
      '/api/v1/ledger/stock-adjustments',
      (req) => (req.body as { requestId?: string } | undefined)?.requestId,
      async (req) => {
        const body = stockAdjustBodySchema.parse(req.body);
        return store.adjustStock(req.user!.uid!, body);
      }
    )
  );

  app.post(
    '/api/v1/ledger/items',
    ...writeGate(limiters.itemCreate),
    wrap(
      '/api/v1/ledger/items',
      (req) => (req.body as { requestId?: string } | undefined)?.requestId,
      async (req) => {
        const body = createItemBodySchema.parse(req.body);
        return store.createItem(req.user!.uid!, body);
      }
    )
  );

  app.post(
    '/api/v1/ledger/items/:id/archive',
    ...writeGate(limiters.correction),
    wrap(
      '/api/v1/ledger/items/:id/archive',
      (req) => (req.body as { requestId?: string } | undefined)?.requestId,
      async (req) => {
        const body = archiveBodySchema.parse(req.body);
        return store.archiveItem(req.user!.uid!, {
          requestId: body.requestId,
          id: String(req.params.id || ''),
        });
      }
    )
  );

  app.post(
    '/api/v1/ledger/customers/:id/archive',
    ...writeGate(limiters.correction),
    wrap(
      '/api/v1/ledger/customers/:id/archive',
      (req) => (req.body as { requestId?: string } | undefined)?.requestId,
      async (req) => {
        const body = archiveBodySchema.parse(req.body);
        return store.archiveCustomer(req.user!.uid!, {
          requestId: body.requestId,
          id: String(req.params.id || ''),
        });
      }
    )
  );

  // Day-end numbers must not depend on the client's capped live-listener window.
  app.get(
    '/api/v1/ledger/reports/day-end',
    ...gate(limiters.report),
    wrap(
      '/api/v1/ledger/reports/day-end',
      () => undefined,
      async (req) => {
        const { day } = dayEndQuerySchema.parse(req.query);
        const { invoices, payments, creditNotes } = await store.dayEnd(
          req.user!.uid!,
          day
        );
        return buildDayEndReport(day, invoices, payments, creditNotes);
      }
    )
  );

  // All-time money totals: the client listener keeps only the newest 400 rows.
  app.get(
    '/api/v1/ledger/reports/collections',
    ...gate(limiters.report),
    wrap(
      '/api/v1/ledger/reports/collections',
      () => undefined,
      async (req) => store.collections(req.user!.uid!)
    )
  );
}
