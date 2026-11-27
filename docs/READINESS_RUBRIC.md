# Readiness rubric

This is the only scoring rule for Shonchoy. Copilot’s dimension names are kept so the audit and the rescore compare. Scores are integers from 0 to 10.

## Rules

1. Score the repository that is on the branch, not a description of intended code.
2. A behavior claim that has a probe in `docs/evidence/` outranks a reading of the source.
3. “Not found” counts as absent only after the tree and the relevant GitHub API have been listed. This repo is small enough that a full path list is the standard.
4. The program gate is the **minimum** dimension, not the mean. The target is a minimum of 8.
5. Team Readiness cannot be 8 while `GET /repos/FahadIbrahim93/Shonchoy/branches/main` reports `"protected": false`.
6. Security cannot be 8 while any of `GET /api/v1/customers`, `POST /api/v1/payments`, or `POST /api/v1/invoices` succeeds without an operator session.
7. Business Alignment cannot be 8 while a completed payment smaller than the outstanding balance sets `paid` to true.
8. Test Coverage cannot be 8 while `npm test` is missing or red in CI.
9. Do not award points for a plan, a comment, or an agent transcript. Award points for the behavior the rubric names.
10. Regulatory, settlement, and identity-provider claims are out of scope. The score is engineering readiness for one shop, one operator, one Node process.

## Dimensions

### Code Quality & Structure

| Score | Bar |
|---:|---|
| 4 | Typed models and a working client exist. Seed data, I/O, forecast, routes, and the advisor share `server.ts`. |
| 8 | `createApp()` does not contain seed arrays or prompt text. Payment and invoice rules live in `domain/` and are imported by routes. A unit test can call the payment rule without HTTP. |

### Readability & Maintainability

| Score | Bar |
|---:|---|
| 5 | Names and unions are clear. The invoice year, the sequence, and the forecast factors are raw literals. One documented env var is unused. |
| 8 | Sequence and year rules are named functions with tests. Forecast factors are named constants with the formula next to them. User-facing forecast text matches that formula in English and Bangla. Unused env vars are gone. |

### Performance & Scalability

| Score | Bar |
|---:|---|
| 4 | Every read and write serializes the whole JSON document. List endpoints return every row. Fine for the five-customer fixture. A hard stop for growth. |
| 8 | Invoice creation and payment recording are SQLite transactions. Each collection endpoint requires a page size, defaults to 50, and refuses values above 200. The capacity statement in the README says one Node process and one SQLite file. |

### Security

| Score | Bar |
|---:|---|
| 2 | Any client that can reach the port can read and write invoices, payments, customers, and inventory. The method field accepts arbitrary strings. The advisor path is built to send customer names and unpaid totals off-box. |
| 8 | Operator session required on every `/api/v1` route except `POST /api/v1/session` and `GET /api/v1/health`. Failed login is 401. Money and method parsers reject the 2026-11-27 probes. Advisor tool output has no phone, street address, or transaction id. `.env` cannot be committed. CI fails on a high or critical advisory. |

### Test Coverage & Reliability

| Score | Bar |
|---:|---|
| 1 | No test script and no test files. `tsc --noEmit` passes. That is a type check. |
| 8 | `npm test` covers, at least: partial payment, overpayment, unknown method, non-finite amount, non-numeric quantity, duplicate transaction id, corrupt store file left in place, production route registration, unauthenticated data request, and catalog price copied onto the invoice line. CI runs `npm test` and `npm run build`. |

### Architecture & Modularity

| Score | Bar |
|---:|---|
| 4 | UI modules are separated. HTTP handlers own transactions, persistence, and invariants. |
| 8 | Routes call `Store` methods. `recordPayment` and `createInvoice` commit once. Tests use a temporary database file. |

### Standards & Idioms

| Score | Bar |
|---:|---|
| 3 | TypeScript unions exist and are cast away at the boundary. Non-finite numbers survive the guards and are persisted as `null`. |
| 8 | Write bodies are parsed by functions that accept only finite numbers and the three payment methods. Stored money is integer paisa. API JSON still uses taka with two decimal places. |

### Team Readiness

| Score | Bar |
|---:|---|
| 3 | `package.json`, `tsconfig`, `.env.example`, and `bun.lock` exist. `main` is unprotected. Workflow count is 0. The project README was deleted in `95c3912`. |
| 8 | README, `AGENTS.md`, and this rubric are on `main`. A GitHub Actions workflow runs lint, test, audit, and build. Branch protection requires that workflow. The branch API reports `protected: true`. |

### Business Alignment

| Score | Bar |
|---:|---|
| 2 | The screens match the product story, and the ledger does not. One taka closes a 22680 taka invoice. The English chart calls a fixed formula an AI forecast. |
| 8 | Outstanding balance is `total - completed payments`, in paisa. A payment above outstanding is rejected. `paid` is true only when outstanding is 0. The chart, `index.html`, and `metadata.json` call the series a heuristic forecast. The advisor is labeled separately and can only speak from tool output. |

### Extra

| Score | Bar |
|---:|---|
| 2 | A corrupt database is replaced with demo data. Production mode crashes on the SPA route. The only log line is startup. `npm audit` was clean on 2026-11-27, which does not offset the data-loss path. |
| 8 | Corrupt files are renamed to `*.broken-<timestamp>` and the process exits 1. Missing files are the only path that writes seed data. `NODE_ENV=production` listens and serves `dist`. Each request logs method, path, status, and duration, and does not log bodies. |

## Current baseline

See `docs/SCORECARD.md`. Mean 3.0. Minimum 1.

## Rescore procedure

1. Implementer finishes one plan phase and pushes the commits the plan names.
2. Verifier runs the commands in that phase and writes `docs/evidence/<date>-<phase>.md` with exit codes and the relevant response bodies.
3. Scorer sets only the dimensions whose bar is met by that evidence. If a probe from 2026-11-27 would still fail, the related score stays where it is.
4. The scorecard links the new evidence file.
