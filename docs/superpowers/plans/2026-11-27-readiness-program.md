# Shonchoy readiness program

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Raise every dimension in `docs/SCORECARD.md` to at least 8, with an evidence file for the rescore.

**Architecture:** Three implementation plans run in order. Ledger rules land first, on the current JSON store, so the 2026-11-27 probes fail closed. SQLite and the operator session replace the store and the open routes. The advisor is last and may only read through the specialist memos in `docs/AGENT_ORCHESTRATION.md`.

**Tech Stack:** TypeScript, React 19, Express 5, Vitest, Node 22 `node:sqlite` (`--experimental-sqlite`), existing `@google/genai` dependency.

## Global Constraints

- Listen on `0.0.0.0` and `process.env.PORT` (default 3000).
- One shop, one operator, one Node process.
- HTTP money is taka with two decimal places. Stored money is integer paisa.
- Payment methods are `bkash`, `nagad`, and `cash`.
- `paid` is true only when outstanding paisa is 0.
- A missing database file may be seeded. An unreadable file must be kept and the process must exit 1.
- The chart is a heuristic. Do not label it as AI.
- The advisor does not write the ledger.
- Do not integrate bKash or Nagad merchant APIs.
- Do not raise a scorecard number inside an implementation commit. The Scorer does that after `docs/evidence/` exists.
- `data/shonchoy-db.json` in git stays the demo fixture. Tests use `SHONCHOY_DATA_DIR`.

## Plans

Execute in this order. Each plan is independently shippable and leaves `npm test` green.

| Order | Plan | What it unlocks |
|---|---|---|
| 1 | [`2026-11-27-financial-integrity.md`](2026-11-27-financial-integrity.md) | Standards, Business, and Tests move. Production boot works. Corrupt files are not seeded. |
| 2 | [`2026-11-27-auth-and-sqlite.md`](2026-11-27-auth-and-sqlite.md) | Architecture, Performance, Code Quality, Readability, and Security can reach 8. |
| 3 | [`2026-11-27-advisor-orchestration.md`](2026-11-27-advisor-orchestration.md) | Advisor matches the orchestration spec. Business copy and the model path stay grounded. |
| 4 | Task CI and Task owner gate below | Tests and Extra reach 8 in CI. Team Readiness reaches 8 only after branch protection. |

Expected score path, if the Verifier’s commands match the plans:

| After | Minimum | What is still below 8 |
|---|---:|---|
| This documentation commit | 1 | Tests are 1. No product behavior changed except `.gitignore` covering `.env`. |
| Plan 1 | 2 | Security stays 2 because routes are still open. Tests can be 6, Business 6, Extra 5. |
| Plan 2 | 3 | Team stays 3 until CI exists. Business stays 6 until the advisor plan. Security can be 8. |
| Plan 3 | 3 | Business can be 8. Team is still 3. |
| CI workflow green | 6 | Team is 6 while `protected` is false and the `ci` check exists. Tests and Extra can be 8. |
| Owner enables branch protection and the Scorer re-reads the branch API | 8 | Program complete. |

## File map

```text
domain/money.ts              taka, paisa, VAT, quantity, payment method
domain/payment.ts            outstanding and settlement
domain/invoiceNumber.ts      monotonic sequence
domain/forecast.ts           named heuristic
domain/store.ts              JSON load/save used until SQLite lands
server/app.ts                createApp()
server/routes/*.ts           HTTP only
server/store/sqlite.ts       Store implementation
server/auth/session.ts       operator cookie
server/advisor/*.ts          router, specialists, grounding, briefing
tests/*.test.ts              the probes, as assertions
.github/workflows/ci.yml     lint, test, audit, build
```

`server.ts` remains as a thin entry that calls `startServer()` so `npm start` and `npm run dev` keep their script names.

## Task CI: GitHub Actions

**Files:**

- Create: `.github/workflows/ci.yml`
- Modify: `package.json` scripts only if plan 1 and plan 2 have already added `test` and the sqlite start flag

**Interfaces:**

- Consumes: `npm test`, `npm run lint`, `npm run build`, `npm audit --audit-level=high`
- Produces: a required check named `ci` once the owner protects `main`

- [ ] **Step 1: Add the workflow**

```yaml
name: ci
on:
  push:
  pull_request:
jobs:
  ci:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm test
      - run: npm run build
      - run: npm audit --audit-level=high
```

`npm ci` requires `package-lock.json`. Plan 2’s last task generates it with `npm install` and commits it beside `bun.lock`, with a README line that CI uses the npm lock and local Bun installs may keep using `bun.lock`. If the two locks drift, CI is the source of truth for the 8/10 gate.

- [ ] **Step 2: Run the same commands locally**

```bash
npm run lint && npm test && npm run build && npm audit --audit-level=high
```

Expected: each command exits 0.

- [ ] **Step 3: Verifier writes `docs/evidence/<date>-ci.md` with the four exit codes.** Scorer sets Test Coverage to 8 and Extra to 8 only if corrupt-store and production-boot tests from plan 1 are in that `npm test` run and `NODE_ENV=production` boot is one of them. Security stays wherever plan 2 left it.

## Task owner gate: branch protection

**Files:** none in git. The owner changes GitHub settings.

**Interfaces:**

- Consumes: the green `ci` workflow
- Produces: `GET /repos/FahadIbrahim93/Shonchoy/branches/main` with `"protected": true` and the `ci` check required

- [ ] **Step 1: Owner enables protection on `main`.** Require a pull request and require the `ci` status check. Do not force an agent token to attempt this. The verification token for this program had `admin: false`.

- [ ] **Step 2: Verifier records the branch API JSON `protected` field in `docs/evidence/<date>-branch-protection.md`.**

- [ ] **Step 3: Scorer sets Team Readiness to 8 only when that field is `true` and the README, `AGENTS.md`, and rubric are on the default branch.** Otherwise Team Readiness stays 6 if CI exists and 3 if it does not.

## Program complete

- [ ] Every row in `docs/SCORECARD.md` is at least 8.
- [ ] Each 8 links an evidence file.
- [ ] The 2026-11-27 probes, replayed by `npm test`, fail closed: partial payment does not settle the invoice, `bitcoin` is 400, `1e309` is 400, quantity `"nope"` is 400 and stock is unchanged, a corrupt file is not replaced with seed data.
