# Shonchoy operator guide

Use only a disposable shop and made-up records until [the hosted pilot gate](PILOT_READINESS.md) passes. These workflows describe `main`, not a live service.

## 1. Start a test shop

Sign in to the test environment approved for the pilot. Complete the business profile. A fresh shop has no invoices, stock, customers, or dues. In **Inventory → Add Item**, add a sample product with a name, SKU, price, starting quantity, and low-stock threshold.

## 2. Choose the right sale

- **Walk-in cash:** **Overview → Quick Sale** (সারসংক্ষেপ → দ্রুত বিক্রি). Search by product name or SKU, add quantities, check the total and VAT, confirm that cash matches, and save. Check the receipt and the updated stock. You do not need the buyer’s contact details.
- **Named buyer, digital payment, or credit:** Use **Invoices → New Invoice**. Use **Payments → Record Payment** for money received later. Shonchoy records the transaction; it does not charge a card, wallet, or bank account.
- **If cash checkout is not confirmed:** Keep that dialog open and retry the same sale if offered. Do not start a replacement sale before checking the invoice list; the original request may already have committed. If the price or stock changes, review the corrected quote with the buyer before taking money.

## 3. Close the day

Open **Payments → Day-end report** (পেমেন্ট → দিনের হিসাব). Select the date in Bangladesh time and compare cash with the drawer, and bKash/Nagad with their statements.

| Label | What it means |
| --- | --- |
| Gross sales | Invoices issued during that Bangladesh calendar day, including unpaid sales. |
| Collected | Verified completed receipts recorded that day. A payment on an older invoice goes here, not into today’s sales. Pending, failed, and unclassified receipts are excluded. |
| Remaining | What is still unpaid now on invoices issued that day. If viewing an older date, this is not a snapshot of what was due at the end of that date. |

Download the CSV if needed. Example: when a ৳1,000 sale receives ৳400 today, the report shows ৳1,000 in sales, ৳400 collected and ৳600 remaining, assuming no other activity.

## 4. Back up the test ledger

Use **Business & Account → Export Backup** (ব্যবসা ও অ্যাকাউন্ট) for the ledger JSON. A CSV is a report, not a full backup. Keep exports private: they may include customer details. If the app warns that some payments need review, keep the JSON for review but do not rely on it for full restore.

Hosted Drive restore is not cleared for shop use. Follow the [protected restore rehearsal](HOSTED_RELEASE.md) rather than trying it against an active shop.
