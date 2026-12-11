# Receipts

Every invoice can be printed as a receipt or shared on WhatsApp from its detail screen (open an invoice, or save a quick sale).

## Printing

Pick the paper once with the menu next to **Print**. The choice is kept on that device (`shonchoy_receipt_paper_v1` in the browser's storage), so a counter with a roll printer and an office with an A4 printer can each keep their own.

| Paper | What prints | Printable width |
| --- | --- | --- |
| 58 mm roll (default) | Receipt only | 48 mm |
| 80 mm roll | Receipt only | 72 mm |
| A4 page | The full invoice sheet, as before | page margins 14 mm |

The receipt shows the shop name, address, phone and BIN/TIN (when set), invoice number, date and time in Dhaka, customer, the cashier's name when a cashier made the sale, each line with quantity, price and line total, the total, the amount paid, any amount still due, how it was paid, the shop's bKash/Nagad numbers when something is still due, the invoice footer note and a thank-you line. Tax lines appear only when tax was charged. A cancelled invoice is marked CANCELLED and shows no paid or due amounts. Labels follow the app language (Bangla or English); amounts use Latin digits so they read the same on every printer.

### Setting up a roll printer

- Install the printer's driver on the computer or phone, and set its paper to 58 mm or 80 mm in the system printer settings.
- In the browser's print dialog the first time: choose the printer, set margins to "None" or "Default", and turn off "Headers and footers". Chrome and Edge remember this.
- Bluetooth printers on Android work through the printer maker's print service app (for example "RawBT" or the maker's own); the app prints to it like any other printer.

### How it works

`printThermalReceipt` (`services/receiptPrint.ts`) adds a page-size rule for the roll and a `printing-receipt` class to the page for the length of one print. The print CSS in `index.css` then hides everything except the receipt (`components/invoices/ReceiptPrint.tsx`), so the printer feeds no blank paper. Both are removed when printing ends (`afterprint`, with a 60-second safety net). A4 printing clears them first and is otherwise unchanged.

## WhatsApp

**WhatsApp** opens WhatsApp (the app on a phone, WhatsApp Web on a computer) with the receipt typed in as a message. If the customer has a Bangladesh mobile number on the invoice, that chat opens directly; otherwise WhatsApp asks who to send it to. Nothing is sent until the person presses send in WhatsApp. Shonchoy does not use the WhatsApp Business API and sends nothing itself.

The text and the link come from `receiptText` and `whatsappLink` in `domain/receipt.ts`.
