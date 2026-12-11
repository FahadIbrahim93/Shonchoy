import React, { useMemo, useState } from 'react';
import { MessageCircle, Printer } from 'lucide-react';
import type { Invoice, Locale, UserBusinessProfile } from '../../types';
import {
  buildReceipt,
  readReceiptPaper,
  receiptText,
  saveReceiptPaper,
  whatsappLink,
  type ReceiptPaper,
} from '../../domain/receipt';
import { ReceiptPrint } from './ReceiptPrint';
import { clearReceiptPrint, printThermalReceipt } from '../../services/receiptPrint';

const COPY = {
  en: {
    print: 'Print',
    paper: 'Paper size',
    papers: { '58': '58 mm roll', '80': '80 mm roll', a4: 'A4 page' } as Record<ReceiptPaper, string>,
    whatsapp: 'WhatsApp',
    whatsappHint: 'Opens WhatsApp with the receipt typed in. Nothing is sent until you press send there.',
  },
  bn: {
    print: 'প্রিন্ট',
    paper: 'কাগজের মাপ',
    papers: { '58': '৫৮ মিমি রোল', '80': '৮০ মিমি রোল', a4: 'A4 পাতা' } as Record<ReceiptPaper, string>,
    whatsapp: 'হোয়াটসঅ্যাপ',
    whatsappHint: 'রসিদ লেখা অবস্থায় হোয়াটসঅ্যাপ খুলবে। সেখানে পাঠান না চাপা পর্যন্ত কিছু যাবে না।',
  },
} as const;

const storage = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

const button =
  'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap';

/**
 * Print a receipt on the paper this device uses (58 mm, 80 mm or A4) or share
 * it on WhatsApp. The paper choice is remembered per device.
 */
export const ReceiptActions: React.FC<{
  locale: Locale;
  invoice: Invoice;
  businessProfile: UserBusinessProfile | null;
}> = ({ locale, invoice, businessProfile }) => {
  const ui = COPY[locale];
  const [paper, setPaper] = useState<ReceiptPaper>(() => readReceiptPaper(storage()));
  const receipt = useMemo(() => buildReceipt(invoice, businessProfile, locale), [invoice, businessProfile, locale]);

  const choose = (next: ReceiptPaper) => {
    setPaper(next);
    saveReceiptPaper(storage(), next);
  };

  const print = () => {
    if (paper === 'a4') {
      clearReceiptPrint();
      window.print();
    } else {
      printThermalReceipt(paper);
    }
  };

  const share = () => {
    window.open(whatsappLink(receiptText(receipt), invoice.customerPhone), '_blank', 'noopener,noreferrer');
  };

  return (
    <>
      <span className="inline-flex items-stretch">
        <label className="sr-only" htmlFor={`receipt-paper-${invoice.id}`}>
          {ui.paper}
        </label>
        <select
          id={`receipt-paper-${invoice.id}`}
          value={paper}
          onChange={(e) => choose(e.target.value as ReceiptPaper)}
          className="rounded-l-lg border border-r-0 border-slate-200 bg-white px-2 text-xs text-slate-700"
        >
          {(['58', '80', 'a4'] as const).map((p) => (
            <option key={p} value={p}>
              {ui.papers[p]}
            </option>
          ))}
        </select>
        <button type="button" onClick={print} className={`${button} rounded-l-none`}>
          <Printer size={14} aria-hidden="true" /> {ui.print}
        </button>
      </span>
      <button type="button" onClick={share} title={ui.whatsappHint} className={button}>
        <MessageCircle size={14} aria-hidden="true" /> {ui.whatsapp}
      </button>
      {paper !== 'a4' && <ReceiptPrint receipt={receipt} paper={paper} />}
    </>
  );
};
