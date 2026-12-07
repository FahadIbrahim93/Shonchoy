# Shonchoy pilot readiness

**Decision: synthetic records only.** One owner, one shop, one stock pool. Verified source and test results are not deployment approval.

## Evidence snapshot

5 December 2026, Asia/Dhaka.

Product baseline: [`d4503d1`](https://github.com/FahadIbrahim93/Shonchoy/commit/d4503d198b696b01bcd95393b3567084bc7298dc), including [Quick Sale #21](https://github.com/FahadIbrahim93/Shonchoy/pull/21), [day-end #16](https://github.com/FahadIbrahim93/Shonchoy/pull/16), [stock and recovery gates #13](https://github.com/FahadIbrahim93/Shonchoy/pull/13), and [mobile/accessibility fixes #22](https://github.com/FahadIbrahim93/Shonchoy/pull/22). The [exact post-merge CI run](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47523832126) passed. Check the active branch again before relying on this snapshot. The snapshot predates the staging guard ([#25](https://github.com/FahadIbrahim93/Shonchoy/pull/25), `cdac3be`), which changes no product behavior and adds no hosted evidence; the gates below are unchanged by it. **Gate 5 (hosted rehearsal) is still unverified.**

| Gate | Evidence | Still open |
| --- | --- | --- |
| Install, build, runtime | Clean install, type and rules checks, 32 unit tests, Vite build, and local Express smoke on exact post-merge CI. | No hosted runtime or authenticated end-to-end proof. |
| Stock and payments | Six fresh-process Firestore suites (14 integration cases). Two sessions attempting the same limited stock produce one sale; partial payment and retry reconcile. [CI isolation and earlier failure analysis](https://github.com/FahadIbrahim93/Shonchoy/pull/13). | The emulator transport issue was contained by process isolation; its root cause was not established. |
| Fresh shop and data ownership | Synthetic owner fixtures cover clean start and ledger isolation. | Real Google identity and file boundaries with two authorized staging accounts are unverified. |
| Recovery and day-end | Local backup/restore and duplicate-safe replay passed. A synthetic 320px Chromium checkout showed one ৳126 receipt and the same sales/collection total in the day-end report. | No hosted Drive-to-Firestore restore. No Safari, full accessibility, or real-device performance sign-off. |
| Hosted pilot | **Blocked.** No verified production destination. The existing Vercel staging project has no deployment. The fail-closed staging guard is on `main` ([#25](https://github.com/FahadIbrahim93/Shonchoy/pull/25), merged as [`cdac3be`](https://github.com/FahadIbrahim93/Shonchoy/commit/cdac3bea6e0a93f1083fd321903b482db33be50a); [post-merge CI](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47554307431) passed), but it has been tested only locally with synthetic values. A dedicated staging Firebase project has been created (Dec 6) but is not yet configured; no staging env vars or deployment exist. [Workspace #15](https://github.com/FahadIbrahim93/Shonchoy/pull/15) is the unused Workspace-narrowing draft and stays unmerged. | Identify the host; rehearse exact candidate on protected isolated Firebase with approved test users; prove Google sign-in and recovery before using real data. |

**7 December 2026, Asia/Dhaka: ledger B-1 and B-2, pending merge.** [B-1 #35](https://github.com/FahadIbrahim93/Shonchoy/pull/35) at [`fb9108c`](https://github.com/FahadIbrahim93/Shonchoy/commit/fb9108c5aa831fe84d6fc23138ab210e61cc7df4) ([exact-head CI](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47719271277) passed) and the stacked [B-2 #39](https://github.com/FahadIbrahim93/Shonchoy/pull/39) at [`ad60528`](https://github.com/FahadIbrahim93/Shonchoy/commit/ad605289877298551d09cd59e3f79577d3b7ce02) ([exact-head CI](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47725373499) passed; PM Checkpoint 2 reproduced 111 unit tests, 12 emulator files / 61 cases and the real-token test) are open and **not merged**. They move every ledger write to the server and lock browser ledger writes. Local and CI evidence only: **nothing is deployed and gate 5 is unchanged.** Update this line with the merge commits and post-merge CI when they land.

## Decision log

- Keep Firebase; a database migration is out of scope. Do not change production rules, indexes, or configuration to make tests pass.
- Google sign-in is already separate from the optional Workspace connection on `main`, but that connection still requests six scopes. The narrower Drive/Sheets-only change in draft #15 is **not** part of `main`, is currently unused, and stays unmerged. The isolated hosted-staging guard that used to be bundled with it landed separately as #25.
- Keep Workspace connections and the AI advisor unused for the initial synthetic session unless separately authorized and verified. Do not promise live recovery until the hosted test passes.
- The older [invoice browser PR #11](https://github.com/FahadIbrahim93/Shonchoy/pull/11) is historical evidence on `f45601f`: two form submissions got consecutive invoice numbers; a duplicate submission produced one invoice. Current repeatable coverage is `tests/invoice-form-sequence.integration.mjs` and the exact current CI above. No historical browser result is used as hosted sign-off.

[Historical evidence through 5 Dec](archive/PILOT_EVIDENCE_2026-12-05.md) preserves old revisions and observations, including the pre-day-end failures. For the next run, use the [hosted release runbook](HOSTED_RELEASE.md). Record local, CI, and hosted results separately, each with an exact SHA and links.
