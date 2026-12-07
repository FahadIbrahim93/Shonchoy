# Shonchoy pilot readiness

**Decision: synthetic records only.** One owner, one shop, one stock pool. Verified source and test results are not deployment approval.

## Evidence snapshot

7 December 2026, Asia/Dhaka (evening).

Product tip: [`cd1bbef`](https://github.com/FahadIbrahim93/Shonchoy/commit/cd1bbef) — server ledger B-1/B-2, rules lockdown in repo, credit-note cancel, N1/N2/N3/B5/B10, follow-ups #42. Post-merge CI [47876190223](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47876190223) passed. Local `npm test` **76/76** on that SHA. Engineering scorecard re-score ~**7.4/10** ([SCORECARD_TO_NINE.md](SCORECARD_TO_NINE.md)); session critique [SESSION_EVAL_2026-12-07.md](SESSION_EVAL_2026-12-07.md). **Gate 5 (hosted rehearsal) is still unverified. Repo rules are not a hosted rules deploy.**

| Gate | Evidence | Still open |
| --- | --- | --- |
| Install, build, runtime | Exact tip CI green; local **76** unit tests; typecheck/rules lint/build/smoke via Engineering checks. Entry JS gzip ≈133 kB after N2. | No hosted runtime or authenticated end-to-end proof (C0/C3). |
| Stock and payments | Server ledger paths + rules-deny / money-guards / server-ledger / rate-limit suites in `test:emulator` (10 files) and Auth-emulator script. Cancel = credit note + restock on `main`. | Re-paste a full fresh-emulator log for this tip under B9. Hosted rules still pre-deploy. |
| Fresh shop and data ownership | Synthetic owner fixtures; Admin-repointed emulator harness for ledger. | Real Google identity and file boundaries with two authorized staging accounts are unverified. |
| Recovery and day-end | Export/restore v2 and day-end credit-note lines on `main`; operator guide cancel/server-down/TTL (B10). | No hosted Drive-to-Firestore restore. No Safari, full accessibility, or real-device performance sign-off. |
| Hosted pilot | **Blocked.** Vercel `shonchoy-staging` has no deployment. Staging Firebase project created but not configured. B5 fail-closed prod Admin loader is **code-only** until env is set. [Workspace #15](https://github.com/FahadIbrahim93/Shonchoy/pull/15) unused draft. | C0 preview; C1 rules/indexes; Gate 5 with approved test users before any real data. |

### Earlier snapshot (5 December 2026) — historical

Product baseline then: [`d4503d1`](https://github.com/FahadIbrahim93/Shonchoy/commit/d4503d198b696b01bcd95393b3567084bc7298dc). [Post-merge CI](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/47523832126) passed. That tip cited **32** unit tests (stale vs later counts). Prefer the 7 December tip above for current claims.

## Decision log

- Keep Firebase; a database migration is out of scope. Do not change production rules, indexes, or configuration to make tests pass.
- Google sign-in is already separate from the optional Workspace connection on `main`, but that connection still requests six scopes. The narrower Drive/Sheets-only change in draft #15 is **not** part of `main`, is currently unused, and stays unmerged. The isolated hosted-staging guard that used to be bundled with it landed separately as #25.
- Keep Workspace connections and the AI advisor unused for the initial synthetic session unless separately authorized and verified. Do not promise live recovery until the hosted test passes.
- The older [invoice browser PR #11](https://github.com/FahadIbrahim93/Shonchoy/pull/11) is historical evidence on `f45601f`: two form submissions got consecutive invoice numbers; a duplicate submission produced one invoice. Current repeatable coverage is `tests/invoice-form-sequence.integration.mjs` and the exact current CI above. No historical browser result is used as hosted sign-off.

[Historical evidence through 5 Dec](archive/PILOT_EVIDENCE_2026-12-05.md) preserves old revisions and observations, including the pre-day-end failures. For the next run, use the [hosted release runbook](HOSTED_RELEASE.md). Record local, CI, and hosted results separately, each with an exact SHA and links.
