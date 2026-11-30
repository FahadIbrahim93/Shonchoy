# SQLite and operator session evidence — 2026-11-30

| Command | Exit |
|---|---:|
| `npm test` | 0 |
| `npm run lint` | 0 |

What the suite showed:

- `tests/sqlite-ledger.test.ts`: rice quantity 42 and `price_paisa` 345000; an invoice for 5 copies the catalog `price_paisa` 345000 and leaves quantity 37; a 1 taka payment leaves `paid` 0; the remainder sets `paid` 1; another payment throws `ValidationError`; method `bitcoin` throws `ValidationError` before a row is written; `listInvoices({ limit: 1 })` returns one row and a cursor; `limit: 201` throws `ValidationError`.
- `tests/auth.test.ts`: `GET /api/v1/customers` without a cookie is 401 `{"error":"Sign in required."}`. `POST /api/v1/payments` without a cookie is 401. The wrong password is 401 and sets no cookie. The operator password then allows `GET /api/v1/customers` 200. A tampered `shonchoy_session` cookie is 401.
- `tests/request-log.test.ts`: one health line matches `^request method=GET path=/api/v1/health status=200 durationMs=\d+$`. A payment log line does not contain the transaction id or `invoiceId`.

Live process, `NODE_ENV=production`, port 3456:

| Request | Result |
|---|---|
| `GET /api/v1/health` | 200 `{"ok":true}` |
| `GET /api/v1/customers` with no cookie | 401 `{"error":"Sign in required."}` |
| `GET /` | 200, SPA shell |

`server.ts` does not contain `createSeedData` or `generateContent`. Money columns in `server/store/sqlite.ts` are integer paisa. HTTP JSON is still taka. `.env.example` has `OPERATOR_PASSWORD` and `SESSION_SECRET` and no longer has `HIGH_STOCK_THRESHOLD`.

Chrome loaded `http://127.0.0.1:3456/`, showed the operator password form, and after submit showed the overview: collected revenue ৳57,886.5, invoice `INV-2026-1003` unpaid at ৳22,680, and the chart caption “Heuristic forecast”.
