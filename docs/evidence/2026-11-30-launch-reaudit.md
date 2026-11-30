# Launch re-audit — 2026-11-30

Third execution of the readiness probes, this time against commit `d2253a4` on `cursor/launch-ready-7748`. Node `v22.23.4`. The process was `NODE_ENV=production node --experimental-sqlite server.ts` with a temporary `SHONCHOY_DATA_DIR`, `OPERATOR_PASSWORD=probe-password`, and `SESSION_SECRET=probe-secret`. It printed `Shonchoy server running on http://0.0.0.0:3460`.

## Commands

| Command | Exit |
|---|---:|
| `npm test` | 0 (15 files, 39 tests) |
| `npm run lint` | 0 |
| `npm audit --audit-level=high` | 0 (`found 0 vulnerabilities`) |

GitHub Actions run [46524690474](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/46524690474) for this commit completed with `conclusion: success`. The workflow name is `ci`.

`GET /repos/FahadIbrahim93/Shonchoy/branches/main` still returns `"protected": false`. `protection.enabled` is false and `required_status_checks.checks` is empty. `main` is still `95c3912`.

`server.ts` contains neither `createSeedData` nor `generateContent`. `.env.example` lists `GEMINI_API_KEY`, `GEMINI_MODEL`, `OPERATOR_PASSWORD`, `SESSION_SECRET`, `LOW_STOCK_THRESHOLD`, and `PORT`.

## API results

The session cookie was `shonchoy_session`, `HttpOnly`, `SameSite=Lax`, `Secure`, `Max-Age=43200`. The wrong password returned 401 and set no cookie.

| Probe | Result |
|---|---|
| `GET /api/v1/health` | 200 `{"ok":true}` |
| `GET /` | 200, SPA shell |
| `GET /api/v1/customers` with no cookie | 401 `{"error":"Sign in required."}` |
| `POST /api/v1/payments` with no cookie | 401 |
| `POST /api/v1/invoices` with no cookie | 401 |
| `POST /api/v1/assistant` with no cookie | 401 |
| `POST /api/v1/session` wrong password | 401, no `Set-Cookie` |
| `POST /api/v1/session` operator password | 200 `{"ok":true}` |
| `GET /api/v1/customers` with the cookie | 200, 5 customers |
| Tampered `shonchoy_session` | 401 |
| Payment of 1 taka, cash, `AUDIT-PARTIAL-1`, invoice `inv-1003` | 201. Amount stored as 1 taka, which is 100 paisa in SQLite. Following read: `paid: false`, `total: 22680`, no payment method |
| Method `bitcoin` on `inv-1005` | 400 `Payment method must be bkash, nagad, or cash.` No payment row |
| Raw amount `1e309` | 400 `amount must be a finite number.` |
| Repeat of `AUDIT-PARTIAL-1` | 409 `A payment with this Transaction ID already exists.` |
| Invoice quantity `"nope"` and client price 1 | 400 `Quantity must be a positive integer.` Rice quantity stayed 42 |
| Invoice quantity 1 and client price 1 for `itm-1` | 201. Line price 3450. Number `INV-2026-1006`. Rice quantity 41 |
| `GET /api/v1/invoices?limit=201` | 400 `limit must be an integer from 1 to 200.` |
| Payment of 999999 taka on `inv-1003` | 400 `Amount exceeds the outstanding balance.` |
| Assistant, signed in, no `GEMINI_API_KEY`, restock question | 200 `source: "briefing"`. Answer names the two low-stock items and their quantities. Body has no `+880` and no `transactionId` |
| `DELETE /api/v1/invoices/inv-1001` | 200 `Invoice deleted.` Rice quantity stayed 41. The deleted invoice’s 5 units were not returned |

Catalog price for `itm-1` is stored as `price_paisa` 345000.

## Startup failures

A missing `OPERATOR_PASSWORD` and `SESSION_SECRET` exited 1 and logged `Missing OPERATOR_PASSWORD, SESSION_SECRET`.

`{ this is not json` as `shonchoy-db.json` exited 1. The directory then contained `shonchoy-db.json.broken-1796077191843` and did not contain `shonchoy-db.json` or a sqlite file.

## What this does not change

The equal-weight mean stays **7.8 / 10**. The minimum stays **6 / 10**. Team Readiness stays 6 because `main` is unprotected, even though the `ci` run on this branch is green. Deleting an invoice still removes its payments and does not restore stock. That behavior is outside the rubric bar for an 8.
