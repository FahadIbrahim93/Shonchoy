import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { LedgerError } from './errors.ts';
import { adjustStock, archive, cancelInvoice, createItem } from './corrections.ts';
import { createSale, recordPayment } from './ledger.ts';
import type { LedgerStore } from './port.ts';
import { safeErrorFields, uidHash } from '../httpGuards.ts';

type AuthedRequest = Request & { user?: DecodedIdToken };
type Handler = (store: LedgerStore, uid: string, body: unknown) => Promise<unknown>;
type Middleware = (req: Request, res: Response, next: NextFunction) => unknown;

export type LedgerScope = 'sale' | 'payment' | 'correction' | 'item-create';

/** Per-route JSON body caps (C8). A sale of 50 lines is about 6 KB. */
export const BODY_LIMITS = { sale: '32kb', payment: '4kb', correction: '8kb', 'item-create': '8kb' } as const;

// The server ledger API. The owner is always the verified token's uid;
// nothing in the body can name another shop (schemas are strict).
export function ledgerRouter(options: {
  store: () => LedgerStore;
  requireAuth: Middleware;
  limit: (scope: LedgerScope) => Middleware;
  log?: (entry: Record<string, unknown>) => void;
}): Router {
  const router = express.Router();
  const log = options.log ?? ((entry) => console.log(JSON.stringify(entry)));
  const verified = (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user?.email_verified) {
      return res.status(403).json({ error: 'A verified owner account is required.', code: 'shonchoy/email-unverified' });
    }
    return next();
  };
  const json = (scope: LedgerScope) => express.json({ limit: BODY_LIMITS[scope], strict: true });

  const route = (handler: Handler, merge?: (req: Request) => Record<string, unknown>) =>
    async (req: AuthedRequest, res: Response) => {
      const uid = req.user!.uid;
      const started = Date.now();
      const entry = { event: 'ledger', route: req.route?.path, uidHash: uidHash(uid) };
      try {
        const raw = req.body;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          throw new LedgerError('shonchoy/invalid-request', 'Send a JSON object.');
        }
        const body = { ...raw, ...(merge?.(req) ?? {}) };
        const result = await handler(options.store(), uid, body);
        log({ ...entry, ok: true, ms: Date.now() - started });
        return res.json(result);
      } catch (error) {
        if (error instanceof LedgerError) {
          log({ ...entry, ok: false, code: error.code, ms: Date.now() - started });
          return res.status(error.status).json({ error: error.message, code: error.code, details: error.details });
        }
        // No error message: Firestore errors can quote document paths with the uid (B2-5).
        log({ ...entry, ok: false, code: 'internal', ms: Date.now() - started, ...safeErrorFields(error) });
        return res.status(500).json({ error: 'The ledger could not save this change. Nothing was written. Please try again.', code: 'shonchoy/internal' });
      }
    };

  // Order per route: verify token -> verified email -> rate limit (its own
  // short transaction, outside the ledger transaction) -> size-capped JSON -> handler.
  const chain = (scope: LedgerScope) =>
    [options.requireAuth, verified, options.limit(scope), json(scope)] as express.RequestHandler[];
  router.post('/sales', ...chain('sale'), route(createSale));
  router.post('/payments', ...chain('payment'), route(recordPayment));
  router.post('/invoices/:invoiceId/cancel', ...chain('correction'), route(cancelInvoice, (req) => ({ invoiceId: req.params.invoiceId })));
  router.post('/stock-adjustments', ...chain('correction'), route(adjustStock));
  router.post('/items', ...chain('item-create'), route(createItem));
  router.post('/items/:id/archive', ...chain('correction'),
    route((store, uid, body) => archive(store, uid, 'items', body), (req) => ({ id: req.params.id })));
  router.post('/customers/:id/archive', ...chain('correction'),
    route((store, uid, body) => archive(store, uid, 'customers', body), (req) => ({ id: req.params.id })));

  // Body parser errors (too large, malformed JSON) answer in the ledger's shape.
  router.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    const type = (error as { type?: string })?.type;
    if (type === 'entity.too.large') {
      return res.status(413).json({ error: 'This request is too large.', code: 'shonchoy/payload-too-large' });
    }
    if (type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Send valid JSON.', code: 'shonchoy/invalid-request' });
    }
    return next(error);
  });
  return router;
}
