# Shonchoy recovery plan — Claude audit lineage and current execution

**Historical starting point:** Claude's 5 December 2026 review of revision `64b6519` (reported score 4.5/10).  
**Current canonical baseline checked for this update:** `main` at `2d57ec16c2fb337907bd4965d98273cb230c5663`.  
**Product deadline:** sellable-ready decision before 1 January 2027.  
**Release posture:** pre-pilot; synthetic data only until the required hosted rehearsal and owner sign-off.

This plan connects Claude's original recovery phases to the later canonical work. It deliberately keeps historical claims, repository implementation, CI evidence, hosted evidence, and release approval separate.

## Operating rules

- Work from current canonical `main` in focused branches.
- Every implementation slice gets a focused PR, tests, exact SHA, and CI evidence.
- No direct commits to `main`, no force-push, and no bypassing checks.
- No merge, production deploy, production Firebase rules/index/TTL change, secret change, or real-shop onboarding without the relevant explicit approval.
- Routine tests use synthetic fixtures and loopback emulators.
- A merged code change does not prove hosted behavior; a preview health check does not prove a full pilot; a staging pass does not authorize production.

## Phase mapping

### Phase 0 — Immediate containment

**Claude intent:** stop unsafe financial paths and prevent real data exposure while the system is hardened.

**Canonical status:** partially superseded by later engineering. The 5 Dec handoff claimed a Phase 0 commit `5106b779b3e8292f63ea45620f521f92be13add7` with 42/42 unit tests, but that commit is not resolvable in canonical GitHub and the emulator suite was not run locally. Do not use it as canonical implementation evidence.

**Current controls recorded in later canonical docs:** server-side ledger operations, immutable payment records, credit-note cancellation, and Firestore rules lockdown are documented in the 6 Dec audit follow-up, scorecard, and pilot readiness.

**Remaining work:** revalidate the full financial negative-test matrix on current canonical HEAD; verify deployed staging rules match the repository; maintain synthetic-only posture until Gate 5 is signed.

### Phase 1 — Trusted backend for financial operations

**Claude intent:** move authority for money and stock calculations out of the browser.

**Canonical status:** server-ledger B-1/B-2 work is recorded as merged in the later canonical history. The 6 Dec audit and scorecard describe authenticated Express ledger routes and browser restrictions for authoritative writes.

**Acceptance still required:** on the exact current candidate SHA, demonstrate that a hostile SDK client cannot forge totals, alter stock, manipulate counters, change ownership, or bypass payment invariants. Run unit, emulator, Auth-emulator, and CI suites. Record hosted staging proof separately.

### Phase 2 — Ledger redesign and auditability

**Claude intent:** make financial history traceable and corrections non-destructive.

**Canonical status:** later canonical work adopted credit-note cancellation and immutable payment history; the 6 Dec principal audit describes this as the intended replacement for deleting invoices. See [AUDIT_2026-12-06.md](AUDIT_2026-12-06.md), [SCORECARD_TO_NINE.md](SCORECARD_TO_NINE.md), and [PILOT_READINESS.md](PILOT_READINESS.md).

**Acceptance still required:** verify cancellation is atomic and idempotent, stock restoration is correct, numbered credit notes remain linked to the original invoice, and retries cannot duplicate financial effects.

### Phase 3 — MVP hardening

**Claude intent:** strengthen identity, concurrency, security, observability, error handling, and operational resilience.

**Current work:**
- [PR #75](https://github.com/FahadIbrahim93/Shonchoy/pull/75): weekly Dependabot configuration; CI reported green and PR is ready for review, not merged.
- [PR #76](https://github.com/FahadIbrahim93/Shonchoy/pull/76): per-instance rate-limit fallback; draft, CI/async middleware review still required.
- [PR #77](https://github.com/FahadIbrahim93/Shonchoy/pull/77): Bangla thermal receipts and WhatsApp share; draft, real printer validation outstanding.
- [Issue #74](https://github.com/FahadIbrahim93/Shonchoy/issues/74): fork capability integration tracker and blocking findings.

**Do not port as-is:** fork billing (amount validation and fail-open entitlement defects), staff roles (cross-instance revocation delay), offline sales (localStorage privacy/recovery/idempotency gaps), indexed lookups (migration/duplicate/old-client risks), and legal consent (draft wording/client-only enforcement). Their acceptance requirements are in [FINANCIAL_RISK_REGISTER.md](FINANCIAL_RISK_REGISTER.md) and issue #74.

### Phase 4 — Protected deployment and controlled pilot

**Claude intent:** prove real deployment behavior in an isolated environment before any merchant data.

**Canonical status:** Gate 5 remains blocked overall in the latest readiness record available for this update. Earlier C0 preview health evidence is explicitly C0-only, not a Gate 5 pass. Staging rules/indexes/TTL, authenticated Google sign-in, two-owner isolation, Quick Sale, payment, credit-note cancellation, restore, server-down drill, rollback owner, and owner sign-off must be completed as specified in [PILOT_READINESS.md](PILOT_READINESS.md) and [GATE5_CHECKLIST.md](GATE5_CHECKLIST.md).

**Release gate:** no real-shop pilot or production release until the exact candidate SHA has complete hosted evidence and the owner signs the release decision. Keep production Firebase and Vercel untouched until separately authorized.

## Current work queue

| Priority | Work | Status | Evidence / next action |
| --- | --- | --- | --- |
| P0 | Reconcile current canonical money invariants against Claude's four findings | In progress | Risk register; run exact-SHA adversarial tests before release. |
| P0 | Protected staging Gate 5 | Blocked / owner action | Complete the Fahad-only steps in [GATE5_FAHAD_CHECKLIST.md](GATE5_FAHAD_CHECKLIST.md). |
| P1 | PR #75 Dependabot | Ready for review; not merged | Observe generated update PR checks after configuration is merged. |
| P1 | PR #76 rate-limit fallback | Draft | Finish emulator/E2E CI, async middleware review, and local-vs-shared limiter tests. |
| P1 | PR #77 thermal receipts | Draft | Finish CI and physical printer/Bangla rendering validation. |
| P1 | Fork capability integration | In progress | Follow issue #74; port only after migration, privacy, and authorization gates. |
| P2 | Billing subsystem | Blocked / not approved | Fix exact amount and fail-closed entitlement issues before design or implementation. |
| P2 | Staff roles / offline sales / legal consent | Blocked / not approved | Meet FR-07, FR-08, and FR-10 acceptance criteria first. |

## Evidence ledger

| Evidence | What it proves | What it does not prove |
| --- | --- | --- |
| Claude review 5 Dec, base `64b6519` | Historical external risk assessment and proposed recovery direction | Current code state or completed fixes |
| Claimed Phase 0 `5106b77`, 42/42 | A historical implementation/test claim recorded in handoff | Canonical commit, CI, emulator coverage, or merge |
| Principal audit 6 Dec, `b77b022` | Repository-level findings at that exact revision | Current hosted rules or production safety |
| Scorecard re-score `cd1bbef` | Engineering-side progress at that exact revision | Sellable-ready ≥9 or Gate 5 completion |
| C0 preview smoke | Health/unauthenticated endpoint behavior for that preview SHA | Google sign-in, two-owner isolation, checkout, restore, full Gate 5 |
| PR checks #75–77 | Checks on each PR head when the current run completes | Merge, deployment, physical printer validation, or production readiness |

## Decision record

- Keep Firebase; no database migration is part of this recovery plan.
- Keep the existing Workspace and AI-advisor product scope; do not import the fork PR that deletes those capabilities as an incidental integration.
- Do not claim Claude's Phase 0 implementation is present unless its source is recovered and compared or the exact commit is independently verified.
- Do not collapse the 5 Dec Claude audit, 6 Dec principal audit, fork review, and current release readiness into one score or one status.
- This document is a plan and traceability record, not authorization to merge, deploy, alter hosted infrastructure, or onboard real data.
