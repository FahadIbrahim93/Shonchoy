# Scorecard

Scores follow `docs/READINESS_RUBRIC.md`. A score changes only when a Verifier agent adds a file under `docs/evidence/` and a Scorer agent updates this table in the same change. Code diffs alone do not move a score.

Baseline commit: `95c39121b641d478dbaddacd9489b7d45d45dfad`.

Evidence for this baseline: `docs/evidence/2026-11-27-runtime-probes.md`, the 2026-11-30 recheck in `docs/evidence/2026-11-30-runtime-recheck.md`, and the source review in `docs/AUDIT_VERIFICATION.md`. The recheck reproduced every probe. Scores are unchanged.

| Dimension | Copilot source-review score | Verified score | Evidence required before this can be 8 |
|---|---:|---:|---|
| Code Quality & Structure | 4 | 4 | Route handlers, seed data, forecasting, and the advisor live in separate modules. A test imports the payment path without starting from `server.ts` line 1. |
| Readability & Maintainability | 5 | 5 | Invoice numbers come from a stored sequence. Forecast constants are named. English and Bangla chart labels describe a heuristic. `HIGH_STOCK_THRESHOLD` is removed or used. |
| Performance & Scalability | 4 | 4 | Writes go through a SQLite transaction. Collection routes accept `limit` and `cursor` and reject `limit` above 200. |
| Security | 2 | 2 | Data routes reject a request with no operator session (HTTP 401). Payment method and money parsers reject the probes in the evidence file. Advisor payloads contain no phone, street address, or transaction id. `.env` is gitignored. CI runs `npm audit`. |
| Test Coverage & Reliability | 1 | 1 | `npm test` exists, runs in CI, and covers the probes in `docs/evidence/2026-11-27-runtime-probes.md` plus corrupt-store startup. |
| Architecture & Modularity | 4 | 4 | Handlers call a repository. Invoice creation and payment recording commit in one transaction. |
| Standards & Idioms | 4 | 3 | Finite-number and enum checks are the ones the runtime probes currently bypass. Stored money is integer paisa. |
| Team Readiness | 3 | 3 | CI is required on `main`, and GitHub reports `main` as `protected: true`. README and this scorecard are present. |
| Business Alignment | 3 | 2 | A payment of 1 against a total of 22680 stays unpaid. Chart and marketing copy do not call the heuristic an AI forecast. |
| Extra (resilience, observability, dependencies, deploy, accessibility) | 2 | 2 | A corrupt store file is preserved and the process exits. `NODE_ENV=production` listens. Request logs include method, path, status, and duration. |

Equal-weight mean of the verified scores: **3.0 / 10**. The minimum verified score is **1 / 10** (tests).

This commit adds the scorecard, the rubric, the verification, and the plan. It does not raise any verified score. Documentation is a Team Readiness input, and Team Readiness stays 3 until CI and branch protection exist.

The program in `docs/superpowers/plans/2026-11-27-readiness-program.md` is done when every verified score is at least 8 and the evidence files for that rescore are linked from this table.
