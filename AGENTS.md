# Shonchoy repository instructions

1. Read [CONTRIBUTING.md](CONTRIBUTING.md) and [pilot readiness](docs/PILOT_READINESS.md). Read the current branch's `SESSION.md` if present; use it for handoff and evidence, not as proof of current release status.
2. Check the worktree, current `main`, and related PRs before editing. State the scope and acceptance checks. Work on a focused branch and keep changes belonging to other contributors intact. For a stacked change, identify its base branch and exact base revision.
3. Use synthetic fixtures and loopback Firebase only for routine testing. Do not handle merchant records or secrets, contact customers, or change hosted settings from an engineering task.
4. Follow the [verification gate](CONTRIBUTING.md#verification-gate). Record the full tested SHA, command or CI run URL, environment, outcome, and unresolved failures. A diagnostic rerun, browser mock, or older green run is not evidence for a new revision.
5. Leave review, merge, hosted verification, and deployment as separate decisions. Never force-push, change repo protections, bypass checks, merge a draft, deploy, or approve real shop data without the relevant explicit authorization.
