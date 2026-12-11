# Shonchoy (সঞ্চয়)

Bangla and English billing, stock, and customer dues for small shops. Shonchoy records cash, bKash, and Nagad receipts; it does not move money.

**Status: pre-pilot.** Current canonical `main` is [`a9b8dac`](https://github.com/FahadIbrahim93/Shonchoy/commit/a9b8dacd82e1068d3c7d95620d37e8cd4509527e), including the audit/recovery documentation merge (#78); its post-merge Ubuntu/Windows, emulator, E2E, secret-scan, and aggregate checks passed on rerun. PRs #86 (ledger sequence reconciliation) and #88 (backup integrity) are ready for review with all required CI passed. PR #91 adds fail-closed persisted invoice/inventory validation; local verify, Ubuntu/Windows, emulator, E2E, secret scan, and aggregate CI all passed. PR #89 adds independent-client rate-limit proof and has passed required CI. PRs #86, #88, #89, and #91 are behind current main and must be updated/retested before merge; all require separate approval. PR #95 is current with all required CI passed and also requires separate approval. PR #95 addresses a test-only rate-limit window timing flake; all required CI passed, it does not change production policy, and it remains unmerged pending separate approval. No current Gate 5 rehearsal, production deployment, or production Firebase change is verified. The protected staging project is stale relative to current `main`; see [current execution ledger](docs/EXECUTION_LEDGER_2026-12-11.md). Do not onboard real records.

**Audit history:** Claude's 5 December financial-risk assessment and staged recovery direction are preserved in [the historical audit](docs/CLAUDE_AUDIT_2026-12-05.md) and [recovery plan](docs/CLAUDE_RECOVERY_PLAN.md). Current consolidated risks are in the [financial risk register](docs/FINANCIAL_RISK_REGISTER.md). The claimed Claude Phase 0 commit is explicitly marked unverified; it is not represented as merged or present in canonical `main`.

## Available on main

- **Quick Sale:** Product-first, cash-only checkout for a walk-in customer. The app saves an invoice, completed cash receipt, and stock change together. Use **New Invoice** for a named customer, digital payment, or sale on credit.
- **Payments and day-end:** Record installments, then check the day’s gross invoiced sales, completed collections by method, and remaining dues. Older invoices collected today count in today’s collections, not today’s sales. Download the report as CSV.
- **Stock, customers, and recovery:** Maintain products and customer dues, check low stock, and download a ledger JSON backup. Hosted Google Workspace, including Drive restore, is not approved for the pilot.

First pilot: **one owner, one shop, one shared stock pool**. The concurrent sale test protects that stock pool; it does not establish cashier roles, branch support, or offline operation. Firebase stays in place.

## Start here

| If you need to… | Read |
| --- | --- |
| Browse all project documentation | [Documentation index](docs/README.md) |
| Set up a test shop or run a checkout and close the day | [Operator guide](docs/OPERATOR_GUIDE.md) |
| Install, develop, or reproduce CI locally | [Development](docs/DEVELOPMENT.md) |
| Follow the path to sellable-ready for the 1 Jan 2027 launch | [Roadmap](docs/ROADMAP.md) |
| Raise every audit dimension to ≥ 9/10 before selling | [Scorecard plan](docs/SCORECARD_TO_NINE.md) |
| Read Claude's original financial-risk findings | [Claude audit — 5 Dec](docs/CLAUDE_AUDIT_2026-12-05.md) |
| Follow the Claude recovery phases against current work | [Claude recovery plan](docs/CLAUDE_RECOVERY_PLAN.md) |
| Review current money/security blockers | [Financial risk register](docs/FINANCIAL_RISK_REGISTER.md) |
| Read the principal audit of current `main` | [Audit 2026-12-06](docs/AUDIT_2026-12-06.md) |
| See what shipped, what passed, and what still blocks rollout | [Pilot readiness](docs/PILOT_READINESS.md) |
| Read the current exact-SHA execution ledger | [Execution ledger — 11 Dec](docs/EXECUTION_LEDGER_2026-12-11.md) |
| Prepare protected staging, verify release, or roll back | [Hosted release runbook](docs/HOSTED_RELEASE.md) |
| Open or review a pull request | [Contributing](CONTRIBUTING.md) and [agent handoff](AGENTS.md) |

Current release decisions belong in the readiness checklist. [Session notes](SESSION.md) and the linked historical evidence record older runs, not current status.
