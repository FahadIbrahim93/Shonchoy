# Terms, privacy and owner consent

## What is in place

- **Public pages** `/privacy` and `/terms`, in Bangla and English. The language comes from `?lang=bn|en`, then the language the owner chose in the app, then Bangla. The text lives in `components/legal/legalContent.ts`; both languages must keep the same sections (a unit test checks this).
- **Consent screen.** After Google sign-in and before the shop opens, an owner who has not accepted the current version sees a short summary, links to both documents, an "I have read and agree" box and an Agree button. Nothing about the shop loads until they agree.
- **Server record.** Agreeing calls `POST /api/v1/legal/consent`, which writes `users/{uid}/legalConsents/{LEGAL_VERSION}` with the version, language and server time. The record is written once and never changed; repeating the request returns the first record. Clients cannot read or write these documents (Firestore rules, tested on the emulator). The request must name the current version, so a browser showing old text cannot record acceptance of new text.
- **Server enforcement.** The consent screen is only the first line. Every server write (`/api/v1/ledger/sales`, `payments`, the cancel, stock, item and customer archive routes, and `/api/v1/restore`) is refused with `403 shonchoy/consent-required` until the owner's record for the current version exists, so a request that skips the screen cannot write. The report routes stay open to a signed-in owner. If the consent records cannot be read, writes fail closed with `503 shonchoy/unavailable`. This costs one extra document read per write.
- **Offline.** An acceptance is also remembered on the device, so an owner who already agreed can open the till when the network is down. Someone who has not agreed sees a retry screen.

The legal text was written for the fork it was ported from. Its prices, trial length and contact details are placeholders for this repository until the lawyer review replaces them.

## While the text is a draft

`LEGAL_TEXT_IS_DRAFT` in `domain/legal.ts` is `true`. The pages and the consent screen then show a notice that the text awaits final legal approval and that owners will be asked again.

## When the lawyer approves the text

1. Put the approved wording into `components/legal/legalContent.ts`, in both languages. Fill in the sections the drafts leave open: refunds, retention after an account closes, limits of liability, governing law and disputes.
2. Set `LEGAL_TEXT_IS_DRAFT = false`.
3. Change `LEGAL_VERSION` (for example `2026-12-24`). Every owner is then asked to accept the approved text the next time they open the app.
4. Run `npm run verify` and the emulator suite, then merge and deploy as usual.

Change `LEGAL_VERSION` again for any later change in substance. Fixing a typo does not need a new version.

## Finding an owner's acceptance

In the Firebase console, open `users/{uid}/legalConsents`. Each document id is a version; `acceptedAt` is the server time and `locale` is the language the owner read.
