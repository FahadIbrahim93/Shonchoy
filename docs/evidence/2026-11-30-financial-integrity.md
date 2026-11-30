# Financial integrity evidence — 2026-11-30

Commands were run on the launch-ready tree. `npm test` is Vitest 4.1.12 with `NODE_OPTIONS=--experimental-sqlite`.

| Command | Exit |
|---|---:|
| `npm test` | 0 |
| `npm run lint` (`tsc --noEmit`) | 0 |

39 tests passed, 15 files. The ledger cases in that run:

| Case | Result |
|---|---|
| Payment of 1 taka on invoice `inv-1003` (total 22680) | HTTP 201, `paid` stays false (`tests/payments.http.test.ts`) |
| Method `bitcoin` | HTTP 400 |
| Amount `1e309` | HTTP 400 |
| Quantity `"nope"` | HTTP 400, rice quantity stays 42 (`tests/invoice.test.ts`) |
| Repeated transaction id | HTTP 409 |
| Client price `1` on a 3450 taka catalog item | Stored line price 3450, stock 42 → 41 |
| Overpayment and a second payment on a settled invoice | `ValidationError` (`tests/payment.test.ts`, `tests/sqlite-ledger.test.ts`) |
| Corrupt `shonchoy-db.json` | Renamed to `shonchoy-db.json.broken-<epochMs>`, no replacement seed (`tests/store.test.ts`) |
| `NODE_ENV=production` app | `GET /api/v1/health` 200 and the SPA shell (`tests/production-boot.test.ts`) |
| Invoice numbers | `allocateInvoiceNumber` uses the UTC year and the stored sequence |

A separate process probe, not the test runner:

```text
NODE_ENV=production node --experimental-sqlite server.ts
```

with `OPERATOR_PASSWORD`, `SESSION_SECRET`, and an empty `SHONCHOY_DATA_DIR` printed `Shonchoy server running on http://0.0.0.0:3456`. `GET /api/v1/health` returned 200 `{"ok":true}`.

The same command with `OPERATOR_PASSWORD` and `SESSION_SECRET` unset exited 1 and logged `Missing OPERATOR_PASSWORD, SESSION_SECRET`.

The same command with `{ this is not json` as `shonchoy-db.json` exited 1. The directory contained `shonchoy-db.json.broken-<epochMs>` and did not contain `shonchoy-db.json` or a sqlite file.
