# Agents

Shonchoy is a single-shop ledger: invoices, inventory, customers, bKash/Nagad/cash payments, a heuristic sales chart, and a shop advisor. The engineering gate is a minimum score of 8 on every dimension in `docs/READINESS_RUBRIC.md`. The current scores are in `docs/SCORECARD.md`. The verified mean is 3.0 and the minimum is 1. Do not describe the repo as an 8 until that table says so.

## Read first

- `docs/AUDIT_VERIFICATION.md` — which audit claims are true
- `docs/SCORECARD.md` — current scores
- `docs/READINESS_RUBRIC.md` — when a score is allowed to move
- `docs/AGENT_ORCHESTRATION.md` — shop advisor and repository roles
- `docs/superpowers/plans/2026-11-27-readiness-program.md` — the work order

## Roles

Use the roles in `docs/AGENT_ORCHESTRATION.md`. One task at a time. An Implementer writes the files named in the task. A Verifier runs the task's command and writes `docs/evidence/`. A Scorer is the only role that edits `docs/SCORECARD.md`, and only after the evidence file exists.

## Locked decisions

The plans already chose these. Do not reopen them inside an implementation task.

- One operator, one shop, one Node process. Session cookie. No multi-tenant model.
- Money is integer paisa in SQLite. The HTTP API speaks taka with two decimal places.
- A payment may be partial. `paid` is true only when outstanding paisa is 0. Amounts above outstanding are rejected.
- Invoice line price is the catalog price at creation time.
- VAT is a finite number from 0 through 100. The default is 5 when the field is omitted.
- Payment method is `bkash`, `nagad`, or `cash`.
- A missing store file is seeded. An unreadable store file is renamed and the process exits 1.
- Invoice ids use a stored monotonic sequence. The printed year is the UTC year. Deletion does not rewind the sequence.
- The chart is a heuristic. Copy in English, Bangla, `index.html`, and `metadata.json` says so.
- The advisor runs the specialists in `docs/AGENT_ORCHESTRATION.md`. It does not post payments or change stock.
- Listen on `0.0.0.0` and `process.env.PORT`.
- Do not add a bKash or Nagad merchant integration in this program.

## Commands

```bash
npm run dev      # tsx server.ts
npm start        # node server.ts; production mode currently crashes, see the audit
npm run lint     # tsc --noEmit
```

There is no `npm test` yet. The financial-integrity plan adds it. Do not claim tests passed until that script has been run and the evidence file records the exit code.

Node on the verification machine was v22.23.4. `node:sqlite` needs `--experimental-sqlite` on that version.

## Data

`data/shonchoy-db.json` is demo fixture data. Do not commit a file that contains probe rows. If a task mutates it, restore it before the commit.

## Secrets

`GEMINI_API_KEY` stays on the server. `.env` is gitignored. Do not print secrets into evidence files.
