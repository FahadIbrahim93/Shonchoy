# Contributing to Shonchoy

## Scope and ownership

- Read [pilot readiness](docs/PILOT_READINESS.md) and check [open pull requests](https://github.com/FahadIbrahim93/Shonchoy/pulls) and issues before starting. Work from current `main` on one focused branch, or name the exact upstream branch and SHA if the work must be stacked. Coordinate touching the same files with the contributor already working on them.
- The implementer owns the scope, regression test, and exact-revision evidence. The reviewer checks the diff, evidence, and remaining risk; passing CI alone does not authorize a merge. The maintainer decides when a reviewed PR can merge and separately authorizes any staging or production change.
- Never commit credentials, OAuth tokens, real merchant records, or exported books. Use disposable projects and synthetic fixtures. Leave billing, migration, hosted settings, and branch-protection changes outside ordinary PRs.

## Verification gate

1. Use Node.js 24 and Java 21 to match [Engineering checks](.github/workflows/engineering.yml). Run `npm ci` and `npm run verify` for type checks, rules lint, unit tests, the build, and production startup smoke. The workflow also scans the full git history with a pinned gitleaks binary; fix a finding, and only add it to [`.gitleaks.toml`](.gitleaks.toml) after an audit with the reason recorded, since history cannot be rewritten here.
2. For CI-equivalent integration checks, use the loopback Firestore emulator and the version and SHA-256 checksum pinned in the workflow. With the verified jar and a new output directory, run:

   ```sh
   FIRESTORE_EMULATOR_HOST=127.0.0.1:8713 bash scripts/test-firestore-ci.sh /path/to/verified-emulator.jar /path/to/test-logs
   ```

   The runner executes every entry in `npm run test:emulator` against a fresh emulator per file. Concurrent sessions inside a test still run concurrently. A quick run against one persistent emulator can aid debugging but is not equivalent. See [development and verification](docs/DEVELOPMENT.md) for normal local setup and emulator configuration.
3. For changes to payments, stock, shop boundaries, or recovery, add a regression that exercises the affected invariant. For UI behavior, record the real app route, browser and viewport, and the synthetic fixture; call mocked component and hosted checks what they are. Do not infer hosted Google sign-in or backup recovery from loopback tests.
4. In the PR, state the user impact, exact head SHA, environment, commands or run links, outcomes, gaps, and proposed rollback. Keep evidence tied to the tested revision; verify a new head after it changes. Preserve and explain failures instead of skipping assertions or rerunning until green. Verify the resulting `main` revision separately if merged.

## Merge and release

- Merge only when the exact review revision has green required checks, relevant behavioral evidence, resolved review findings, and maintainer authorization. Keep drafts and unresolved failures on hold. Do not overwrite or force-push `main`, bypass the checks, or weaken rules or tests to unblock a merge.
- A merge is not a release. No hosted deployment, real data, new testers, or write-capable Google integration is authorized by a green PR. Follow the applicable [pilot release gates](docs/PILOT_READINESS.md) and get separate approval for the environment and data affected.
- Report suspected exposures to the maintainer privately. Do not put credentials, production configuration, real records, or repro material that exposes data in a public issue.
