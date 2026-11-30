# Main is protected — 2026-11-30

`main` fast-forwarded from `95c3912` to `e7a612c4aa86007b477b72489259df0492e35eaf`. That commit is the merge of pull request #1, so the default branch now contains the README, `AGENTS.md`, `docs/READINESS_RUBRIC.md`, and `.github/workflows/ci.yml`.

GitHub Actions run [46529638660](https://github.com/FahadIbrahim93/Shonchoy/actions/runs/46529638660) on that commit completed with `conclusion: success`. The event was `push` and the head branch was `main`.

After that run, branch protection was enabled. A following `GET /repos/FahadIbrahim93/Shonchoy/branches/main` returned:

```text
"protected": true
"protection": {
  "enabled": true,
  "required_status_checks": {
    "enforcement_level": "non_admins",
    "contexts": ["ci"],
    "checks": [{ "context": "ci", "app_id": 15368 }]
  }
}
```

The protection update also records `required_pull_request_reviews.required_approving_review_count` as 0, `dismiss_stale_reviews` true, `allow_force_pushes` false, and `allow_deletions` false. Administrators are not forced through the rule (`enforce_admins` is false).

This is the read that moves Team Readiness to 8.
