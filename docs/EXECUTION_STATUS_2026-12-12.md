# Shonchoy current execution status — 12 December 2026

**Canonical branch:** `main`  
**Verified main SHA:** `12e735245d05ccd89a97196ebc6d1f22887b93d4`  
**Latest observed main CI:** GitHub Actions run [48855454754](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/48855454754) — completed successfully.  
**Latest staging deployment:** [READY deployment](https://vercel.com/hopetheorybd-2156s-projects/shonchoy-staging/6A24t6jKSvhDZJqLsysKEUSCVz38) from the exact main SHA above.  
**Release posture:** pre-pilot; synthetic data only. This document does not authorize production release or merchant onboarding.

This is a point-in-time execution record. CI results below are tied to exact SHAs. A green old PR head does not mean that branch is current with `main`, and a green main CI run or READY deployment does not prove application health, hosted staging acceptance, or production readiness.

## Verified repository state

- PR #95, deterministic test-clock support for the report rate-limit integration test, is merged. Merge commit: `12e735245d05ccd89a97196ebc6d1f22887b93d4`.
- The post-merge Engineering checks on that exact main SHA completed with conclusion `success` (run 48855454754).
- Canonical main remains the authority. Do not merge the friend's fork wholesale or replace current financial code with fork implementations.
- Firebase remains the selected backend. No production Firebase rules, indexes, TTL, secrets, data, or deployment target were changed in this execution.

## Open engineering work

| Priority | Work | Current evidence | Required next action |
|---|---|---|---|
| P0 | Invoice and credit-note sequence reconciliation — [PR #86](https://github.com/FahadIbrahim93/Shonchoy/pull/86) | Head `6304df566df00b236c61e325f44b8aa26833c054`; Engineering checks succeeded on that head. PR base remains `a448e3d`, behind current main. GitHub reports mergeable, but that does not remove the freshness gate. | Refresh against current main, review allocator transaction/concurrency behavior and generated bundle parity, rerun all required CI, then obtain separate merge approval. |
| P0 — BLOCKED | Backup restore integrity — [PR #88](https://github.com/FahadIbrahim93/Shonchoy/pull/88) | Head `02f43e4488fbcb120e459c432c4f2ffad2c6b7c0`; its recorded Engineering checks succeeded. Independent review found a legacy compatibility defect (see below). PR base remains behind current main. | Correct the legacy paid-invoice fallback, add the required regression cases, prove invalid backups perform zero writes, refresh against current main, rerun restore/emulator and generated-bundle parity. Do not merge in current form. |
| P0 | Persisted invoice/inventory validation — [PR #91](https://github.com/FahadIbrahim93/Shonchoy/pull/91) | Head `78ea899a38ee9cd662badc2837697feb1e4283a7`; Engineering checks succeeded on that head. PR base remains behind current main. | Refresh against current main; review overlap with #86/#88 and current ledger behavior; rerun all required CI and generated API bundle parity; obtain separate merge approval. |
| High | Independent-client shared rate-limit proof — [PR #89](https://github.com/FahadIbrahim93/Shonchoy/pull/89) | Head `b2e5f989d8bd9ba0b9a98a1bbf406746dc2f5e91`; Engineering checks succeeded on that head. PR base remains behind current main. | Refresh, rerun emulator/CI, review the two-client proof, then merge only after separate approval. Keep issue #29 open until post-merge proof is verified. |
| P1 | Engineering/risk documentation — [PR #93](https://github.com/FahadIbrahim93/Shonchoy/pull/93) | Snapshot predates the current main SHA and contains stale PR #95 status. Replacement documentation is in [PR #96](https://github.com/FahadIbrahim93/Shonchoy/pull/96). | Review #96 and close #93 as superseded after replacement is accepted. |

### Blocking finding in PR #88

In `validateBackupIntegrity`, when an invoice has no `amountPaid`, the current implementation derives collected money only from completed payment documents. It then requires the legacy `paid` flag to equal whether the derived collected amount equals the invoice total. A historical paid invoice created before server-owned payment documents can therefore be rejected even though its legacy `paid: true` state represents full settlement.

Required compatibility rule: use the legacy paid-flag fallback only when both `amountPaid` and payment history are absent. If payment history exists, reconcile completed receipts and reject contradictory or partial histories. Add tests for (1) legacy paid invoice without payment docs, (2) legacy unpaid invoice without payment docs, (3) partial receipt history, and (4) completed receipt history. Keep all validation before the first Firestore write and assert the destination remains unchanged on rejection. This finding was posted on PR #88.

## Staging and release gates

- Repository `package.json` declares Node `24.x`. I updated the protected `shonchoy-staging` Vercel project from Node `26.x` to `24.x`; the setting was re-read and verified.
- I created a staging-target deployment from canonical `main` SHA `12e735245d05ccd89a97196ebc6d1f22887b93d4`. Vercel deployment `dpl_6A24t6jKSvhDZJqLsysKEUSCVz38` reached **READY**. Build logs show Vite build and Vercel API bundle completed. SSO protection remains enabled.
- **Application smoke and Gate 5 remain unverified.** The staging deployment is SSO-protected. I did not bypass SSO or create a share token. An authorized session is required to verify sign-in, owner A/B isolation, sales, payments, stock, cancellation/credit notes, backup/restore, server-down recovery, and rollback on synthetic data.
- Real shop-owner acceptance remains an owner-arranged gate. Do not claim merchant acceptance without an actual consenting shop owner and recorded feedback.
- Physical printer output, Bangla glyphs, feed/cut behavior, and device-specific browser printing remain unverified.

## Fork integration policy

The `SmokyTaz/Shonchoy` fork remains a source of candidate ideas, not an integration branch. Port capabilities selectively only after canonical financial correctness and security gates pass. Keep billing behind explicit pricing/trial/refund policy approval; keep staff roles behind cross-instance revocation tests; keep offline sales behind data-retention, shared-device, idempotency, and conflict-recovery tests; keep consent copy behind legal review. Do not import the fork's older financial sale path or rate limiter.

## Execution order

1. Fix and verify P0 financial PRs (#86, #88, #91) on current main.
2. Verify independent-client rate limiting (#89).
3. Reconcile generated API bundles and rerun the complete CI matrix on exact fresh heads.
4. Perform protected staging smoke and Gate 5 rehearsal with synthetic data.
5. Complete the shop-owner acceptance session and device/browser acceptance.
6. Complete final security, recovery, monitoring, rollback, and onboarding review.
7. Obtain explicit release approval before production deployment or production Firebase changes.

## Approval and safety boundaries

- No merge of #86, #88, #89, or #91 is authorized by this status note.
- No production deployment, production Firebase change, production data migration, secret rotation, billing activation, or real-merchant onboarding is authorized.
- Never put credentials, tokens, service-account keys, customer records, or secret values in repository documentation.
- Report every status as **verified**, **unverified**, **blocked**, or **completed** with the exact SHA/environment and evidence.
