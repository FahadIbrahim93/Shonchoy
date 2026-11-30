import { Router } from 'express';
import { parsePaymentMethod } from '../../domain/money.ts';
import { paramId, parseListQuery, sendKnownError } from '../http.ts';
import type { Store } from '../store/types.ts';

export function invoicesRouter(store: Store): Router {
  const router = Router();

  router.get('/api/v1/invoices', (req, res) => {
    try {
      res.json(store.listInvoices(parseListQuery(req.query)));
    } catch (error) {
      if (!sendKnownError(res, error)) throw error;
    }
  });

  router.post('/api/v1/invoices', (req, res) => {
    try {
      const body = req.body ?? {};
      const items = Array.isArray(body.items) ? body.items : [];
      const paid = Boolean(body.paid);
      let notePayment: { method: 'bkash' | 'nagad' | 'cash'; transactionId: string } | undefined;
      if (paid) {
        const method = body.paymentMethod ? parsePaymentMethod(body.paymentMethod) : 'cash';
        const supplied = body.transactionId ? String(body.transactionId).trim() : '';
        notePayment = {
          method,
          transactionId:
            supplied || `${method.slice(0, 3).toUpperCase()}-${Date.now().toString().slice(-6)}`,
        };
      }
      const invoice = store.createInvoice({
        customerId: body.customerId ? String(body.customerId) : undefined,
        customerName: String(body.customerName ?? ''),
        customerPhone: body.customerPhone ? String(body.customerPhone) : undefined,
        customerAddress: body.customerAddress ? String(body.customerAddress) : undefined,
        lines: items.map((line: { itemId?: string; quantity?: number }) => ({
          itemId: String(line.itemId ?? ''),
          quantity: line.quantity as number,
        })),
        vatRate: body.vatRate,
        notePayment,
      });
      res.status(201).json({ data: invoice });
    } catch (error) {
      if (!sendKnownError(res, error)) throw error;
    }
  });

  router.delete('/api/v1/invoices/:id', (req, res) => {
    try {
      store.deleteInvoice(paramId(req.params.id));
      res.json({ message: 'Invoice deleted.' });
    } catch (error) {
      if (!sendKnownError(res, error)) throw error;
    }
  });

  return router;
}
