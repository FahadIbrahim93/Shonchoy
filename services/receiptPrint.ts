/**
 * Printing a thermal receipt (components/invoices/ReceiptPrint.tsx) without
 * disturbing A4 printing: the roll's page size and the print-only class exist
 * only for the length of one print.
 */
const PAGE_STYLE_ID = 'shonchoy-receipt-page';

/** Undo printThermalReceipt, e.g. before printing the A4 sheet. */
export function clearReceiptPrint(doc: Document = document): void {
  doc.documentElement.classList.remove('printing-receipt');
  doc.getElementById(PAGE_STYLE_ID)?.remove();
}

/**
 * Prints the mounted ReceiptPrint on thermal paper. The page size is set only
 * for this print and removed afterwards, so A4 printing is untouched.
 */
export function printThermalReceipt(
  paper: '58' | '80',
  win: Pick<Window, 'document' | 'print' | 'addEventListener' | 'removeEventListener' | 'setTimeout'> = window
): void {
  const doc = win.document;
  clearReceiptPrint(doc);
  const style = doc.createElement('style');
  style.id = PAGE_STYLE_ID;
  style.textContent = `@page { size: ${paper}mm auto; margin: 2mm ${paper === '58' ? 3 : 4}mm; }`;
  doc.head.appendChild(style);
  doc.documentElement.classList.add('printing-receipt');
  const cleanup = () => {
    clearReceiptPrint(doc);
    win.removeEventListener('afterprint', cleanup);
  };
  win.addEventListener('afterprint', cleanup);
  // A safety net for browsers that never fire afterprint; long enough for a slow print preview.
  win.setTimeout(cleanup, 60_000);
  win.print();
}
