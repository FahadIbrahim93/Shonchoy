# Shonchoy

Shonchoy is a single-shop ledger for invoices, inventory, customers, and bKash, Nagad, and cash payments, with English and Bangla UI. The sales chart is a fixed heuristic. The advisor is a separate server route that calls Gemini only when `GEMINI_API_KEY` is set.

This repository is a working demo on a JSON file. It is not at the production gate.

## Readiness

Verified scores for commit `95c3912` are in [`docs/SCORECARD.md`](docs/SCORECARD.md). The equal-weight mean is **3.0 / 10**. The minimum is **1 / 10** (tests). The gate is a minimum of **8 / 10** on every dimension in [`docs/READINESS_RUBRIC.md`](docs/READINESS_RUBRIC.md).

| Document | What it is |
|---|---|
| [`docs/AUDIT_VERIFICATION.md`](docs/AUDIT_VERIFICATION.md) | Claim-by-claim check of the Copilot audit, including runtime probes |
| [`docs/evidence/2026-11-27-runtime-probes.md`](docs/evidence/2026-11-27-runtime-probes.md) | Commands, exit codes, and HTTP results |
| [`docs/AGENT_ORCHESTRATION.md`](docs/AGENT_ORCHESTRATION.md) | Shop advisor and repository agent roles |
| [`docs/superpowers/plans/2026-11-27-readiness-program.md`](docs/superpowers/plans/2026-11-27-readiness-program.md) | Work order to reach a minimum of 8 |
| [`AGENTS.md`](AGENTS.md) | Rules for implementation agents |

A plan does not change a score. Scores move when the rubric’s behavior is true and an evidence file records the command.

## Run

Node 22 or newer.

```bash
npm install
npm run dev
```

`npm start` runs `node server.ts`. On Node v22.23.4, with `NODE_ENV` unset, that process listens on `0.0.0.0:$PORT` (default 3000). `NODE_ENV=production` currently crashes while registering the `*` route. Details are in the verification doc.

```bash
npm run lint   # tsc --noEmit
```

There is no test script yet.

Copy `.env.example` to `.env.local` if you want a Gemini key. The server reads `GEMINI_API_KEY`, `LOW_STOCK_THRESHOLD`, and `PORT`. `HIGH_STOCK_THRESHOLD` is unused.

## Data

`data/shonchoy-db.json` is demo data created by `createSeedData()` in `server.ts`. If that file is unreadable, the current server replaces it with seed data. Do not point this process at a file you cannot restore.

## Scope of the 8/10 program

One operator, one shop, one Node process, SQLite, session auth, tested ledger rules, and the advisor orchestration in `docs/AGENT_ORCHESTRATION.md`. The program does not add merchant settlement with bKash or Nagad, and an engineering score is not a tax or privacy ruling.
