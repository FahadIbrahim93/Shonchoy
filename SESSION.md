# Invoice payments and concurrent stock sales

Local branch `fix/payment-and-stock` uses the isolated checkout of `https://github.com/FahadIbrahim93/Shonchoy.git`. Base main SHA is `fab9384931a14947c861bcd6dd123472209a3ea9`. Final tested code SHA is `740b2eb758c923cb783ffff8e73e4ba8aef12685`. This session note follows the code commit.

## Starting state

Checked `git remote -v`, `git branch -av`, `git worktree list`, `git status --short`, `git log --all --oneline` and the public open PR list. Main was clean. The historical cursor branches predate the Firebase persistence code. The only open PR was #3, a documentation change. Neither AGENTS.md nor SESSION.md was present.

## Regression evidence

Ran `node --test tests/store.test.mjs` against disposable synthetic records before each fix.

- The payment test first failed at the invoice status assertion with `true !== false` after submitting BDT 400 against BDT 1,000. Payment commit `2fd749019db66660d0a5546ecd3a2eea77ece5c2` passed that regression. The test submits concurrent copies of the first payment and repeats it again after settlement.
- After adding the stock test, two sales fulfilled where one was expected (`2 !== 1`). With stock commit `d5bd2cbb12fbd9e39081da83890380a7b9c744c4`, both tests passed. The stock fixture includes immediate payment so the losing sale also exercises customer and receipt rollback.
- Final code binds each owner-scoped retry key to the new receipt and uses installment balances in the reporting paths. No migration ran. Legacy invoices retain their recorded status and existing receipts. The existing form permits an amount above the balance. No new overpayment restriction or historical correction was introduced.

## Browser and Firestore

Tested the real App, modals, Firestore SDK, snapshot listeners and repository rules in Chromium with two independent browser contexts. A test-only build substituted a synthetic signed-in user and the loopback Firestore connection. Used Firestore emulator v1.19.8, synthetic merchant and a five-unit item at BDT 250. No hosted services or live records were needed.

- Two New Invoice forms each submitted four units. One saved. The other displayed “Insufficient stock for Fixture widget (available: 1).”
- On the saved invoice, Record Payment submitted FIRST for BDT 400, replayed FIRST for BDT 400, then submitted SECOND for BDT 600. Invoice detail showed BDT 600, 600 and 0 due. Overview showed BDT 400, 400 and 1,000 collected. Customer unpaid balance matched invoice detail at each stage. Payments contained one, one and two rows respectively.
- A final loopback REST read found one inventory record at quantity one, one customer, one paid invoice with amountPaid 1000, and exactly two payment rows with amounts 400 and 600.

The browser harness, seed, final output, build log and baseline/final type-check output are saved in `/workspace/scratch/shonchoy-verification/`. Commands used for the final browser run, from the repository with those harness files copied to /tmp, were:

```sh
java -jar /tmp/shon-firestore.jar --host 127.0.0.1 --port 8713 --rules firestore.rules --project_id demo-shonchoy
# In a second shell, with a fresh emulator:
mkdir -p /tmp/shon-ui
cp /workspace/scratch/shonchoy-verification/index.html /tmp/shon-ui/
node /tmp/shon-browser.cjs
python /tmp/shon-seed.py
python -m http.server 8712 --bind 127.0.0.1 -d /tmp/shon-ui
# In a third shell:
python -u /tmp/shon-flow.py
```

## Build and remaining checks

`npm ci --cache /tmp/shon-npm` failed because main's npm lockfile lacks declared dependencies. Used `npm install --package-lock=false --cache /tmp/shon-npm --no-audit --no-fund` without changing either lockfile. `npm run build`, `npm run lint:rules`, `node --test tests/store.test.mjs` and `git diff --check` passed. `npm run lint` still reports the same six TypeScript diagnostics seen in a detached checkout of base main with the same dependencies: three in WorkspaceView and three in workspaceApi. Hosted auth, hosted integrations and deployment were outside this local verification. Existing discrepant historical receipts would need a separate decision before repair.

## Google Workspace connection follow-up

On local branch `fix/google-workspace-connection`, ordinary Google login now requests identity access and Workspace Connect requests the configured scopes for the current Firebase user. Switching accounts invalidates cached access, including a switch during the consent popup. README documents the matching Firebase and Google Cloud settings. Ran `node --test tests/*.test.mjs` with a disposable Google provider and `npm run build`. Hosted console state and real Google consent/API calls remain unverified under the local-only scope.
