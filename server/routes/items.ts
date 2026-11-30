import { Router } from 'express';
import { paramId, parseListQuery, sendKnownError } from '../http.ts';
import type { Store } from '../store/types.ts';

export function itemsRouter(store: Store): Router {
  const router = Router();

  router.get('/api/v1/items', (req, res) => {
    try {
      res.json(store.listItems(parseListQuery(req.query)));
    } catch (error) {
      if (!sendKnownError(res, error)) throw error;
    }
  });

  router.post('/api/v1/items', (req, res) => {
    try {
      const { name, sku, category, quantity, price, lowStockThreshold } = req.body ?? {};
      const item = store.createItem({
        name: String(name ?? ''),
        sku: String(sku ?? ''),
        category: String(category ?? 'General'),
        quantity: Number(quantity ?? 0),
        price,
        lowStockThreshold,
      });
      res.status(201).json({ data: item });
    } catch (error) {
      if (!sendKnownError(res, error)) throw error;
    }
  });

  router.patch('/api/v1/items/:id', (req, res) => {
    try {
      const item = store.updateItem(paramId(req.params.id), req.body ?? {});
      res.json({ data: item });
    } catch (error) {
      if (!sendKnownError(res, error)) throw error;
    }
  });

  router.delete('/api/v1/items/:id', (req, res) => {
    try {
      store.deleteItem(paramId(req.params.id));
      res.json({ message: 'Item deleted.' });
    } catch (error) {
      if (!sendKnownError(res, error)) throw error;
    }
  });

  return router;
}
