# Shonchoy (সঞ্চয়)

A Hope Theory Labs app for small shops that need Bangla and English invoices, stock counts, and a record of what customers still owe.

**Release status: pre-pilot.** Use synthetic data only. A successful frontend build is not proof that the production server starts or that a shop's records are safe to onboard. See [pilot readiness](docs/PILOT_READINESS.md) for evidence and release gates.

## What it does

- Create invoices, preview or export them, and keep a customer ledger.
- Track stock by product and see low-stock alerts.
- Record cash, bKash, and Nagad payments against invoices. Shonchoy records transactions; it does not process or settle payments.
- View sales and dues. Optional Google Workspace integrations cover document, email, spreadsheet and backup workflows. Review their release status before relying on them.

The first pilot is for **one owner, one shop, and one stock pool**. Do not assume cashier roles, independent branches, or automatic sync from an online store. The AI advisor is optional and not required for the core invoicing flow.

The core engineering changes are on `main` in [PR #4](https://github.com/FahadIbrahim93/Shonchoy/pull/4). This is not a hosted release or approval to use live records.

## Local development

See [development and verification](docs/DEVELOPMENT.md) for prerequisites, npm commands, disposable Firebase setup, and known startup blockers. Never point test work at a live shop or use customer records as fixtures.

## Resume pilot work

1. Start on clean `main`. Read [development and verification](docs/DEVELOPMENT.md), then check [open pull requests](https://github.com/FahadIbrahim93/Shonchoy/pulls) for work already assigned. Keep pilot evidence, Google Workspace permissions, the day-end report, and checkout UX in separate changes.
2. Run the local checks against disposable Firebase and synthetic records. Before reviewing a change, record the exact commit, what ran, and what passed. Use the [pilot readiness checklist](docs/PILOT_READINESS.md) for the release gates. A previous pass or a green PR cannot establish that a newer commit passes.
3. Keep local emulator results separate from hosted evidence. Verify Google sign-in and backup recovery in a test environment with disposable accounts and fixtures before using real records. Keep Firebase during pre-pilot development; any hosting or database migration is a separate decision.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a PR. Coding agents should also read [AGENTS.md](AGENTS.md). The repository is the source of truth for engineering changes; track release evidence against the exact revision being reviewed.
