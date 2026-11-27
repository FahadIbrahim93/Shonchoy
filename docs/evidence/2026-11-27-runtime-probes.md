# Runtime probes — 2026-11-27

Evidence for the verification in `docs/AUDIT_VERIFICATION.md`. Probes ran on this workspace against commit `95c39121b641d478dbaddacd9489b7d45d45dfad`. The committed store file was copied aside, mutated by the probes, and copied back. `cmp` against the backup succeeded after the restore.

Environment: Node `v22.23.4`. Dependencies were installed with `npm install` from `package.json` (234 packages). `node_modules/` and the generated `package-lock.json` were not committed. `bun.lock` remains the lockfile in git. `npm audit` therefore describes the npm resolution of the declared ranges, not a separate bun resolution.

## Commands that passed

`npx tsc --noEmit` exited 0.

`npm audit --json` on 2026-11-27 reported:

```json
{
  "vulnerabilities": {
    "info": 0,
    "low": 0,
    "moderate": 0,
    "high": 0,
    "critical": 0,
    "total": 0
  },
  "dependencies": { "total": 336 }
}
```

`node server.ts` (the `start` script, `NODE_ENV` unset) printed `Shonchoy server running on http://0.0.0.0:3000` and answered `GET /api/v1/invoices` with HTTP 200.

`node:sqlite` opens an in-memory database on this Node when started with `--experimental-sqlite`. Node printed `ExperimentalWarning: SQLite is an experimental feature`.

## Production boot

`NODE_ENV=production PORT=3456 npx tsx server.ts` exited before listen. The process threw:

```text
PathError [TypeError]: Missing parameter name at index 1: *
originalPath: '*'
```

The stack points at `app.get('*')` in `server.ts` (the production SPA fallback). Express 5's `path-to-regexp` rejects that pattern. The default `start` script does not set `NODE_ENV=production`, so this failure is specific to the production branch.

## API probes

Server: `node server.ts` on port 3000. Unpaid fixtures before the probes: `inv-1003` / `INV-2026-1003` total 22680, and `inv-1005` / `INV-2026-1005` total 8904.

| Probe | Result |
|---|---|
| `POST /api/v1/payments` with `amount: 1`, method `cash`, transaction `AUDIT-PARTIAL-1`, invoice `inv-1003` | HTTP 201. Following `GET /api/v1/invoices` showed that invoice `paid: true`, `paymentMethod: "cash"`, `total: 22680`. |
| `POST /api/v1/payments` with `method: "bitcoin"`, amount 10, invoice `inv-1005`, transaction `AUDIT-BITCOIN-1` | HTTP 201. Response body stored `"method":"bitcoin"`. |
| Raw body `{"amount":1e309,...}` on `inv-1003`, transaction `AUDIT-INF-1` | HTTP 201. Response and the store file both persisted `"amount": null`. The invoice stayed `paid: true`. |
| `POST /api/v1/invoices` with line `quantity: "nope"`, `price: 1`, item `itm-1` | HTTP 201. Stored invoice `INV-2026-1006` had `quantity: null`, `subtotal: null`, `vat: null`, `total: null`. |
| Second invoice line for `itm-1` after that write | HTTP 400, `Insufficient stock for Miniket Premium Rice (50kg) (available: null).` The item's stored quantity was `null`. |
| Repeat of transaction id `AUDIT-PARTIAL-1` | HTTP 409, `A payment with this Transaction ID already exists.` |
| `GET /api/v1/customers` with no credentials | HTTP 200, 6 customer records. |
| `POST /api/v1/assistant` with a question and no `GEMINI_API_KEY` | HTTP 503, `Gemini API key is not configured. Please set GEMINI_API_KEY in Settings > Secrets.` |

`JSON.stringify` turns `Infinity` and `NaN` into `null`. The payment route treats `1e309` as a number (`Infinity` passes `typeof amount === 'number' && amount > 0`), then the store write persists `null`. The invoice-line route coerces `"nope"` with `Number()`, the `<= 0` check does not reject `NaN`, and the store write persists `null` quantity and totals.

## Corrupt store

`data/shonchoy-db.json` was replaced with the 18-byte text `{ this is not json`. A server on port 3467 answered `GET /api/v1/items`. The file on disk was then a JSON document whose first item was `Miniket Premium Rice`. The parse-failure path had overwritten the unreadable file with seed data. The backup was copied back and `cmp` matched.

## GitHub metadata

`GET /repos/FahadIbrahim93/Shonchoy/branches/main` returned `"protected": false` and `"protection": {"enabled": false}` for commit `95c39121b641d478dbaddacd9489b7d45d45dfad`.

`GET /repos/FahadIbrahim93/Shonchoy/actions/workflows` returned `"total_count": 0`.

The repository object reports `"license": null`, `"visibility": "public"`, and `template_repository.full_name` `google-gemini/aistudio-repository-template`.

## Not executed

- No call to Gemini. The assistant route returned 503 before `generateContent`.
- No load test, pagination test, or concurrency test.
- No browser pass. These probes used HTTP.
- `bun audit` was not run. Bun is not installed in this environment.
- Invoice deletion was not exercised at runtime. Source behavior is cited in the verification doc.
