# Shonchoy (সঞ্চয়)

Bangla and English billing, stock, and customer dues for small shops. Shonchoy records cash, bKash, and Nagad receipts; it does not move money.

**Status: pre-pilot.** `main` tip [`cd1bbef`](https://github.com/FahadIbrahim93/Shonchoy/commit/cd1bbef) includes the server ledger, rules lockdown (in repo), credit-note cancel, and scorecard polish; CI is green. No production deployment, hosted rules deploy, or Gate 5 has been verified. Do not onboard real records yet. Sellable-ready target: Hope Theory Labs launch 1 January 2027 — [roadmap](docs/ROADMAP.md), [scorecard ~7.4 @ cd1bbef](docs/SCORECARD_TO_NINE.md), [principal audit @ b77b022](docs/AUDIT_2026-12-06.md) (baseline 5.9), [pilot readiness](docs/PILOT_READINESS.md), [session eval 7 Dec](docs/SESSION_EVAL_2026-12-07.md).

## Available on main

- **Quick Sale:** Product-first, cash-only checkout for a walk-in customer. The app saves an invoice, completed cash receipt, and stock change together. Use **New Invoice** for a named customer, digital payment, or sale on credit.
- **Payments and day-end:** Record installments, then check the day’s gross invoiced sales, completed collections by method, and remaining dues. Older invoices collected today count in today’s collections, not today’s sales. Download the report as CSV.
- **Stock, customers, and recovery:** Maintain products and customer dues, check low stock, and download a ledger JSON backup. Hosted Google Workspace, including Drive restore, is not approved for the pilot.

First pilot: **one owner, one shop, one shared stock pool**. The concurrent sale test protects that stock pool; it does not establish cashier roles, branch support, or offline operation. Firebase stays in place.

## Start here

| If you need to… | Read |
| --- | --- |
| Set up a test shop or run a checkout and close the day | [Operator guide](docs/OPERATOR_GUIDE.md) |
| Install, develop, or reproduce CI locally | [Development](docs/DEVELOPMENT.md) |
| Follow the path to sellable-ready for the 1 Jan 2027 launch | [Roadmap](docs/ROADMAP.md) |
| Raise every audit dimension to ≥ 9/10 before selling | [Scorecard plan](docs/SCORECARD_TO_NINE.md) |
| Read the principal audit of current `main` | [Audit 2026-12-06](docs/AUDIT_2026-12-06.md) |
| See what shipped, what passed, and what still blocks rollout | [Pilot readiness](docs/PILOT_READINESS.md) |
| Prepare protected staging, verify release, or roll back | [Hosted release runbook](docs/HOSTED_RELEASE.md) |
| Open or review a pull request | [Contributing](CONTRIBUTING.md) and [agent handoff](AGENTS.md) |

Current release decisions belong in the readiness checklist. [Session notes](SESSION.md) and the linked historical evidence record older runs, not current status.
