import { Router } from 'express';
import { paramId, parseListQuery, sendKnownError } from '../http.ts';
import type { Store } from '../store/types.ts';

export function customersRouter(store: Store): Router {
  const router = Router();

  router.get('/api/v1/customers', (req, res) => {
    try {
      res.json(store.listCustomers(parseListQuery(req.query)));
    } catch (error) {
      if (!sendKnownError(res, error)) throw error;
    }
  });

  router.post('/api/v1/customers', (req, res) => {
    try {
      const { name, phone, currentAddress, addressNote } = req.body ?? {};
      const customer = store.createCustomer({
        name: String(name ?? ''),
        phone: String(phone ?? ''),
        currentAddress: String(currentAddress ?? ''),
        addressNote,
      });
      res.status(201).json({ data: customer });
    } catch (error) {
      if (!sendKnownError(res, error)) throw error;
    }
  });

  router.patch('/api/v1/customers/:id', (req, res) => {
    try {
      const customer = store.updateCustomer(paramId(req.params.id), req.body ?? {});
      res.json({ data: customer });
    } catch (error) {
      if (!sendKnownError(res, error)) throw error;
    }
  });

  router.delete('/api/v1/customers/:id', (req, res) => {
    try {
      store.deleteCustomer(paramId(req.params.id));
      res.json({ message: 'Customer deleted.' });
    } catch (error) {
      if (!sendKnownError(res, error)) throw error;
    }
  });

  return router;
}
