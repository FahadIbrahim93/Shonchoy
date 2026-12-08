# Gate 5 evidence template (copy into PILOT_READINESS)

Paste a filled copy under a dated heading in [docs/PILOT_READINESS.md](../PILOT_READINESS.md). Replace every `TBD`. Do not claim PASS without the named check. Synthetic Google owners and synthetic ledger data only. Never paste credentials, tokens, protection-bypass secrets, or real merchant records.

## Gate 5 — hosted rehearsal · TBD date (Asia/Dhaka)

**Candidate SHA:** `TBD` (full 40-char) — the current `main` tip (`git rev-parse origin/main`; `6acf880` at time of writing), never a superseded tip. Commands: [GATE5_RUN_PACK.md](../GATE5_RUN_PACK.md)\
**Preview URL / build ID:** `TBD`  
**Staging Firebase project:** `<isolated-firebase-project>` (placeholder only; do not commit the real ID if policy forbids)  
**Rules/indexes deploy:** TBD (command approved by Fahad; production project **not** targeted)  
**Rollback owner:** TBD  
**Prior Vercel artifact retained:** yes / no  
**Runners:** TBD (names only; no account emails required in public evidence if sensitive)  
**Browser / viewport:** TBD  
**Workspace:** unused (launch default-off)  
**Unauthenticated smoke:** `STAGING_BASE_URL=… npm run smoke:staging` → TBD (pass / fail / blocked)

| # | Check | Result | Notes / remaining gap |
| --- | --- | --- | --- |
| 0a | A4 staging Firebase configured | TBD | |
| 0b | C0 Preview env + `/api/health` + unauth 401 | TBD | |
| 0c | C1 staging rules + indexes + TTL | TBD | |
| 0d | C2 protected preview of candidate SHA | TBD | |
| 1 | Entrypoint / deep link / health / unauth 401 | TBD | |
| 2 | Google sign-in (identity only) | TBD | |
| 3 | Owner A → sign out → owner B isolation | TBD | |
| 4 | Quick Sale: one invoice, one cash receipt, one stock decrement | TBD | |
| 5 | Partial receipt + dues settle / idempotent retry | TBD | |
| 6 | Credit-note cancel + restock + day-end minus line | TBD | |
| 7 | Full restore + repeat no-op + refuse cases | TBD | |
| 8 | Server-down drill (kept cart / requestId / retry) | TBD | |
| 9 | CSP report-only observed (enforce not flipped early) | TBD | |
| 10 | Rollback plan written | TBD | |

**Overall Gate 5:** BLOCKED / FAIL / PASS (requires Fahad sign-off)  
**Fahad sign-off:** _not signed_ / signed by ______ on ______  
**Unresolved failures:** TBD  
**Not claimed:** production deploy; real shop data; Safari / a11y / device perf unless separately recorded.
