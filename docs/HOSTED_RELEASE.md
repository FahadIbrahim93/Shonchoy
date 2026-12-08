# Hosted release runbook

This is a checklist, not proof of a deployment. Use the [readiness record](PILOT_READINESS.md) to track current evidence. A docs merge does not approve infrastructure changes, live records, email, or a public rollout.

The Gate 5 rehearsal SHA is the current `main` tip (`6acf880` at time of writing — confirm with `git rev-parse origin/main`), and the ordered session is [GATE5_RUN_PACK.md](GATE5_RUN_PACK.md). For Gate 5 (sell-ready hosted rehearsal, roadmap C0–C5), use the step-by-step [GATE5_CHECKLIST.md](GATE5_CHECKLIST.md) and the blank [archive/GATE5_EVIDENCE_TEMPLATE.md](archive/GATE5_EVIDENCE_TEMPLATE.md). When a protected preview URL exists, agents may run the unauthenticated smoke only:

```sh
STAGING_BASE_URL='https://<protected-preview-host>' npm run smoke:staging
# Optional: STAGING_VERCEL_SHARE=… (share token) or bypass header pair — never commit
```

Fahad plain checklist: [GATE5_FAHAD_CHECKLIST.md](GATE5_FAHAD_CHECKLIST.md).

## A. Prepare an isolated candidate

1. Identify the approved host, protected staging URL, target production domain, and release/rollback owner. Record the exact SHA to rehearse: the current `main` tip, never a superseded one. The app requires both built assets and the Express API. A Vite-only preview is not a release candidate.
2. Record the exact commit, passing CI and the proposed artifact. Before building for hosted testing, verify the browser and server use the same **dedicated staging Firebase project and Firestore database**, distinct from production. Never use a normal production-mode build against staging without a reviewed isolation mechanism. The fail-closed staging configuration is on `main` via [#25](https://github.com/FahadIbrahim93/Shonchoy/pull/25), merged as [`cdac3be`](https://github.com/FahadIbrahim93/Shonchoy/commit/cdac3bea6e0a93f1083fd321903b482db33be50a) (see [`docs/STAGING_FIREBASE.md`](STAGING_FIREBASE.md)). It has been exercised only locally with synthetic values. A dedicated staging Firebase project has been created (Dec 6) but is not yet configured; no staging env vars or deployment exist. [Draft #15](https://github.com/FahadIbrahim93/Shonchoy/pull/15) is the separate Workspace-narrowing draft: it stays unmerged and unused, and it no longer carries the guard. Launch keeps Workspace **hidden** (A6 / E3 on `main`); do not treat draft #15 as required for Gate 5.
3. Verify staged Firestore rules and required indexes against the repo, the server workload’s access to the staging database, and the Firebase authorized domain and provider settings. Do not move service-account credentials or token values into a PR, build, browser bundle, or test evidence.
4. Verify the intended protected URL from a signed-out session. Use two explicitly authorized test identities with synthetic records only. Keep `GEMINI_API_KEY` unset for the pilot unless AI use and data handling are separately approved.

## B. Rehearse on the exact deployment

| Check | Acceptance evidence |
| --- | --- |
| Entrypoint | Load home and refresh a direct route; unauthenticated restore and ledger sale return 401. Capture the deployment SHA or build ID. Prefer `npm run smoke:staging` for the unauthenticated half when the URL is reachable. |
| Sign-in and shop separation | Google sign-in works before Workspace consent. In the same browser use owner A, sign out, then use owner B. Only the correct owner’s shop loads, with no stale state. Leave Workspace unused for the launch Gate 5 path. |
| Cash and daily reconciliation | Sell one synthetic item in Quick Sale. Confirm one invoice, one completed cash receipt, a single stock decrement, and same-day sales/collections. Repeat with a partial receipt and reconcile remaining dues. Cancel one mistaken invoice via credit note + restock. |
| Full restore | Export a synthetic ledger and restore for the original owner into an empty isolated ledger using the supported path. Verify item counts, invoice numbers, verified payments and dues. Repeat restore leaves data unchanged. Other owners, different data into a populated ledger, and backups flagged for payment review must be refused. Document the selected test fixture and results without exporting its contents to public PRs. |
| Server-down drill | With the API unreachable, Quick Sale keeps the cart and the same `requestId`; the operator banner matches [OPERATOR_GUIDE.md](OPERATOR_GUIDE.md); a single retry after recovery does not double-sell; paper fallback is understood. |
| CSP | Confirm content-security-policy-report-only is present. Do not flip to enforce until hosted sign-in is verified. |

Save date, commit, host, test result and remaining gap into [PILOT_READINESS.md](PILOT_READINESS.md) using the Gate 5 template. Browser screenshots must not show real data or secrets. Fahad sign-off is required before calling Gate 5 passed.

## C. Release and roll back

Promote only the exact tested candidate to the approved target after the hosted checks pass and the release owner approves. Record deployment URL, previous artifact link, approval, and a smoke test against production using only approved test records. Confirm monitoring and keep the prior artifact available.

If sign-in, inventory, payments, or recovery regresses, stop using real records, flag the incident to the release owner, and restore the prior known-good app artifact if it is compatible with the current database. An app rollback does not undo data writes, rules, migrations, or OAuth changes. Reconcile any ledgers affected before resuming. Never replay a backup into a populated live shop to roll back application code.
