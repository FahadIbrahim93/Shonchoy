import { Router } from 'express';
import { parseListQuery, sendKnownError } from '../http.ts';
import type { Store } from '../store/types.ts';

export function paymentsRouter(store: Store): Router {
  const router = Router();

  router.get('/api/v1/payments', (req, res) => {
    try {
      res.json(store.listPayments(parseListQuery(req.query)));
    } catch (error) {
      if (!sendKnownError(res, error)) throw error;
    }
  });

  router.post('/api/v1/payments', (req, res) => {
    try {
      const { invoiceId, method, transactionId, amount } = req.body ?? {};
      if (!invoiceId || !transactionId) {
        res.status(400).json({
          error: 'Invoice, payment method, transaction ID, and amount are required.',
        });
        return;
      }
      const payment = store.recordPayment({
        invoiceId: String(invoiceId),
        method,
        transactionId: String(transactionId),
        amountTaka: amount,
      });
      res.status(201).json({ data: payment });
    } catch (error) {
      if (!sendKnownError(res, error)) throw error;
    }
  });

  return router;
}
