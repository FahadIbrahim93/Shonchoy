import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  bdWhatsAppNumber,
  buildReceipt,
  DEFAULT_RECEIPT_PAPER,
  readReceiptPaper,
  RECEIPT_PAPER_KEY,
  receiptDate,
  receiptMoney,
  receiptText,
  saveReceiptPaper,
  whatsappLink,
} from '../domain/receipt.ts';
import { clearReceiptPrint, printThermalReceipt } from '../services/receiptPrint.ts';

const profile = {
  businessName: '  Karim Store ',
  businessAddress: 'Mirpur 10, Dhaka',
  businessPhone: '01711000000',
  binOrTin: '',
  bkashNumber: '01811000000',
  nagadNumber: '',
  invoiceFooterNote: 'Goods once sold are not returned.',
  taxLabel: '',
};

const invoice = (over = {}) => ({
  id: 'inv1',
  invoiceNumber: 'INV-0042',
  customerName: 'Rahim',
  customerPhone: '017-1234-5678',
  items: [
    { itemId: 'rice', name: 'Miniket rice 5kg', sku: 'R5', quantity: 2, price: 425.5 },
    { itemId: 'oil', name: 'সয়াবিন তেল ১ লি', sku: 'O1', quantity: 1, price: 190 },
  ],
  subtotal: 1041,
  vatRate: 0,
  vat: 0,
  total: 1041,
  paid: false,
  amountPaid: 500,
  paymentMethod: 'bkash',
  createdAt: '2026-12-11T09:05:00Z',
  ...over,
});

test('a partly paid sale shows total, paid, due, method and the wallet to pay the rest', () => {
  const r = buildReceipt(invoice(), profile, 'en');
  assert.equal(r.shopName, 'Karim Store');
  assert.deepEqual(r.shopLines, ['Mirpur 10, Dhaka', '01711000000']);
  assert.equal(r.number.value, 'INV-0042');
  assert.equal(r.date.value, receiptDate('2026-12-11T09:05:00Z', 'en'));
  assert.match(r.date.value, /11 Dec 2026, 3:05\s?pm/i, 'Dhaka time');
  assert.deepEqual(r.lines.map((l) => l.total), [851, 190]);
  assert.deepEqual(r.totals, [
    { label: 'Total', amount: 1041, strong: true },
    { label: 'Paid', amount: 500 },
    { label: 'Due', amount: 541, strong: true },
  ]);
  assert.deepEqual(r.paidBy, { label: 'Paid by', value: 'bKash' });
  assert.deepEqual(r.wallets, ['bKash: 01811000000']);
  assert.deepEqual(r.footer, ['Goods once sold are not returned.', 'Thank you for shopping with us.']);
  assert.equal(r.soldBy, undefined);
  assert.equal(r.cancelled, undefined);
});

test('a fully paid sale hides the due line and the wallets; tax shows only when charged', () => {
  const paid = buildReceipt(invoice({ paid: true, amountPaid: 1041, paymentMethod: 'cash' }), profile, 'bn');
  assert.deepEqual(paid.totals.map((t) => t.label), ['মোট', 'পরিশোধ']);
  assert.deepEqual(paid.paidBy, { label: 'পরিশোধের মাধ্যম', value: 'ক্যাশ' });
  assert.deepEqual(paid.wallets, []);
  assert.equal(paid.title, 'রসিদ');

  const taxed = buildReceipt(invoice({ subtotal: 1000, vatRate: 5, vat: 50, total: 1050, paid: true, amountPaid: 1050 }),
    { ...profile, taxLabel: 'VAT' }, 'en');
  assert.deepEqual(taxed.totals.slice(0, 2), [
    { label: 'Subtotal', amount: 1000 },
    { label: 'VAT (5%)', amount: 50 },
  ]);
});

test('cashier name, cancelled sales and missing details are handled', () => {
  const r = buildReceipt(
    invoice({ soldByRole: 'cashier', soldByName: 'Rina', cancelled: true, customerName: ' ', customerPhone: '' }),
    null,
    'en'
  );
  assert.equal(r.shopName, 'Shonchoy');
  assert.deepEqual(r.shopLines, []);
  assert.deepEqual(r.soldBy, { label: 'Sold by', value: 'Rina' });
  assert.equal(r.cancelled, 'CANCELLED');
  assert.equal(r.customer.value, 'Walk-in customer');
  assert.equal(r.customer.phone, undefined);
  assert.deepEqual(r.totals, [{ label: 'Total', amount: 1041, strong: true }], 'a cancelled sale shows no paid or due');
  assert.equal(r.paidBy, undefined);
  assert.equal(buildReceipt(invoice({ soldByRole: 'owner', soldByName: 'Karim' }), profile, 'en').soldBy, undefined);
});

test('the WhatsApp text has every line and amount, in the shop language', () => {
  const text = receiptText(buildReceipt(invoice(), profile, 'bn'));
  assert.equal(text.split('\n')[0], '*Karim Store*');
  for (const part of ['রসিদ · INV-0042', 'গ্রাহক: Rahim', 'Miniket rice 5kg', '2 × ৳425.5 = ৳851', 'সয়াবিন তেল ১ লি',
    '1 × ৳190 = ৳190', '*মোট: ৳1,041*', 'পরিশোধ: ৳500', '*বাকি: ৳541*', 'পরিশোধের মাধ্যম: বিকাশ', 'bKash: 01811000000',
    'আমাদের দোকান থেকে কেনার জন্য ধন্যবাদ।']) {
    assert.ok(text.includes(part), `missing ${part}`);
  }
  assert.ok(receiptText(buildReceipt(invoice({ cancelled: true }), profile, 'en')).includes('*CANCELLED*'));
});

test('money keeps Latin digits and drops trailing zeros', () => {
  assert.equal(receiptMoney(1041), '৳1,041');
  assert.equal(receiptMoney(12.5), '৳12.5');
  assert.equal(receiptMoney(0.1 + 0.2), '৳0.3');
  assert.equal(receiptDate('not a date', 'en'), '');
});

test('Bangladesh mobile numbers become WhatsApp numbers; anything else opens the chooser', () => {
  assert.equal(bdWhatsAppNumber('01712345678'), '8801712345678');
  assert.equal(bdWhatsAppNumber('+880 1712-345678'), '8801712345678');
  assert.equal(bdWhatsAppNumber('8801912345678'), '8801912345678');
  assert.equal(bdWhatsAppNumber('1712345678'), '8801712345678');
  assert.equal(bdWhatsAppNumber('01212345678'), null, 'not a mobile prefix');
  assert.equal(bdWhatsAppNumber('0171234567'), null, 'too short');
  assert.equal(bdWhatsAppNumber(''), null);
  assert.equal(bdWhatsAppNumber(undefined), null);

  const link = whatsappLink('মোট: ৳১০০ & more', '017-1234-5678');
  assert.ok(link.startsWith('https://wa.me/8801712345678?text='));
  assert.equal(decodeURIComponent(link.split('?text=')[1]), 'মোট: ৳১০০ & more');
  assert.ok(whatsappLink('hi', 'n/a').startsWith('https://wa.me/?text='));
});

test('the paper choice is remembered per device and survives bad storage', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.equal(readReceiptPaper(storage), DEFAULT_RECEIPT_PAPER);
  saveReceiptPaper(storage, '80');
  assert.equal(store.get(RECEIPT_PAPER_KEY), '80');
  assert.equal(readReceiptPaper(storage), '80');
  store.set(RECEIPT_PAPER_KEY, '110');
  assert.equal(readReceiptPaper(storage), DEFAULT_RECEIPT_PAPER);
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); } };
  assert.equal(readReceiptPaper(broken), DEFAULT_RECEIPT_PAPER);
  assert.doesNotThrow(() => saveReceiptPaper(broken, 'a4'));
  assert.equal(readReceiptPaper(null), DEFAULT_RECEIPT_PAPER);
});

function fakeWindow() {
  const classes = new Set();
  const elements = new Map();
  const listeners = new Map();
  const timers = [];
  const doc = {
    documentElement: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) } },
    head: { appendChild: (el) => elements.set(el.id, el) },
    createElement: () => {
      const el = { id: '', textContent: '', remove: () => elements.delete(el.id) };
      return el;
    },
    getElementById: (id) => elements.get(id) ?? null,
  };
  let printed = null;
  const win = {
    document: doc,
    print: () => {
      printed = { classes: [...classes], styles: [...elements.values()].map((e) => e.textContent) };
    },
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: (name) => listeners.delete(name),
    setTimeout: (fn, ms) => timers.push({ fn, ms }),
  };
  return { win, doc, classes, elements, listeners, timers, printed: () => printed };
}

test('a thermal print sets the roll size only for that print, then cleans up', () => {
  const f = fakeWindow();
  printThermalReceipt('58', f.win);
  assert.deepEqual(f.printed().classes, ['printing-receipt']);
  assert.deepEqual(f.printed().styles, ['@page { size: 58mm auto; margin: 2mm 3mm; }']);
  f.listeners.get('afterprint')();
  assert.equal(f.classes.size, 0);
  assert.equal(f.elements.size, 0);
  assert.equal(f.listeners.has('afterprint'), false);
  assert.equal(f.timers[0].ms, 60_000, 'a safety net if afterprint never fires');

  printThermalReceipt('80', f.win);
  assert.deepEqual(f.printed().styles, ['@page { size: 80mm auto; margin: 2mm 4mm; }']);
  printThermalReceipt('58', f.win);
  assert.equal(f.elements.size, 1, 'a second print replaces the page size, never stacks it');
  clearReceiptPrint(f.doc);
  assert.equal(f.classes.size, 0);
  assert.equal(f.elements.size, 0);
});

test('print CSS hides everything but the receipt, and the receipt is hidden on screen', () => {
  const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8');
  assert.match(css, /\.receipt-print-root \{\s*display: none;/);
  assert.match(css, /html\.printing-receipt body > \*:not\(\.receipt-print-root\) \{\s*display: none !important;/);
  const actions = readFileSync(new URL('../components/invoices/ReceiptActions.tsx', import.meta.url), 'utf8');
  assert.match(actions, /noopener,noreferrer/);
});
