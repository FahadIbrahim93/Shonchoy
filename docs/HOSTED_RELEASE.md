# Hosted release runbook

This is a checklist, not proof of a deployment. Use the [readiness record](PILOT_READINESS.md) to track current evidence. A docs merge does not approve infrastructure changes, live records, email, or a public rollout.

## A. Prepare an isolated candidate

1. Identify the approved host, protected staging URL, target production domain, and release/rollback owner. The app requires both built assets and the Express API. A Vite-only preview is not a release candidate.
2. Record the exact commit, passing CI and the proposed artifact. Before building for hosted testing, verify the browser and server use the same **dedicated staging Firebase project and Firestore database**, distinct from production. Never use a normal production-mode build against staging without a reviewed isolation mechanism. The fail-closed staging configuration is on `main` via [#25](https://github.com/FahadIbrahim93/Shonchoy/pull/25), merged as [`cdac3be`](https://github.com/FahadIbrahim93/Shonchoy/commit/cdac3bea6e0a93f1083fd321903b482db33be50a) (see [`docs/STAGING_FIREBASE.md`](STAGING_FIREBASE.md)). It has been exercised only locally with synthetic values. A dedicated staging Firebase project has been created (Dec 6) but is not yet configured; no staging env vars or deployment exist. [Draft #15](https://github.com/FahadIbrahim93/Shonchoy/pull/15) is the separate Workspace-narrowing draft: it stays unmerged and unused, and it no longer carries the guard.
3. Verify staged Firestore rules and required indexes against the repo, the server workload’s access to the staging database, and the Firebase authorized domain and provider settings. For approved optional Workspace tests, configure the staging redirect and OAuth consent and enable only required APIs. Do not move service-account credentials or token values into a PR, build, browser bundle, or test evidence.
4. Verify the intended protected URL from a signed-out session. Use two explicitly authorized test identities with synthetic records only. Keep `GEMINI_API_KEY` unset for the pilot unless AI use and data handling are separately approved.

## B. Rehearse on the exact deployment

| Check | Acceptance evidence |
| --- | --- |
| Entrypoint | Load home and refresh a direct route; unauthenticated restore returns 401. Capture the deployment SHA or build ID. |
| Sign-in and shop separation | Google sign-in works before Workspace consent. In the same browser use owner A, sign out, then use owner B. Only the correct owner’s shop loads, with no stale state. |
| Optional Workspace | If approving #15, check denied consent, allowed Drive/Sheets file access, access isolation, disconnect/revoke and reconnect. Confirm the exact scopes in the test, not just the UI. Do not connect real files. |
| Cash and daily reconciliation | Sell one synthetic item in Quick Sale. Confirm one invoice, one completed cash receipt, a single stock decrement, and same-day sales/collections. Repeat with a partial receipt and reconcile remaining dues. |
| Full restore | Export a synthetic ledger and restore for the original owner into an empty isolated ledger using the supported path. Verify item counts, invoice numbers, verified payments and dues. Repeat restore leaves data unchanged. Other owners, different data into a populated ledger, and backups flagged for payment review must be refused. Document the selected test fixture and results without exporting its contents to public PRs. |
| Server ledger and limiter timeout (ledger B-2) | The B-2 server, `firestore.rules` and indexes are on staging **together**. Then, from a cold start (no request for 15+ minutes), make one Quick Sale and one restore attempt, and repeat three times. Count the function log lines `ratelimit-unavailable` with `errorCode: "ratelimit-timeout"`, and note the first request's latency. **If cold starts regularly exceed the 1.5 s limiter timeout** (`RATE_LIMIT_TIMEOUT_MS` in `server/httpGuards.ts`), raise it to 2.5–3 s or warm the Firestore client at module load in a reviewed PR before any real shop. Record the counts, not the log contents. |
| Ledger invariants | Export a backup from each test shop and run `node scripts/check-invariants.ts --file=<backup.json>` offline: exit 0, no violations. Keep the backup files private. |

Save date, commit, host, test result and remaining gap. Browser screenshots must not show real data or secrets.

## C. Release and roll back

Promote only the exact tested candidate to the approved target after the hosted checks pass and the release owner approves. Record deployment URL, previous artifact link, approval, and a smoke test against production using only approved test records. Confirm monitoring and keep the prior artifact available.

If sign-in, inventory, payments, or recovery regresses, stop using real records, flag the incident to the release owner, and restore the prior known-good app artifact if it is compatible with the current database. An app rollback does not undo data writes, rules, migrations, or OAuth changes. Reconcile any ledgers affected before resuming: export a backup from each affected shop before and after the rollback and run `node scripts/check-invariants.ts --file=<backup.json>` on each (offline, no credentials). Rules and server roll back together. Never replay a backup into a populated live shop to roll back application code.
