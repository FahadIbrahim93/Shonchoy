# Audit verification

## Re-audit of the launch branch, 2026-11-30

Commit `d2253a4` on `cursor/launch-ready-7748` was probed again. The command log is `docs/evidence/2026-11-30-launch-reaudit.md`.

The original high-severity findings are closed on this commit. A 1 taka payment on invoice `inv-1003` (total 22680) returns 201 and leaves `paid` false. `bitcoin` and `1e309` return 400. Quantity `"nope"` returns 400 and leaves rice at 42. A repeated transaction id returns 409. A client price of 1 is stored as the catalog price 3450. `GET /api/v1/customers` with no cookie returns 401. `limit=201` returns 400. A corrupt JSON file is renamed and the process exits 1. `NODE_ENV=production` listens, health returns 200, and the SPA shell is served. With no Gemini key, a signed-in advisor request returns 200 and `source: "briefing"`, and the body has no phone number or transaction id. `npm test`, `npm run lint`, and `npm audit --audit-level=high` exit 0. GitHub Actions run `46524690474` for this commit succeeded.

That probe left the minimum at 6. A later read, recorded in `docs/evidence/2026-11-30-main-protected.md`, finds `main` at `e7a612c` with `"protected": true` and required check `ci`. The scorecard minimum is 8.

On `d2253a4`, `DELETE /api/v1/invoices/inv-1001` returned 200 and did not put the invoice’s 5 rice units back. A later commit returns those units inside the same transaction. `tests/sqlite-ledger.test.ts` sells 5, sells 1 more, deletes the first invoice, and expects quantity 41.

The sections below are the baseline check of commit `95c3912`. They are history. They are not a description of `d2253a4`.

## Baseline check of 95c3912

The report under review is a source audit of `FahadIbrahim93/Shonchoy` at commit [`95c3912`](https://github.com/FahadIbrahim93/Shonchoy/commit/95c39121b641d478dbaddacd9489b7d45d45dfad). This document checks that report against the full tree at that commit, GitHub branch and workflow metadata, `tsc`, `npm audit`, and the HTTP probes in `docs/evidence/2026-11-27-runtime-probes.md`.

A second run on 2026-11-30 reproduced those probes and is recorded in `docs/evidence/2026-11-30-runtime-recheck.md`. Product behavior is unchanged. `npm run build` exited 0 on that run. Deleting `inv-1001` returned HTTP 200, removed its payments, and left rice quantity at 42 after a line of 5 units. Scores in `docs/SCORECARD.md` stay the same.

The section 2 scores in the report are usable. The section 5 summary table in the supplied text is truncated (missing scores, broken rows). Those truncated cells were ignored.

## How far the check went

Every file in the commit was listed. `server.ts`, `types.ts`, `services/api.ts`, `package.json`, `.env.example`, `.gitignore`, `i18n.ts`, `metadata.json`, `index.html`, `vite.config.ts`, `tsconfig.json`, and the payment and invoice submit paths in `components/Modals.tsx` were read in full. `App.tsx` was read through the initial load and summary calculation. Collection handlers were read in full inside `server.ts`.

The check executed code. The original audit did not, and it said so. Where a claim needed a running server, the result below is from the probe log, then the store file was restored. The 2026-11-30 recheck used the same product file and got the same HTTP results.

## Verdict

The high-severity findings are real. Payment recording, numeric validation, unauthenticated data routes, the JSON store, the missing test script, the unprotected `main` branch, and the seed-on-parse-error path all match the code. Several of them are harsher at runtime than the static wording: a 1 taka payment marked a 22680 taka invoice paid, a non-finite amount was stored as `null`, a non-numeric quantity was stored as `null` stock, and `NODE_ENV=production` crashes before listen.

The report also under-counts working controls (duplicate transaction ids are rejected) and treats binding `0.0.0.0` as exposure by itself. Binding all interfaces is what this process needs in a container. The missing access control is the defect.

Verified scores are in `docs/SCORECARD.md`. The equal-weight mean is 3.0. The minimum is 1. Nothing in this documentation commit moves those scores. The path to a minimum of 8 is `docs/superpowers/plans/2026-11-27-readiness-program.md`.

## Claim check

Status values: **Confirmed**, **Confirmed, narrower**, **Confirmed, stronger at runtime**, **Incorrect**, **Unverified**.

| # | Claim | Status | What the repo actually does |
|---|---|---|---|
| 1 | `server.ts` owns seed data, store I/O, forecast, routes, and Gemini | Confirmed | `createSeedData` at line 29, `readStore` at 319, `buildForecast` at 394, `startServer` at 443, assistant at 803. The file is 898 lines. |
| 2 | Payment amount is not checked against the invoice, then `invoice.paid = true` | Confirmed, stronger at runtime | Lines 764–792. Probe: amount `1` on `inv-1003` (total 22680) returned 201 and the invoice was `paid: true`. A second payment on that same invoice was also accepted. |
| 3 | `services/api.ts` is a dedicated client | Confirmed | `api` is exported at lines 28–29. Views call `api.*`. |
| 4 | Invoice numbers use a fixed year and `invoices.length` | Confirmed | Lines 701–702: `` seq = 1001 + store.invoices.length `` and `` `INV-2026-${seq}` ``. The probe created `INV-2026-1006` from five existing invoices. Deleting a row would reuse a number. The year does not change with the clock. |
| 5 | Forecast constants `12000`, `0.035`, and `0.08` are undocumented | Confirmed | Lines 424 and 429–430. No comment gives a business meaning. |
| 6 | Domain unions in `types.ts` are useful | Confirmed | `Locale` at line 1, `PaymentMethod` at line 11. |
| 7 | Store reads and writes are synchronous full-file JSON | Confirmed | `readFileSync` at 329, `writeFileSync` of the whole store at 391. No lock around read-modify-write. |
| 8 | Collection routes return every row | Confirmed | `GET /api/v1/items` at 448–450 returns `store.items`. Customers (513–516), invoices (598–601), and payments (759–762) do the same. No `limit` or `cursor`. |
| 9 | Initial UI loads run in `Promise.all` | Confirmed | `App.tsx` lines 73–79. |
| 10 | No auth middleware, and listen is on `0.0.0.0` | Confirmed, narrower | No auth code in `server.ts`. Listen is line 893. Probe: `GET /api/v1/customers` with no credentials returned 200. `vite.config.ts` also sets `host: '0.0.0.0'`. That bind is appropriate for a container. Exposure depends on the network in front of the process, which this repo does not configure. |
| 11 | Payment method is a TypeScript cast | Confirmed, stronger at runtime | Lines 783 and 791. Probe stored `"method":"bitcoin"`. |
| 12 | Assistant sends a business snapshot to Gemini | Confirmed as source. Live call not made | Snapshot built at 824–846 includes revenue, unpaid invoice numbers, customer names, totals, low-stock rows, and recent payment methods. `generateContent` is invoked at 862. With no API key the probe returned 503 and did not call the model. |
| 13 | `GEMINI_API_KEY` is read on the server | Confirmed | Line 809. `.env.example` line 1. The browser client never reads it. |
| 14 | `package.json` has no test script | Confirmed | Scripts are `dev`, `build`, `start`, `preview`, `lint`. |
| 15 | No test files | Confirmed for this tree | The commit has 24 tracked paths. None is a test file or a `.github` workflow. |
| 16 | Invoice form shows submit errors | Confirmed | `components/Modals.tsx` lines 153–156. The same `catch` / `finally` pattern is also at 605, 794, and 969. |
| 17 | Handlers mutate the store object and write it back | Confirmed | Payment handler at 769–792. Invoice create does the same at 742. |
| 18 | Frontend types and views are split | Confirmed | `services/api.ts` imports `types.ts`. `App.tsx` lines 28–33 import six views. |
| 19 | `NaN` passes the invoice line check | Confirmed, stronger at runtime | Lines 625–628. JSON cannot carry `NaN`, but `Number("nope")` is `NaN`, and the comparison does not reject it. Probe stored a line with `quantity: null` and totals `null`, and set on-hand quantity to `null`. |
| 20 | Payment check only requires a positive number | Confirmed, stronger at runtime | Line 766. A JSON string amount is rejected by `typeof`. `1e309` becomes `Infinity`, passes the check, and `JSON.stringify` writes `null`. Probe persisted `"amount": null` and left the invoice paid. |
| 21 | Fetch wrapper throws on non-OK responses | Confirmed | `services/api.ts` lines 21–25. |
| 22 | `main` is unprotected | Confirmed | GitHub branch object: `"protected": false`, protection `enabled: false`. |
| 23 | Lint script is only `tsc --noEmit` | Confirmed | `package.json` line 11. `npx tsc --noEmit` exited 0 on this tree. |
| 24 | `.env.example` documents four variables | Confirmed | Lines 1–4. `HIGH_STOCK_THRESHOLD` is never read. `LOW_STOCK_THRESHOLD` is read only as a default on item create (`server.ts` line 469). |
| 25 | A payment marks the invoice fully paid | Confirmed at runtime | See claim 2. The UI defaults the amount to `invoice.total` (`Modals.tsx` line 768) and still lets the operator edit it (lines 884–891), so the UI can submit the bad case. |
| 26 | The forecast is a heuristic labeled as AI | Confirmed | Implementation is `buildForecast` (lines 394–441). English series label is `AI Forecast` (`i18n.ts` line 77). Bangla label is `পূর্বাভাস` (line 170), which does not say AI. `metadata.json` and `index.html` describe “AI sales forecasting”. |
| 27 | The app covers the advertised workflows | Confirmed | Navigation in `App.tsx` includes overview, invoices, customers, inventory, payments, and analytics. |
| 28 | Parse errors replace the store with seed data | Confirmed at runtime | Lines 380–384. Writing `{ this is not json` and requesting `/api/v1/items` replaced the file with seed JSON. |
| 29 | Startup logging is one line | Confirmed | Lines 893–895. No request log. |
| 30 | Dependencies and the production build were not verified | Partially closed | `npm audit` reported 0 advisories for the npm tree on 2026-11-27 and again on 2026-11-30. `bun.lock` was not audited separately. `npm run build` exited 0 on 2026-11-30 and emitted a 785 kB client chunk. `NODE_ENV=production` still crashes before listen, so the production server path is still unverified as a running process. |
| 31 | Some controls have accessible names | Confirmed | `App.tsx` line 311 `aria-label={t.close}`. `CustomersView.tsx` line 97 `aria-label={t.searchCustomers}`. This is not an accessibility audit. |

## Findings the report did not include

These are in the same commit. They belong in the remediation plan.

1. **Production boot crashes.** `NODE_ENV=production` hits `app.get('*')` at `server.ts` line 887 and throws `Missing parameter name at index 1: *`. `npm start` without `NODE_ENV` does listen, on Node v22.23.4, because the production branch is skipped.
2. **`.env` is not ignored.** `.gitignore` ignores `*.local`, so `.env.local` is ignored. `.env` is not. This commit adds `.env`, `.env.*`, and a negation for `.env.example`.
3. **Invoice line price is taken from the client** (`server.ts` lines 626 and 642). A caller can bill a catalog item at an arbitrary positive price. `NaN` prices take the same path as `NaN` quantities.
4. **Deleting an invoice deletes its payments and does not restore stock** (`server.ts` lines 746–755). Confirmed on 2026-11-30: `DELETE /api/v1/invoices/inv-1001` returned 200, removed that invoice’s payments, and left `itm-1` quantity at 42 after a line quantity of 5.
5. **Deleting a customer does not update invoices that point at that id** (`server.ts` lines 586–595).
6. **Paid invoice creation invents a transaction id** when `paid` is true and `transactionId` is blank (`server.ts` lines 723–739), and the method is cast the same way as the payment route.
7. **Duplicate transaction ids are rejected** with HTTP 409 (lines 775–777). The probe confirmed this. It is a real control.
8. **Commit `95c3912` deleted the README and there is no license.** That commit removed the 11-line AI Studio `README.md`. GitHub `license` is `null`. `metadata.json` still calls the project open-source. This branch later added `README.md`, `AGENTS.md`, and the readiness docs. Those files do not change the product scores.
9. **The assistant error refers to a screen this app does not have.** The 503 body says `Settings > Secrets`. The request `User-Agent` is `aistudio-build` (lines 851–853). Both come from the AI Studio template (`google-gemini/aistudio-repository-template`).
10. **No deploy manifest and no workflow.** Workflow count is 0. There is no `Dockerfile`, Render blueprint, or `.github` directory. That does not prove a host outside the repo is absent.

## Customer records

`createSeedData()` (lines 96–182) generates five shop fixtures, including phone-shaped and address-shaped strings. `data/shonchoy-db.json` is that fixture set written out. The names are demo shop names defined in source. This check does not treat them as a customer list of real people. They are still personal-data-shaped, and the unauthenticated customer route returns them.

## What a minimum of 8 requires

An average of 8 with security at 2 would repeat the failure mode of an unscored summary table. The gate is every dimension at least 8, under `docs/READINESS_RUBRIC.md`, with a new evidence file for the commands that justify the rescore.

Two limits stay in force even at that gate:

- Branch protection is a GitHub setting. The token used for this check has `admin: false`. An agent cannot honestly set Team Readiness to 8 until the branch API reports `protected: true`.
- An engineering score of 8 is not a tax, payments-network, or privacy-law determination. No such requirements were in the repo or the audit brief. The plan does not invent bKash or Nagad settlement, and it does not call the result compliant.

## Corrections to the report’s own limits

The report’s forensic section is accurate about its own limits: it did not run the app, it did not scan advisories, and it did not read every line. This verification closes the runtime gap for the payment, validation, auth-absence, assistant-without-a-key, production-boot, corrupt-store, invoice-delete, and client-build claims. The 2026-11-30 recheck reproduced the first five and added the delete and build results. It does not close a load test, a live model call, a browser pass, or a bun-specific advisory scan.
