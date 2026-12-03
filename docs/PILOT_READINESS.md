# Shonchoy pilot readiness

**Decision: no real shop records yet.** The intended first engagement is one owner, one shop and one stock pool. A demo may use synthetic records only, in a separate environment with no live Google Workspace connections. External tester access and any production launch are separate decisions.

## Evidence snapshot

**3 December 2026.** The inspected GitHub baseline was [`fab9384`](https://github.com/FahadIbrahim93/Shonchoy/commit/fab9384931a14947c861bcd6dd123472209a3ea9). The audit reproduced a clean npm install failure and an Express production startup failure even though a frontend build was possible. The project-wide type check had six existing errors. No current hosted workflow result was verified for that revision.

Local engineering verified payment balances and retry behavior, as well as concurrent stock sales, in Chromium with disposable Firestore. A separate local change also passed Google connection tests and a build; real Google sign-in and consent have not been verified on a deployed build. These changes were **not on the audited GitHub baseline**. Recheck them on the actual release candidate before treating them as shipped.

**Later local candidate (`fix/engineering-readiness`):** A clean checkout passed npm installation and type checking, and Express served the home page and an app route. Local browser and emulator checks also passed for empty onboarding, two-shop data isolation, cleanup after switching accounts, and duplicate-safe backup restore. The candidate adds a GitHub Actions workflow, but it has not been pushed and no hosted run was verified. These results do not change the release status or replace checks against a deployed candidate.

## Release gates in order

| Gate | Evidence to record |
| --- | --- |
| 1. Reproducible install, build and startup | Clean install, type check, Firestore rules lint and app build pass. The production server starts and serves a fresh page and an app-route refresh. Publish exact-commit CI runs once configured; do not count old branch results. |
| 2. Payments and inventory | A BDT 1,000 invoice with BDT 400 recorded is still unpaid with BDT 600 due. A retry does not duplicate the payment. The next BDT 600 closes it; invoice, customer dues, payment list and dashboard agree. Two sessions each try to sell four of five units: one sale commits, one is rejected, and one unit remains with no partial sale. |
| 3. Clean onboarding and shop isolation | A new shop starts with no transactions, no dues, and no sample records outside demo mode. Verify expected access boundaries with two isolated test shops and confirm no stale data remains after switching accounts. No customer data in tests. |
| 4. Recovery and daily reconciliation | In a disposable shop, run onboarding through close of day. Reconcile invoice, payment, stock and dues totals. Restore to a clean test destination, reconcile again and verify duplicate-safe restore. An inventory-only import does not qualify as complete recovery. |
| 5. Hosted pilot path | With an approved test account and the exact candidate, verify sign-in, the enabled Workspace scopes and any integrations promised to the shop. Record what was left disabled, the rollback plan, and who approved the pilot. |

Retest evidence format: date · candidate SHA · environment · command or workflow URL · pass/fail · remaining gap. Do not use a successful demo, local patch, or docs PR as pilot approval.
