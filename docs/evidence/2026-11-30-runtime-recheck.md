# Runtime recheck — 2026-11-30

Second execution of the audit probes. Product code is still `server.ts` from `95c39121b641d478dbaddacd9489b7d45d45dfad`. This branch also contains the 2026-11-27 documentation commit. Node `v22.23.4`. Dependencies were installed again with `npm install` (233 packages). `npm audit` describes that npm tree, not a separate `bun.lock` resolution.

The store file was copied aside, mutated, and copied back. `cmp` against the backup succeeded.

## Commands

`npx tsc --noEmit` exited 0.

`npm run build` (`vite build` 6.4.6) exited 0. The client bundle is `dist/assets/index-CF2mTZ72.js` at 785.52 kB (222.72 kB gzip). Vite warned that the chunk is over 500 kB. `dist/` is gitignored and was not committed.

`npm audit --json` reported vulnerability counts all zero (`total: 0`).

`NODE_ENV=production PORT=3471 npx tsx server.ts` exited 1 before listen:

```text
PathError [TypeError]: Missing parameter name at index 1: *
```

`PORT=3477 node server.ts` printed `Shonchoy server running on http://0.0.0.0:3477` and served the API.

## API results

Unpaid fixtures before writes: `inv-1003` / `INV-2026-1003` total 22680, and `inv-1005` / `INV-2026-1005` total 8904.

| Probe | Result |
|---|---|
| `POST /api/v1/payments` amount `1`, method `cash`, transaction `RECHECK-PARTIAL-1`, invoice `inv-1003` | HTTP 201 at `2026-11-30T21:48:00.323Z`. Following read showed `paid: true`, `paymentMethod: "cash"`, `total: 22680`. |
| `POST /api/v1/payments` method `bitcoin`, amount 10, invoice `inv-1005`, transaction `RECHECK-BITCOIN-1` | HTTP 201. Body stored `"method":"bitcoin"`. |
| Raw body with `"amount":1e309` on `inv-1003`, transaction `RECHECK-INF-1` | HTTP 201. Body stored `"amount": null`. |
| `POST /api/v1/invoices` line `quantity: "nope"`, `price: 1`, item `itm-1` | HTTP 201. Invoice `INV-2026-1006` stored `quantity: null`, `subtotal: null`, `vat: null`, `total: null`, line `price: 1`. Item `itm-1` quantity became JSON `null`. |
| Repeat of transaction id `RECHECK-PARTIAL-1` | HTTP 409, `A payment with this Transaction ID already exists.` |
| `GET /api/v1/customers` with no credentials | HTTP 200, 6 records, each with a `phone` field. |
| `POST /api/v1/assistant` with no `GEMINI_API_KEY` | HTTP 503, `Gemini API key is not configured. Please set GEMINI_API_KEY in Settings > Secrets.` |

## Invoice delete on a clean fixture

A second process on port 3479 used the restored fixture, before the null-quantity write.

| Check | Result |
|---|---|
| Rice `itm-1` quantity before delete | 42 |
| `inv-1001` first line quantity | 5 |
| `DELETE /api/v1/invoices/inv-1001` | HTTP 200, `Invoice deleted.` |
| Rice quantity after delete | 42 |
| Payments whose `invoiceId` is `inv-1001` | none |

The five units on the deleted invoice were not added back. The payment rows for that invoice were removed.

## Corrupt store

With the server stopped, `data/shonchoy-db.json` was replaced with `{ this is not json` (18 bytes). A new process on port 3478 answered `GET /api/v1/items`. The file then began with a JSON `items` array whose first name was `Miniket Premium Rice`. The parse-failure path had overwritten the unreadable file with seed data. The backup was restored and `cmp` matched.

## GitHub metadata, re-read on 2026-11-30

`GET /repos/FahadIbrahim93/Shonchoy/branches/main` still returns `"protected": false` for `95c39121b641d478dbaddacd9489b7d45d45dfad`.

`GET /repos/FahadIbrahim93/Shonchoy/actions/workflows` still returns `"total_count": 0`.

## Same scores

Every 2026-11-27 probe reproduced. The new delete probe and the successful client build do not move a score. Production mode still crashes, data routes are still open, and there is still no `npm test`. See `docs/SCORECARD.md`.
