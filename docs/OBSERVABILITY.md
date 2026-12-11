# Observability: errors, logs and uptime

How Shonchoy tells you something is wrong in production, and what to do about it.

## What is in place

| Signal | Where it comes from | Where it goes |
| --- | --- | --- |
| Server errors (unexpected 500s, failed restores, crashed promises) | `server/observability.ts` | Function logs as JSON (`type: shonchoy.error`), plus Sentry when `SENTRY_DSN` is set |
| Browser crashes (React render errors, uncaught errors, unhandled promise rejections) | `services/errorReporting.ts` → `POST /api/v1/client-errors` | Same as server errors, tagged `source: client` |
| Request log | `requestContext()` middleware | One JSON line per `/api` call (`type: shonchoy.http`): method, path without query, status, ms, request id, Firebase uid |
| Ledger log | `server/ledger/log.ts` | One JSON line per ledger call (`type: shonchoy.ledger`) with outcome |
| Rate-limit store outage | `server/app.ts` | Logged on every request, reported at most once a minute per scope |
| Content-policy violations | Browser, via `report-uri` in the CSP header → `POST /api/v1/csp-reports` | One JSON line per violation (`type: shonchoy.csp`): directive, blocked origin (never the full URL), page path. 30 reports per minute per IP |
| Liveness | `GET /api/health` | `{ ok, release }`, no database access |
| Readiness | `GET /api/health/ready` | `{ ok, firestore: "ok" }` after one Firestore read, 503 if the database can't be reached within 3 seconds |
| Uptime | `.github/workflows/uptime.yml` | Checks liveness, readiness and the app shell every 10 minutes; opens a GitHub issue labelled `outage` and closes it on recovery |

Every API response carries an `X-Request-Id` header. Error replies include the same `requestId` in the JSON body, so a shop owner can read it out to support and you can find the exact log line.

## Privacy rules

Reports never contain customer names, phone numbers, amounts, request bodies or tokens.

- Messages and stacks are scrubbed for emails, phone-like numbers (8+ digits), bearer tokens, JWTs and secret-looking query parameters.
- URLs lose their query string and fragment.
- The only user identifier sent is the opaque Firebase uid.
- The browser sends reports only to Shonchoy's own API. It never contacts Sentry directly, so the Content-Security-Policy stays `connect-src 'self'` for reporting.

If you add context to a report, keep to ids and codes. Never add free text a shop owner typed.

## Turning it on

1. **Sentry (free tier is enough for the pilot).** Create a project of type *Node.js*, copy its DSN, and set `SENTRY_DSN` as a server-only environment variable in the Vercel project (Production and Preview). No SDK is installed; the server posts to Sentry's envelope endpoint. In Sentry, add an alert rule: *a new issue is created* → email and mobile push.
2. **Uptime checks.** In GitHub, set the repository variable `SHONCHOY_UPTIME_BASE_URL` to the live address (for example `https://app.shonchoy.com`). Scheduled workflows run only on the default branch, and GitHub pauses them after 60 days without commits, so also add a free external monitor (UptimeRobot or Better Stack) on `/api/health/ready` every 5 minutes as a second line.
3. **Logs.** Vercel keeps function logs for a short time on lower plans. For the pilot that is enough. For paid launch, add a log drain to Google Cloud Logging or Better Stack so logs are kept 30 days.
4. **Release labels.** Vercel sets `VERCEL_GIT_COMMIT_SHA`, which becomes the release on every report. Override with `SHONCHOY_RELEASE` elsewhere.

## When an alert fires

1. Open the `outage` issue or Sentry alert and note the time and failing check.
2. `/api/health` failing: the function is not starting. Check the latest Vercel deployment's build and function logs; roll back to the previous deployment from the Vercel dashboard if the failure started with a deploy.
3. `/api/health/ready` failing only: Firestore can't be reached. Check the Google Cloud status page and the service account secret. Sales will fail until this is fixed, so tell pilot shops to note sales on paper.
4. A spike of one Sentry issue: find a `requestId` in the event, search the function logs for it, and look at the matching `shonchoy.http` and `shonchoy.ledger` lines.
5. Write a short note in the issue: what broke, when, how many shops were affected, what fixed it. Close it when checks are green.

## Testing

- `tests/observability.test.mjs`: DSN parsing, scrubbing, Sentry envelope format, sampling, delivery failures, request ids, error handler and the client-error intake over real HTTP.
- `tests/client-error-reporting.test.mjs`: browser reporter dedupe, cap and truncation.
- `scripts/smoke-production.mjs` (part of `npm run verify`): health shape, request id header, JSON 404 for unknown API paths, client-error intake.
- `scripts/smoke-staging-preview.mjs`: also asserts `/api/health/ready` returns `firestore: ok` on a hosted deploy.
