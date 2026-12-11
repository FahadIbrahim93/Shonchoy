# Gate 5 — Fahad-only copy-paste checklist

Plain steps for **Fahad**. Agents cannot invent Google accounts, deploy Firebase rules, or declare Gate 5 passed. Synthetic shops only. **No production. No merchant data. No `--prod`.**

**One-sitting pack:** [GATE5_RUN_PACK.md](GATE5_RUN_PACK.md) — ordered C1 → C5, copy-paste commands, fixed test fixture and expected numbers.

Companion detail: [GATE5_CHECKLIST.md](GATE5_CHECKLIST.md) · evidence paste: [PILOT_READINESS.md](PILOT_READINESS.md) · env names: [STAGING_FIREBASE.md](STAGING_FIREBASE.md).

**Use this URL for the browser drill; the rehearsal SHA is `6acf880` (current `main` tip)** — see [GATE5_RUN_PACK.md](GATE5_RUN_PACK.md). Update the URL after the tip redeploy:

| Field | Current agent-verified value (7 Dec 2026 UTC) |
| --- | --- |
| Deploy | `dpl_44giZSihbS8Z82Cw49swGTUpksiL` (preview, not prod) |
| SHA on that deploy (serving, **older than the candidate**) | `c7cda173e3758f359c9c9f9cbc8f681efabec1b2` |
| URL | `https://shonchoy-staging-3d9dfyfqm-hopetheorybd-2156s-projects.vercel.app` |
| **Rehearsal candidate** = `main` tip | `6acf8809122a3fae998b29592f041eb22c1c8667` (#55 docs; includes #48 Bangla) — **redeploy before C3 so the drill runs the tip** |
| Alias | `https://shonchoy-staging.vercel.app` — **still unhealthy (500)**; do **not** use for Gate 5 |

Mark each line **DONE / BLOCKED / FAIL**. Paste outcomes into PILOT_READINESS when finished.

---

## A. Firebase console (staging only) — A4 confirm

Do this in the **isolated staging** Firebase project (not `gen-lang-client-0316658005`).

1. Open Firebase console → select the staging project.
2. **Authentication → Sign-in method → Google → Enable**.
3. **Authentication → Settings → Authorized domains** — add the preview host you will use (at least the deployment host above; add `shonchoy-staging.vercel.app` only after that alias is healthy and intentional).
4. Confirm a **Web app** exists; keep `projectId` / `authDomain` / `apiKey` / `appId` out-of-band (already expected in Vercel Preview env as `SHONCHOY_STAGING_CLIENT_CONFIG`). Never paste service-account JSON into chat, git, or a PR.
5. Result: ☐ DONE / ☐ BLOCKED / ☐ FAIL — notes: ________

---

## B. Rules + indexes + TTL — C1

**Only after you approve the exact project ID.** Production project must not appear in the command.

1. On a clean machine with Firebase CLI logged in as you:

```sh
git fetch origin main
git checkout 6acf8809122a3fae998b29592f041eb22c1c8667   # rehearsal candidate = current main tip
# Replace <STAGING_PROJECT_ID> with the real isolated staging ID (not production):
firebase deploy --only firestore:rules,firestore:indexes --project <STAGING_PROJECT_ID>
```

2. Confirm the CLI summary shows **that staging project only**.
3. Firebase console → Firestore → **Time-to-live (TTL)** → create policy:
   - Collection group: `rateLimits`
   - Field: `expiresAt`
   - Enable TTL
4. Result: ☐ DONE / ☐ BLOCKED / ☐ FAIL — command time (Asia/Dhaka): ________ · SHA: ________

---

## C. Two synthetic Google owners + Vercel access

1. Create or designate **two test Google accounts** (Owner A, Owner B). No real shop data. No Workspace required for launch (leave Workspace unused).
2. Decide how the second person / second account reaches the protected preview:
   - **Option 1:** You run the whole browser drill on your device (already on the Vercel team).
   - **Option 2:** Issue a **protection bypass** for the rehearsal window (value never committed; share out-of-band only).
3. Result: ☐ DONE / ☐ BLOCKED — accounts ready: ☐ A ☐ B · access: ☐ my device ☐ bypass

---

## D. Browser rehearsal — C3 (same tip URL / SHA)

Browser: ________ · Date (Asia/Dhaka): ________ · Who ran: ________

| # | Step (copy in order) | Pass? |
| --- | --- | --- |
| 1 | Open the tip URL. Home loads. Refresh `/invoices` (deep link). | ☐ |
| 2 | Sign in with **Owner A** using **Google identity only** (before any Workspace consent). | ☐ |
| 3 | Complete empty / synthetic shop setup if prompted. Leave Workspace off. | ☐ |
| 4 | **Sign out → sign in Owner B.** Only B’s empty/synthetic shop loads (no stale A data). | ☐ |
| 5 | **Quick Sale:** one synthetic item → one invoice, one completed cash receipt, one stock decrement; Overview / day-end agree. | ☐ |
| 6 | **Partial receipt:** pay part → remaining dues → settle rest. Retry of the same `requestId` exists only in Quick Sale, not Record Payment — mark that part BLOCKED, not PASS ([run pack](GATE5_RUN_PACK.md) §5). | ☐ |
| 7 | **Cancel** one invoice → numbered credit note + restock; day-end shows credit note as minus line on issue day. | ☐ |
| 8 | **Export** ledger (UI works). Restore has **no browser control at `6acf880`** — mark BLOCKED and use the emulator gate-4 evidence for the empty-shop restore, repeat no-op, and refusals ([run pack](GATE5_RUN_PACK.md) §5). | ☐ |
| 9 | **Server-down:** with API unreachable, Quick Sale keeps cart + same `requestId`; banner matches [OPERATOR_GUIDE.md](OPERATOR_GUIDE.md) §2; one retry after restore does not double-sell; paper fallback understood. | ☐ |
| 10 | Confirm CSP is still **report-only** (do not flip to enforce). | ☐ |
| 11 | Name **rollback owner**: ________ · prior Vercel artifact kept: ☐ · remember app rollback ≠ rules/data undo ([OPERATOR_GUIDE.md](OPERATOR_GUIDE.md) §6). | ☐ |

Any miss = **FAIL** or **BLOCKED**, never a silent skip. Fix → new SHA → re-run only affected rows.

---

## E. Sign-off — C5

1. Paste PASS/FAIL/BLOCKED + SHA + URL into [PILOT_READINESS.md](PILOT_READINESS.md) (use [archive/GATE5_EVIDENCE_TEMPLATE.md](archive/GATE5_EVIDENCE_TEMPLATE.md) if needed).
2. Sign-off line (Fahad only):

> Gate 5 hosted rehearsal: **PASS / FAIL / BLOCKED** · SHA ________ · URL ________ · Date ________ Asia/Dhaka · Signed: ________

Agents must not write this line for you.

---

## F. What Hope Theory already finished (do not re-do)

- Packaging trail #50 → #52 → #53; C0 `/api/health` **200** on deploy `dpl_44giZSih…`.
- Unauthenticated smoke: health OK, SPA `#root`, restore/ledger **401**, Express CSP report-only + `X-Frame-Options: DENY` on `/api/health`.
- `npm run smoke:staging` (optional share: `STAGING_VERCEL_SHARE`) for repeat unauthenticated checks after redeploy.
- **Still waiting on you / Hope Theory ops for tip redeploy of `6acf880`** if C3 should include Bangla (#48). Exact redeploy steps: [GATE5_RUN_PACK.md](GATE5_RUN_PACK.md) §3.
