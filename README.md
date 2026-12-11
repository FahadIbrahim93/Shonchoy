# Shonchoy (সঞ্চয়)

Bangla and English billing, stock, and customer dues for small shops. Shonchoy records cash, bKash, and Nagad receipts; it does not move money.

**Status: pre-pilot.** The current canonical `main` head is `6a444620a369f6cf0fdb87ec5e73abb2a70ad18d` (documentation-only merge of PR #96). The application-code baseline remains `12e735245d05ccd89a97196ebc6d1f22887b93d4`; post-merge Engineering checks passed on that exact application SHA. A protected Vercel staging deployment from that application SHA reached READY, but SSO-protected application smoke and Gate 5 acceptance remain unverified. P0 financial work remains open: invoice/credit-note sequence reconciliation (#86), backup restore integrity (#88 — blocked by a legacy paid-invoice compatibility defect), and persisted invoice/inventory validation (#91). Independent-client rate-limit proof (#89) also needs refresh and re-verification. Their prior green checks are tied to older PR heads, not current `main`. No production deployment or production Firebase change is verified. Do not onboard real records. See the [current execution status — 12 Dec](docs/EXECUTION_STATUS_2026-12-12.md) and the [historical execution ledger — 11 Dec](docs/EXECUTION_LEDGER_2026-12-11.md).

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
| Read the current exact-SHA execution status | [Execution status — 12 Dec](docs/EXECUTION_STATUS_2026-12-12.md) |
| Read the historical exact-SHA execution ledger | [Execution ledger — 11 Dec](docs/EXECUTION_LEDGER_2026-12-11.md) |
| Prepare protected staging, verify release, or roll back | [Hosted release runbook](docs/HOSTED_RELEASE.md) |
| Open or review a pull request | [Contributing](CONTRIBUTING.md) and [agent handoff](AGENTS.md) |

Current release decisions belong in the readiness checklist. [Session notes](SESSION.md) and the linked historical evidence record older runs, not current status.
