# Shonchoy pilot readiness

**Decision: no real shop records yet.** The intended first engagement is one owner, one shop and one stock pool. A demo may use synthetic records only, in a separate environment with no live Google Workspace connections. External tester access and any production launch are separate decisions.

## Evidence snapshot

**3 December 2026.** [Engineering PR #4](https://github.com/FahadIbrahim93/Shonchoy/pull/4) merged as [`dd6dbab`](https://github.com/FahadIbrahim93/Shonchoy/commit/dd6dbab1aa14ca5f7e7b7dcbdb4d14d7fb99ce8e). [Engineering checks](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47141111488) passed on PR head `ec2177f`. That result covers clean npm install, type checks, rules lint, regression tests, production build and startup smoke test, plus a synthetic Firestore integration run. This is PR-head evidence, not independently checked CI evidence for the merge SHA or a deployment.

Local browser checks also covered partial payments and retries, concurrent stock sales, and clearing the old view after switching test shops. Emulator checks covered empty onboarding, shop separation, and duplicate-safe recovery. Hosted Google consent, actual deployed rules and a Drive-to-hosted restore are not verified. Keep the first release synthetic until those checks are run in an approved test environment.

## Release gates in order

| Gate | Evidence to record |
| --- | --- |
| 1. Reproducible install, build and startup | Clean install, type check, Firestore rules lint and app build pass. The production server starts and serves a fresh page and an app-route refresh. Publish exact-commit CI runs once configured; do not count old branch results. |
| 2. Payments and inventory | A BDT 1,000 invoice with BDT 400 recorded is still unpaid with BDT 600 due. A retry does not duplicate the payment. The next BDT 600 closes it; invoice, customer dues, payment list and dashboard agree. Two sessions each try to sell four of five units: one sale commits, one is rejected, and one unit remains with no partial sale. |
| 3. Clean onboarding and shop isolation | A new shop starts with no transactions, no dues, and no sample records outside demo mode. Verify expected access boundaries with two isolated test shops and confirm no stale data remains after switching accounts. No customer data in tests. |
| 4. Recovery and daily reconciliation | In a disposable shop, run onboarding through close of day. Reconcile invoice, payment, stock and dues totals. Restore to a clean test destination, reconcile again and verify duplicate-safe restore. An inventory-only import does not qualify as complete recovery. |
| 5. Hosted pilot path | With an approved test account and the exact candidate, verify sign-in, the enabled Workspace scopes and any integrations promised to the shop. Record what was left disabled, the rollback plan, and who approved the pilot. |

Retest evidence format: date · candidate SHA · environment · command or workflow URL · pass/fail · remaining gap. Do not use a successful demo, local patch, or docs PR as pilot approval.
