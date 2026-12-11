# Shonchoy engineering execution ledger — 11 December 2026

**Mission deadline:** 1 January 2027  
**Canonical repository:** `FahadIbrahim93/Shonchoy`  
**Current main after audit/recovery documentation merge:** `a9b8dacd82e1068d3c7d95620d37e8cd4509527e` (PR #78). Post-merge Ubuntu/Windows, Firestore/Auth emulator, E2E, secret scan, and aggregate CI passed on run `48721473098`. The first run `48720032774` had a transient Auth-emulator report-rate-limit test failure; rerun on the same SHA passed. Follow-up test-determinism work is tracked in issue #94 / PR #95.  
**Release posture:** pre-pilot; synthetic data only. No production deployment or production Firebase change is authorized.

This is an evidence ledger, not a readiness score. A merged PR, a green PR-head check, a main-branch post-merge check, a hosted staging pass, and a production release are distinct states.

**Branch freshness gate:** PRs #86, #88, #89, and #91 were based on `a448e3d` and are now behind current `main` (`a9b8dac`). GitHub reports them mergeable but behind. Their green checks apply only to the stated old heads; update each branch to current `main` and rerun required CI before any merge. PRs #93 and #95 are based on current `main`.

## Status vocabulary

- **VERIFIED** — directly observed on the stated SHA/environment.
- **IMPLEMENTED — NOT VERIFIED** — code exists, but required test/runtime evidence is incomplete.
- **IN PROGRESS** — active branch/PR or test run.
- **BLOCKED** — requires owner action, external access, or an unmet safety prerequisite.
- **NOT STARTED** — no implementation or verification observed.
- **DEFERRED** — explicitly outside the current launch cut.
- **COMPLETED** — all stated acceptance criteria for that bounded work item are verified; this does not imply overall product readiness.

## Execution ledger

| Finding / work item | Severity | Evidence and required acceptance | PR / issue | Status |
| --- | --- | --- | --- | --- |
| Dependabot automation | P1 | Weekly npm and GitHub Actions update schedules; no auto-merge. Observe actual scheduled Dependabot PR generation and review generated updates under normal CI. | [PR #75](https://github.com/FahadIbrahim93/Shonchoy/pull/75) | **COMPLETED** for configuration; scheduled generation **IMPLEMENTED — NOT VERIFIED**. Merge SHA `fc0aa64719a6a9c724d9ad45bdce4648918538e5`. |
| Shared-store rate-limit outage behavior | High | Firestore remains cross-instance authority. Per-instance fallback is capped at 10,000 active keys, reclaims expired keys, and returns 503 if fallback itself fails. It is not a global quota. | [PR #76](https://github.com/FahadIbrahim93/Shonchoy/pull/76), [issue #29](https://github.com/FahadIbrahim93/Shonchoy/issues/29) | **COMPLETED** for repository implementation. Ubuntu/Windows, emulator, E2E, secret scan, aggregate CI passed on head `6506cce5c17c4b7f4d3671e0a817dcca68c56010`; merged as `a448e3d548de082b2922cb5844a41ccafcb958d1`. Main post-merge Ubuntu/Windows, emulator, E2E, secret scan, and aggregate CI all passed on this exact SHA. Issue #29 remains open until independent Firestore clients are covered by PR #89. |
| Bangla/English thermal receipts and WhatsApp share | Medium | Receipt model, 58mm/80mm print layouts, A4 path preserved, user-initiated WhatsApp link; unit and E2E coverage. Physical printer, Bangla glyph, feed/cut, and device-specific print settings remain unverified. Review “Paid by” wording for multiple payment methods. | [PR #77](https://github.com/FahadIbrahim93/Shonchoy/pull/77) | **COMPLETED** for repository implementation and CI. Merge SHA `fe3f5e63332d49ade5d0b7b0aeabb6f8dd0b7bca`. Hardware acceptance **BLOCKED** pending real devices. |
| Invoice and credit-note number reconciliation | P0 | Reconcile both allocators with persisted ledger maxima; test sparse legacy ledgers and concurrent cancellations. | [PR #86](https://github.com/FahadIbrahim93/Shonchoy/pull/86) | **READY FOR REVIEW**. Exact head `6304df566df00b236c61e325f44b8aa26833c054`; Ubuntu/Windows verify, Firestore emulator, E2E, secret scan, and aggregate CI passed. Not merged; update branch to current main, rerun CI, and obtain separate merge approval before merging. |
| Backup restore financial integrity and credit-note line preservation | P0 | Validate invoice totals, receipt sums, paid state, customer/item/payment references, unique business numbers, cancellation/credit-note linkage, and line snapshots before Firestore access. Invalid backup must leave destination empty. | [Issue #87](https://github.com/FahadIbrahim93/Shonchoy/issues/87), [PR #88](https://github.com/FahadIbrahim93/Shonchoy/pull/88) | **READY FOR REVIEW**. Exact head `02f43e4488fbcb120e459c432c4f2ffad2c6b7c0`; Ubuntu/Windows verify, Firestore emulator, E2E, secret scan, and aggregate CI passed. Not merged; separate merge approval required. |
| Persisted invoice and inventory state validation | P0 | Shared Admin-side validation checks invoice line snapshots, VAT/totals, paid state, recorded balance and completed receipts before payment/cancellation; sale validates persisted inventory quantities/prices and always enforces the BDT 2,000,000,000 invoice ceiling. Tests assert invalid states do not write receipts, credit notes, stock movements, counters, or audit events. | [Issue #90](https://github.com/FahadIbrahim93/Shonchoy/issues/90), [PR #91](https://github.com/FahadIbrahim93/Shonchoy/pull/91) | **READY FOR REVIEW**. Exact head `78ea899a38ee9cd662badc2837697feb1e4283a7`; local `npm run verify`, Ubuntu/Windows verify, Firestore emulator, Auth emulator, E2E, secret scan, and aggregate CI passed. PR is unmerged and behind current main; update/retest and obtain separate approval before merge. Legacy invoices without complete payment-document history are preserved using validated `amountPaid`/legacy paid-state semantics; no synthetic receipts are created. |
| Report rate-limit test determinism | P1 | The first PR #78 post-merge CI run failed in the Auth emulator because 60 requests could straddle the real-clock fixed-window boundary; the same main SHA passed on rerun. Issue #94 adds a deterministic test-clock requirement; PR #95 injects a fixed clock into the report-limit test only. | [Issue #94](https://github.com/FahadIbrahim93/Shonchoy/issues/94), [PR #95](https://github.com/FahadIbrahim93/Shonchoy/pull/95) | **READY FOR REVIEW**. Exact head `f241e30a073ad0aa491bd5ffee9fe7538d0b032d`; local `npm run verify`, Ubuntu/Windows verify, Firestore/Auth emulator, E2E, secret scan, and aggregate CI passed. No production limiter policy change; separate merge approval required. |
| Protected staging / Gate 5 | P0 release gate | Read-only Vercel inspection: `shonchoy-staging` exists, SSO protected, configured Node 26.x while repository `package.json` declares 24.x. Latest observed main Preview is stale at `2d57ec1`. Environment variable records exist; secret values were not read. | [Gate 5 checklist](GATE5_CHECKLIST.md), [Fahad checklist](GATE5_FAHAD_CHECKLIST.md) | **BLOCKED**. No current-candidate smoke or Gate 5 rehearsal. No staging/production settings changed. |
| Independent-client shared rate-limit proof | High | The PR #76 test recreated the limiter but reused the same Firestore store wrapper; a stronger test now uses two independent Admin apps/Firestore clients against the same emulator. | [PR #89](https://github.com/FahadIbrahim93/Shonchoy/pull/89), [issue #29](https://github.com/FahadIbrahim93/Shonchoy/issues/29) | **READY FOR REVIEW**. Test-only PR; Ubuntu/Windows, emulator, E2E, secret scan, and aggregate CI passed on exact head `b2e5f989d8bd9ba0b9a98a1bbf406746dc2f5e91`. Branch behind current main; update/retest before merge, obtain separate approval, and do not close issue #29 until integrated and post-merge verified. |
| Real shop-owner acceptance | P0 commercial gate | Issue #30 requires an actual shop-owner session; no such session was performed by the agent. Owner must arrange a consenting shop owner and approve the workflow. | [Issue #30](https://github.com/FahadIbrahim93/Shonchoy/issues/30) | **BLOCKED** — owner action. Do not fabricate merchant acceptance. |
| Destructive invoice deletion path | High | Production browser path uses server cancellation with numbered credit note and stock restoration; client invoice delete is denied by rules/tests. Keep corrections non-destructive. | [Issue #28](https://github.com/FahadIbrahim93/Shonchoy/issues/28) | **COMPLETED** as a product decision; issue closed as not planned because delete-specific acceptance was superseded by auditable cancellation. Hosted rules deployment remains unverified. |
| Fork integration | High | SmokyTaz fork review and risk register in issue #74; billing, staff roles, offline queue, indexed lookup, and legal consent have unresolved blockers. | [Issue #74](https://github.com/FahadIbrahim93/Shonchoy/issues/74) | **IN PROGRESS**; no unsafe fork capability imported. |
| Claude Phase 0 implementation claim | Historical | Claimed SHA `5106b779b3e8292f63ea45620f521f92be13add7` could not be resolved through the canonical GitHub commit API. Historical audit SHAs `64b6519`, `b77b022`, and `cd1bbef` resolve. | [Historical audit](CLAUDE_AUDIT_2026-12-05.md), [recovery plan](CLAUDE_RECOVERY_PLAN.md) | **VERIFIED** as unrecovered in the accessible canonical repository; no implementation/test result is attributed to that SHA. |

## Merge and verification record

| PR | Result | Exact evidence |
| --- | --- | --- |
| #75 | Merged | `fc0aa64719a6a9c724d9ad45bdce4648918538e5`; configuration-only; Ubuntu/Windows, emulator, E2E, and secret scan passed. |
| #77 | Merged | `fe3f5e63332d49ade5d0b7b0aeabb6f8dd0b7bca`; Ubuntu/Windows, emulator, E2E, and receipt tests passed. Physical printers remain unverified. |
| #76 | Merged | `a448e3d548de082b2922cb5844a41ccafcb958d1`; all PR-head checks passed on `6506cce5c17c4b7f4d3671e0a817dcca68c56010`. Main post-merge verify/secret scan passed; emulator/E2E were in progress at ledger creation. |
| #86 | Open, ready for review | Current head `6304df566df00b236c61e325f44b8aa26833c054`; Ubuntu/Windows, secret scan, emulator, E2E, and aggregate CI passed. Update branch to current main, rerun CI, and obtain separate merge approval before merging. |
| #88 | Open, ready for review | Current head `02f43e4488fbcb120e459c432c4f2ffad2c6b7c0`; Ubuntu/Windows, secret scan, emulator, E2E, and aggregate CI passed. Separate merge approval required. |
| #89 | Open, ready for review | Current head `b2e5f989d8bd9ba0b9a98a1bbf406746dc2f5e91`; all required CI passed; separate merge approval required. |
| #78 | Merged | Audit/recovery documentation merged as `a9b8dacd82e1068d3c7d95620d37e8cd4509527e`; post-merge checks passed on rerun `48721473098`. First attempt `48720032774` had one transient Auth-emulator report-rate-limit boundary failure; issue #94 / PR #95 makes the test deterministic. |
| #91 | Open, ready for review | Persisted invoice/inventory state validation; exact head `78ea899a38ee9cd662badc2837697feb1e4283a7`; local verify and all required GitHub CI passed. Separate merge approval required. |
| #95 | Open, ready for review | Deterministic test clock for the report rate-limit Auth-emulator test; exact head `f241e30a073ad0aa491bd5ffee9fe7538d0b032d`; local verify and all required GitHub CI passed. Separate merge approval required. |

Temporary PR #80 was closed as a duplicate after its reviewed fix was fast-forwarded into the originally authorized PR #76 branch. It was not merged separately.

## Safety boundaries

- No production deployment, production Firebase rules/index/TTL change, production secret change, production data migration, live billing change, or real-merchant onboarding was performed.
- Vercel staging was inspected read-only. Secret values were not decrypted. No share token or protection-bypass value was generated.
- No current staging smoke was attempted because the preview is protected and an authorized session/share/bypass was not available.
- Automated evidence must be tied to an exact commit SHA. A green PR head does not replace post-merge main checks.
- PRs #86 and #88 are new work and are not covered by the explicit merge authorization for existing PRs #75–78. Obtain separate approval before merging them, even if CI is green.

## Next execution order

1. Review the complete PR #91 diff and obtain separate merge approval before integration; all required checks have passed on its exact head.
2. Review the full PR #95 test-only clock injection diff and obtain separate merge approval; keep production rate-limit policy unchanged.
3. Obtain separate merge decisions for PRs #86, #88, and #89 after reviewing their exact diffs; do not infer approval from green CI.
4. Align the staging Node version and arrange authorized protected-preview access; deploy Preview only after a candidate SHA is frozen.
5. Complete Gate 5 with two synthetic owners; keep real-shop pilot and production blocked until owner sign-off.
