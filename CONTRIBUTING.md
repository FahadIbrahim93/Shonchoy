# Contributing to Shonchoy

## Before changing code

1. Read [pilot readiness](docs/PILOT_READINESS.md) and check existing PRs and issues. Pick one outcome and write a short plan with acceptance criteria. Avoid duplicating changes already in progress.
2. Work on a scoped branch from current `main`. Ask before changing billing policy, migrating or rewriting history, or changing hosted data and settings.
3. Use synthetic fixtures or emulators. Never commit keys, OAuth tokens, credentials, merchant records, or exported books.

## Pull requests

- Keep changes small and reviewable. Separate release plumbing from product behavior when practical.
- Write a regression test for changes to payments, stock, permissions or recovery. Record what failed beforehand and what passes afterward, including commands, revision and any test gaps.
- Review the affected workflow in the browser and report what ran locally versus in hosted CI. Expected checks are defined in [development and verification](docs/DEVELOPMENT.md); do not say CI passed until a run exists for that revision.
- In the PR, state the user impact, scope, verification, rollout risks, and rollback. Keep an app fix separate from a documentation-only claim.
- Import external exports on a branch, review the diff, and use a PR. Do not overwrite or force-push `main`, bypass checks, or bundle a deployment into a documentation change.

If you find a suspected exposure, contact the maintainer through a private channel. Do not put sensitive records, production configuration, or reproduction material in a public issue.
