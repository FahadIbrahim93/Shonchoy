# Scorecard

Scores follow `docs/READINESS_RUBRIC.md`. A score changes only when a Verifier agent adds a file under `docs/evidence/` and a Scorer agent updates this table in the same change. Code diffs alone do not move a score.

Baseline commit: `95c39121b641d478dbaddacd9489b7d45d45dfad`.

Evidence for the baseline: `docs/evidence/2026-11-27-runtime-probes.md`, `docs/evidence/2026-11-30-runtime-recheck.md`, and `docs/AUDIT_VERIFICATION.md`.

Evidence for this rescore: `docs/evidence/2026-11-30-financial-integrity.md`, `docs/evidence/2026-11-30-auth-sqlite.md`, `docs/evidence/2026-11-30-advisor.md`, `docs/evidence/2026-11-30-ci.md`, and `docs/evidence/2026-11-30-branch-protection.md`.

A later probe of the same tree is `docs/evidence/2026-11-30-launch-reaudit.md`. It reproduced the launch behavior. GitHub Actions run `46524690474` on commit `d2253a4` succeeded. `main` was still unprotected, so that probe did not move a score.

`docs/evidence/2026-11-30-main-protected.md` is the read that moves Team Readiness. `main` is `e7a612c`, the `ci` run on that commit succeeded, and the branch API reports `"protected": true` with required check `ci`.

| Dimension | Copilot source-review score | Verified score | Why this score |
|---|---:|---:|---|
| Code Quality & Structure | 4 | 8 | `createApp()` does not contain seed arrays or prompt text. Payment and invoice rules live in `domain/` and are imported by routes. `tests/payment.test.ts` calls `settle` without HTTP. |
| Readability & Maintainability | 5 | 8 | `allocateInvoiceNumber` owns the year and sequence. Forecast factors are named constants. English and Bangla chart labels say heuristic. `HIGH_STOCK_THRESHOLD` is gone. |
| Performance & Scalability | 4 | 8 | `createInvoice` and `recordPayment` commit in one SQLite transaction. List routes default to 50 and reject `limit` above 200. The README states one Node process and one SQLite file. |
| Security | 2 | 8 | Data routes return 401 without an operator session. Money and method parsers reject the 2026-11-27 probes. Advisor memos exclude phone, street address, and transaction id. `.env` is gitignored. `npm audit --audit-level=high` exits 0. |
| Test Coverage & Reliability | 1 | 8 | `npm test` covers partial payment, overpayment, unknown method, non-finite amount, bad quantity, duplicate transaction id, corrupt store, production route registration, unauthenticated 401, and catalog price. The `ci` workflow ran those checks on `d2253a4` and succeeded. |
| Architecture & Modularity | 4 | 8 | Routes call `Store`. Invoice creation and payment recording each commit once. Tests use a temporary SQLite file. |
| Standards & Idioms | 4 | 8 | Stored money is integer paisa. API JSON is taka with two decimals. Write bodies go through finite-number and payment-method parsers. |
| Team Readiness | 3 | 8 | README, `AGENTS.md`, and the rubric are on `main` at `e7a612c`. The `ci` workflow succeeded on that commit. `GET /repos/FahadIbrahim93/Shonchoy/branches/main` reports `"protected": true` and requires the `ci` check. |
| Business Alignment | 3 | 8 | A 1 taka payment against 22680 stays unpaid. Overpayment is rejected. `paid` is true only when outstanding paisa is 0. The chart, `index.html`, and `metadata.json` call the series a heuristic. The advisor answers from specialist memos. |
| Extra (resilience, observability, dependencies, deploy, accessibility) | 2 | 8 | A corrupt store file is renamed to `*.broken-<timestamp>` and the process exits 1. Only a missing file is seeded. `NODE_ENV=production` listens and serves `dist`. Request logs are method, path, status, and duration, without the body. |

Equal-weight mean of the verified scores: **8.0 / 10**. The minimum verified score is **8 / 10**.
