# Documentation index

## Current engineering and release controls

- [Pilot readiness](PILOT_READINESS.md) — exact-SHA verification, hosted Gate 5 evidence, and release blockers.
- [Roadmap](ROADMAP.md) — packages, dependencies, and the 1 January 2027 sellable-ready target.
- [Financial risk register](FINANCIAL_RISK_REGISTER.md) — consolidated money, inventory, authorization, and rollout risks.
- [Execution ledger — 11 Dec 2026](EXECUTION_LEDGER_2026-12-11.md) — exact SHAs, PR integration, verified tests, and blocked staging/owner actions.
- [Claude recovery plan](CLAUDE_RECOVERY_PLAN.md) — maps the original recovery phases to canonical work and current blockers.
- [Hosted release runbook](HOSTED_RELEASE.md) — protected preview, release verification, and rollback.
- [Gate 5 checklist](GATE5_CHECKLIST.md) and [Fahad-only checklist](GATE5_FAHAD_CHECKLIST.md) — hosted staging rehearsal steps.

## Audit history

- [Claude financial-risk audit, 5 December 2026](CLAUDE_AUDIT_2026-12-05.md) — historical findings, score, and source limitations.
- [Principal code audit, 6 December 2026](AUDIT_2026-12-06.md) — repository audit at exact revision `b77b022`.
- [Scorecard to nine](SCORECARD_TO_NINE.md) — dimension-by-dimension acceptance criteria and later engineering re-score.
- [Session evaluation, 7 December 2026](SESSION_EVAL_2026-12-07.md) — retrospective on the ledger delivery and evidence quality.

## Product and operations

- [Operator guide](OPERATOR_GUIDE.md) — shop workflows and operator procedures.
- [Development guide](DEVELOPMENT.md) — local setup and verification.
- [Production Firebase notes](PRODUCTION_FIREBASE.md) and [staging Firebase notes](STAGING_FIREBASE.md) — environment boundaries.

## Integration tracking

- [Issue #74 — reviewed fork capability integration](https://github.com/FahadIbrahim93/Shonchoy/issues/74) — selective integration plan, security findings, and PR execution updates.
- [Issue #87 — backup restore integrity](https://github.com/FahadIbrahim93/Shonchoy/issues/87) — validate financial relationships and preserve credit-note lines.
- [PR #75 — Dependabot](https://github.com/FahadIbrahim93/Shonchoy/pull/75), [PR #76 — rate-limit fallback](https://github.com/FahadIbrahim93/Shonchoy/pull/76), [PR #77 — receipts](https://github.com/FahadIbrahim93/Shonchoy/pull/77) are merged. [PR #86 — document counters](https://github.com/FahadIbrahim93/Shonchoy/pull/86) and [PR #88 — restore integrity](https://github.com/FahadIbrahim93/Shonchoy/pull/88) are ready for review. [PR #89 — independent-client rate-limit test](https://github.com/FahadIbrahim93/Shonchoy/pull/89) is ready for review; CI passed.

**Evidence rule:** historical documents retain their original audited revision and date. For current release decisions, prefer the latest exact-SHA evidence in [PILOT_READINESS.md](PILOT_READINESS.md). Never infer hosted or production status from repository code alone.
