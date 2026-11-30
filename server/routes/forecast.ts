import { Router } from 'express';
import { buildForecast, FORECAST_METHOD } from '../../domain/forecast.ts';
import type { Invoice } from '../../types.ts';
import { parseListQuery, sendKnownError } from '../http.ts';
import type { Store } from '../store/types.ts';

export function allInvoices(store: Store): Invoice[] {
  const rows: Invoice[] = [];
  let cursor: string | null = null;
  do {
    const page = store.listInvoices({ limit: 200, cursor });
    rows.push(...page.data);
    cursor = page.nextCursor;
  } while (cursor);
  return rows;
}

export function forecastRouter(store: Store): Router {
  const router = Router();
  router.get('/api/v1/forecast', (req, res) => {
    try {
      parseListQuery(req.query);
      res.json({ data: buildForecast(allInvoices(store)), method: FORECAST_METHOD });
    } catch (error) {
      if (!sendKnownError(res, error)) throw error;
    }
  });
  return router;
}
