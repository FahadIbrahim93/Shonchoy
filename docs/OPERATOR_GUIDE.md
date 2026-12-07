# Shonchoy operator guide

Use only a disposable shop and made-up records until [the hosted pilot gate](PILOT_READINESS.md) passes. These workflows describe `main`, not a live service.

## 1. Start a test shop

Sign in to the test environment approved for the pilot. Complete the business profile. A fresh shop has no invoices, stock, customers, or dues. In **Inventory → Add Item**, add a sample product with a name, SKU, price, starting quantity, and low-stock threshold.

## 2. Choose the right sale

- **Walk-in cash:** **Overview → Quick Sale** (সারসংক্ষেপ → দ্রুত বিক্রি). Search by product name or SKU, add quantities, check the total and VAT, confirm that cash matches, and save. Check the receipt and the updated stock. You do not need the buyer’s contact details.
- **Named buyer, digital payment, or credit:** Use **Invoices → New Invoice**. Use **Payments → Record Payment** for money received later. Shonchoy records the transaction; it does not charge a card, wallet, or bank account.
- **If the app says “Not recorded yet. Nothing was saved. Check the connection and press Retry.”** (“এখনও রেকর্ড হয়নি…”): the server did not answer. Keep the dialog open and press **Retry** once the connection is back; Retry resends the same sale, so it is recorded once. There is no background queue. Do not start a replacement sale. If the price or stock changed, review the corrected quote with the buyer before taking money.
- **If the app says to update or reload:** reload the page, then repeat the action. An old open tab can no longer write to the ledger.
- **VAT** is set once in **Business & Account → Default VAT Rate (%)** and applies to every new invoice and Quick Sale. The invoice form shows it read-only.
- **Mistakes:** invoices are never deleted. Use **Invoices → Cancel invoice**: write a reason and, if money was taken, how it was refunded. The app issues a numbered credit note (CN-1001, …) and puts the items back in stock. **A cancel refunds everything collected on that invoice, through one method.** There are no partial refunds and no split refunds. If you really gave money back partly in cash and partly by bKash, pick the method that carried most of it and write the real split in the reason (for example, “returned; ৳300 cash + ৳200 bKash”), and expect the day-end per-method figures to differ by the other part. Products and customers are **archived**, not deleted, so old invoices keep their names. Stock counts are corrected in **Inventory**; each change is recorded as a stock movement.

- **Importing products** (Workspace → import from a sheet or a backup file): up to 100 rows at a time. After the import the app says how many products were added and lists every skipped row with its reason: missing name or SKU, SKU already in Inventory, SKU of an archived product (use a new SKU), SKU repeated in the file, already imported earlier, imported earlier with different values (edit it in Inventory instead), refused values (check name, price and quantity), or over the 100-row limit (import the rest separately). An import never changes a product that already exists.

## 3. Close the day

Open **Payments → Day-end report** (পেমেন্ট → দিনের হিসাব). Select the date in Bangladesh time and compare cash with the drawer, and bKash/Nagad with their statements.

| Label | What it means |
| --- | --- |
| Gross sales | Invoices issued during that Bangladesh calendar day, including unpaid sales. |
| Collected | Verified completed receipts recorded that day. A payment on an older invoice goes here, not into today’s sales. Pending, failed, and unclassified receipts are excluded. |
| Remaining | What is still unpaid now on invoices issued that day. If viewing an older date, this is not a snapshot of what was due at the end of that date. |

A cancelled invoice stays in that day's gross sales; its credit note is a separate minus line on the day it is issued, with the refund by method. Net sales are gross sales minus credit notes, and cash expected in the drawer is cash collected minus cash refunded. The Payments screen's **All-time collections** use the same rule: collected before refunds, refunded, and net (kept), per method. Download the CSV if needed. Example: when a ৳1,000 sale receives ৳400 today, the report shows ৳1,000 in sales, ৳400 collected and ৳600 remaining, assuming no other activity.

## 4. Back up the test ledger

Use **Business & Account → Export Backup** (ব্যবসা ও অ্যাকাউন্ট) for the ledger JSON. A CSV is a report, not a full backup. Keep exports private: they may include customer details. If the app warns that some payments need review, keep the JSON for review but do not rely on it for full restore.

Hosted Drive restore is not cleared for shop use. Follow the [protected restore rehearsal](HOSTED_RELEASE.md) rather than trying it against an active shop.

## 5. If the server is down

- **Keep selling on paper.** Write each sale (items, amount, method, time) and enter it in the app when it is back. Nothing is queued in the browser, so nothing is sent later by itself.
- **Check** `/api/health` on the app's address; it answers `{"ok":true}` when the server is up.
- **Roll back** a bad release with Vercel's instant rollback to the previous deployment (the operator with Vercel access does this). Firestore rules and the server move **together**: never roll back one without the other. If any invoice was cancelled on the server since that release, export a backup and run the read-only check on it offline, `node scripts/check-invariants.ts --file=<backup.json>` (no Firebase access needed), then write a reconcile note; older code shows a cancelled invoice as an open due. Run the check again on a fresh backup after the rollback: a credit note whose invoice was deleted by old code shows up as `credit-note-orphaned`.
