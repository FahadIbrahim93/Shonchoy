# Shonchoy

Shonchoy is a single-shop ledger for invoices, inventory, customers, and bKash, Nagad, and cash payments, with English and Bangla UI. The sales chart is a fixed heuristic. The advisor is a separate server route that calls Gemini only when `GEMINI_API_KEY` is set.

The ledger is one SQLite file in one Node process. An operator session is required for shop data. The sales chart stays a heuristic. The advisor reads specialist memos and does not write invoices or payments.

## Readiness

Verified scores are in [`docs/SCORECARD.md`](docs/SCORECARD.md). The gate is a minimum of **8 / 10** on every dimension in [`docs/READINESS_RUBRIC.md`](docs/READINESS_RUBRIC.md).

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

`npm start` and `npm run dev` pass `--experimental-sqlite` and listen on `0.0.0.0:$PORT` (default 3000). `NODE_ENV=production` serves `dist/` and the API. Set `OPERATOR_PASSWORD` and `SESSION_SECRET` before start. The process exits if either is missing.

```bash
npm run lint   # tsc --noEmit
npm test
npm run build
```

CI uses `package-lock.json` (`npm ci`). `.npmrc` sets `legacy-peer-deps` so that install matches the lockfile on npm 10. A local Bun install may keep using `bun.lock`. If the two lockfiles drift, CI is the source of truth. Vitest is 4.1.12 so `npm audit --audit-level=high` stays clean.

Copy `.env.example` to `.env.local`. The server reads `GEMINI_API_KEY`, `GEMINI_MODEL`, `OPERATOR_PASSWORD`, `SESSION_SECRET`, `LOW_STOCK_THRESHOLD`, and `PORT`. Without `GEMINI_API_KEY`, the advisor answers from the shop briefing.

## Data

One Node process and one SQLite file. `SHONCHOY_DB` sets the file. Otherwise it is `shonchoy.sqlite` next to the JSON path (`SHONCHOY_DATA_DIR`, or `data/`). On first open, a readable `shonchoy-db.json` is copied in once. A missing database is seeded. An unreadable JSON file is renamed to `shonchoy-db.json.broken-<timestamp>` and the process exits. `data/shonchoy-db.json` in git is the demo fixture.

## Scope

One operator, one shop, one Node process, one SQLite file, session auth, tested ledger rules, and the advisor orchestration in `docs/AGENT_ORCHESTRATION.md`. The program does not add merchant settlement with bKash or Nagad, and an engineering score is not a tax or privacy ruling. Branch protection on `main` is an owner setting.
