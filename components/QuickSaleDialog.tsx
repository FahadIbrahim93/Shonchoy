import { Minus, Plus, Search, ShoppingCart, Trash2, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { Customer, InventoryItem, Invoice, InvoiceLineItem, Locale } from '../types';
import { formatBDT, TRANSLATIONS } from '../i18n';
import { errorCode, errorMessage } from '../services/ledgerErrors';
import { openInvoiceForm } from '../services/invoiceRequestId';
import { computeInvoiceTotals, SERVER_SALE_VAT_RATE } from '../domain/invoiceMath.ts';

const walkInName = 'Walk-in cash sale (Quick Sale)';
const lineLimit = 50;
const t = {
  en: {
    title: 'Quick sale', description: 'Cash only · No customer details needed',
    search: 'Find a product', placeholder: 'Search by product name or SKU', stock: 'In stock',
    noProducts: 'No in-stock products match.', more: 'Keep typing to narrow the results.',
    keyboard: 'Press Enter to add an exact SKU or the only match.',
    chooseMatch: 'More than one product matches. Choose a result or enter the full SKU.',
    stockLimit: 'All available units of this product are already in the cart.',
    reviewCart: 'Review cart',
    added: (product: string, count: string) => `${product}: ${count} in cart.`,
    cart: 'Cart', empty: 'Choose a product to start.', add: 'Add', less: 'Decrease quantity for',
    extra: 'Increase quantity for', remove: 'Remove', basket: 'products in cart',
    total: 'Cash total', cash: 'Save cash sale', retry: 'Retry the same sale', working: 'Saving…', close: 'Close',
    details: 'Use detailed invoice instead', subtotal: 'Subtotal',
    invalid: 'Stock or price changed. Review the cart before taking cash.',
    max: 'A quick sale can contain up to 50 different products.',
    blocked: 'The walk-in entry has customer details. Use a detailed invoice instead.',
    error: 'The sale was not confirmed. Keep this dialog open and retry the same sale; do not start a new one.',
    refresh: 'Refresh cart prices and quantities',
    check: 'Cash amount confirmed at the counter',
  },
  bn: {
    title: 'দ্রুত বিক্রি', description: 'শুধু ক্যাশ · ক্রেতার তথ্য লাগবে না',
    search: 'পণ্য খুঁজুন', placeholder: 'পণ্যের নাম বা কোড লিখুন', stock: 'স্টকে আছে',
    noProducts: 'স্টকে মেলে এমন পণ্য নেই।', more: 'ফল কমাতে আরও কিছু লিখুন।',
    keyboard: 'পুরো পণ্য কোড লিখে বা একটাই ফল থাকলে এন্টার চাপুন।',
    chooseMatch: 'একাধিক পণ্য মিলেছে। তালিকা থেকে বাছুন বা পুরো কোড লিখুন।',
    stockLimit: 'এই পণ্যের স্টকে থাকা সব ইউনিট কার্টে আছে।',
    reviewCart: 'কার্ট দেখুন',
    added: (product: string, count: string) => `${product}: কার্টে ${count}টি।`,
    cart: 'কার্ট', empty: 'শুরু করতে পণ্য বাছুন।', add: 'যোগ করুন', less: 'পরিমাণ কমান:',
    extra: 'পরিমাণ বাড়ান:', remove: 'সরান:', basket: 'ধরনের পণ্য কার্টে',
    total: 'মোট ক্যাশ', cash: 'ক্যাশ বিক্রি সেভ করুন', retry: 'একই বিক্রি আবার চেষ্টা করুন', working: 'সেভ হচ্ছে…', close: 'বন্ধ করুন',
    details: 'বিস্তারিত চালান খুলুন', subtotal: 'উপমোট',
    invalid: 'স্টক বা দাম বদলেছে। ক্যাশ নেওয়ার আগে কার্ট দেখুন।',
    max: 'দ্রুত বিক্রিতে সর্বোচ্চ ৫০ ধরনের পণ্য রাখা যাবে।',
    blocked: 'সাধারণ ক্রেতার রেকর্ডে যোগাযোগের তথ্য আছে। বিস্তারিত চালান ব্যবহার করুন।',
    error: 'বিক্রি নিশ্চিত হয়নি। এই উইন্ডো খোলা রেখে একই বিক্রি আবার চেষ্টা করুন; নতুন বিক্রি খুলবেন না।',
    refresh: 'কার্টের দাম ও পরিমাণ আপডেট করুন',
    check: 'কাউন্টারে ক্যাশ টাকার পরিমাণ মিলিয়েছি',
  },
} as const;

type QuickSalePayload = {
  customerId?: string;
  customerName: string;
  items: InvoiceLineItem[];
  vatRate: number;
  paid: true;
  paymentMethod: 'cash';
  requestId: string;
  expectedTotal: number;
};

type Props = {
  locale: Locale;
  items: InventoryItem[];
  customers: Customer[];
  vatRate?: number;
  taxLabel?: string;
  onClose: () => void;
  onDetailed: () => void;
  onSubmit: (payload: QuickSalePayload) => Promise<Invoice>;
  onSaved: (invoice: Invoice) => void;
};

const normalizeSearch = (value: string) => value
  .normalize('NFC')
  .trim()
  .toLowerCase()
  .replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x09e6));

export function QuickSaleDialog({
  locale, items, customers, vatRate = SERVER_SALE_VAT_RATE, taxLabel, onClose, onDetailed, onSubmit, onSaved,
}: Props) {
  const copy = t[locale];
  const dialog = useRef<HTMLDialogElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const cartHeading = useRef<HTMLHeadingElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const title = useId();
  const description = useId();
  const searchId = useId();
  const searchHelpId = useId();
  const [search, setSearch] = useState('');
  const [searchNotice, setSearchNotice] = useState('');
  const [cart, setCart] = useState<InvoiceLineItem[]>([]);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState('');
  const [confirmedTotal, setConfirmedTotal] = useState<number | null>(null);
  const [pending, setPending] = useState<QuickSalePayload | null>(null);
  const [requestId] = useState(() => openInvoiceForm().requestId);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    searchInput.current?.focus();
    return () => element.close();
  }, []);

  useEffect(() => {
    if (!pending) return;
    const preventAccidentalExit = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener('beforeunload', preventAccidentalExit);
    return () => window.removeEventListener('beforeunload', preventAccidentalExit);
  }, [pending]);

  useEffect(() => {
    if (pending && !busy) saveButton.current?.focus();
  }, [pending, busy]);

  const normalized = normalizeSearch(search);
  const matches = items.filter(item => item.quantity > 0 && (!normalized ||
    normalizeSearch(item.name).includes(normalized) || normalizeSearch(item.sku).includes(normalized)));
  const exactSku = normalized ? matches.filter(item => normalizeSearch(item.sku) === normalized) : [];
  const exactIds = new Set(exactSku.map(item => item.id));
  const found = exactSku.length ? [...exactSku, ...matches.filter(item => !exactIds.has(item.id))] : matches;
  const countText = new Intl.NumberFormat(locale === 'bn' ? 'bn-BD' : 'en-BD');
  const current = new Map(items.map(item => [item.id, item]));
  const stale = cart.some(line => {
    const item = current.get(line.itemId);
    return !item || item.quantity < line.quantity || item.price !== line.price;
  });
  const candidates = customers.filter(customer => customer.name.trim().toLowerCase() === walkInName.toLowerCase());
  const blocked = candidates.length > 1 || candidates.some(customer =>
    Boolean(customer.phone || customer.email || customer.currentAddress || customer.addressHistory.length));
  // Same shared math and same launch VAT (0%) the server charges, so the cash
  // total shown here is the total the server stores.
  const quote = computeInvoiceTotals(cart, vatRate);
  const subtotal = quote.subtotal;
  const tax = quote.vat;
  const total = quote.total;
  const cashConfirmed = confirmedTotal === total;
  const locked = pending !== null || busy;

  function quantity(item: InventoryItem | undefined, itemId: string, change: number) {
    if (saving.current || pending) return;
    setError('');
    setConfirmedTotal(null);
    setCart(previous => {
      const line = previous.find(candidate => candidate.itemId === itemId);
      const next = (line?.quantity ?? 0) + change;
      if (next <= 0) return previous.filter(candidate => candidate.itemId !== itemId);
      if (!item || next > item.quantity) return previous;
      if (line) return previous.map(candidate => candidate.itemId === item.id
        ? { ...candidate, quantity: next, price: item.price } : candidate);
      return previous.length >= lineLimit ? previous : [...previous, {
        itemId: item.id, name: item.name, sku: item.sku, quantity: 1, price: item.price,
      }];
    });
  }

  function addProduct(item: InventoryItem) {
    if (locked) return;
    const line = cart.find(candidate => candidate.itemId === item.id);
    if (!line && cart.length >= lineLimit) {
      setSearchNotice(copy.max);
      return;
    }
    const next = (line?.quantity ?? 0) + 1;
    if (next > item.quantity) {
      setSearchNotice(copy.stockLimit);
      return;
    }
    quantity(item, item.id, 1);
    setSearchNotice(copy.added(item.name, countText.format(next)));
  }

  async function submit() {
    if (saving.current || (!pending && (stale || blocked || !cart.length || total <= 0 || !cashConfirmed))) return;
    const payload: QuickSalePayload = pending ?? {
      customerId: candidates[0]?.id,
      customerName: walkInName,
      items: cart,
      vatRate,
      paid: true,
      paymentMethod: 'cash',
      requestId,
      expectedTotal: total,
    };
    saving.current = true;
    setPending(payload);
    setBusy(true);
    setError('');
    try {
      onSaved(await onSubmit(payload));
    } catch (cause) {
      const code = errorCode(cause);
      if (code === 'shonchoy/quick-sale-total-changed' || code === 'shonchoy/quick-sale-stock-changed') {
        setPending(null);
        setConfirmedTotal(null);
        setError(copy.invalid);
      } else if (code) {
        // Keep cart, confirmation, and requestId so Retry replays the same sale.
        setError(errorMessage(cause, locale, copy.error));
      } else {
        setError(copy.error);
      }
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function dismiss() {
    if (!saving.current && !pending) onClose();
  }

  const button = 'min-h-11 min-w-11 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-45';
  return (
    <dialog
      ref={dialog}
      aria-labelledby={title}
      aria-describedby={description}
      onCancel={event => { event.preventDefault(); dismiss(); }}
      className="fixed inset-0 m-auto w-[calc(100%_-_1rem)] max-w-4xl max-h-[calc(100dvh_-_1rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/60"
    >
      <div className="flex max-h-[calc(100dvh_-_1rem)] min-h-0 flex-col">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-6">
          <div>
            <h2 id={title} className="text-xl font-bold">{copy.title}</h2>
            <p id={description} className="mt-1 text-sm text-slate-600">{copy.description}</p>
          </div>
          <button type="button" aria-label={copy.close} disabled={locked} onClick={dismiss}
            className={button + ' grid shrink-0 place-items-center text-slate-600 hover:bg-slate-100'}>
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="grid gap-5 px-4 py-4 sm:px-6 md:grid-cols-2">
            <section>
              <label htmlFor={searchId} className="mb-2 block text-sm font-semibold">{copy.search}</label>
              <div className="relative">
                <Search aria-hidden="true" size={18} className="pointer-events-none absolute left-3 top-3.5 text-slate-500" />
                <input id={searchId} ref={searchInput} type="search" value={search} disabled={locked}
                  aria-describedby={searchHelpId}
                  autoComplete="off"
                  onChange={event => { setSearch(event.target.value); setSearchNotice(''); }}
                  onKeyDown={event => {
                    if (event.key !== 'Enter' || event.repeat || event.nativeEvent.isComposing || locked || !normalized) return;
                    event.preventDefault();
                    const match = exactSku.length === 1 ? exactSku[0] : found.length === 1 ? found[0] : undefined;
                    if (match) addProduct(match);
                    else setSearchNotice(found.length ? copy.chooseMatch : copy.noProducts);
                  }}
                  placeholder={copy.placeholder}
                  className="min-h-11 w-full rounded-lg border border-slate-300 pl-10 pr-3 text-base focus:border-emerald-700 focus:outline-emerald-700" />
              </div>
              <p id={searchHelpId} className="mt-2 text-xs text-slate-600">{copy.keyboard}</p>
              <div className="mt-1 min-h-5 text-sm text-slate-700" role="status" aria-atomic="true">
                {searchNotice || (found.length === 0 ? copy.noProducts : '')}
              </div>
              {cart.length > 0 && (
                <button type="button" onClick={() => cartHeading.current?.focus()}
                  className={button + ' mt-1 inline-flex items-center gap-2 px-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 md:hidden'}>
                  <ShoppingCart size={16} aria-hidden="true" />
                  {copy.reviewCart} · {countText.format(cart.length)}
                </button>
              )}
              <ul className="mt-3 divide-y divide-slate-100">
                {found.slice(0, 12).map(item => {
                  const inCart = cart.find(line => line.itemId === item.id);
                  return <li key={item.id}>
                    <button type="button"
                      disabled={locked || (inCart?.quantity ?? 0) >= item.quantity || (!inCart && cart.length >= lineLimit)}
                      onClick={() => addProduct(item)}
                      className={button + ' flex w-full items-center justify-between gap-3 px-2 py-2 text-left hover:bg-emerald-50'}>
                      <span className="min-w-0">
                        <span className="block break-words text-sm font-semibold"><span className="sr-only">{copy.add} </span>{item.name}</span>
                        <small className="block break-words text-slate-600">{item.sku} · {copy.stock} {countText.format(item.quantity)}</small>
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-sm font-semibold tabular-nums">
                        {formatBDT(item.price)} <Plus size={16} aria-hidden="true" />
                      </span>
                    </button>
                  </li>;
                })}
              </ul>
              {found.length > 12 && <p className="mt-2 text-xs text-slate-600">{copy.more}</p>}
              {cart.length >= lineLimit && <p role="status" className="mt-2 text-xs text-slate-600">{copy.max}</p>}
            </section>
            <section className="rounded-xl bg-slate-50 px-3 py-3 sm:px-4">
              <h3 ref={cartHeading} tabIndex={-1}
                className="flex items-center gap-2 rounded-sm text-sm font-semibold focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-emerald-700">
                <ShoppingCart size={17} aria-hidden="true" />{copy.cart}
                <span aria-label={countText.format(cart.length) + ' ' + copy.basket}
                  className="rounded-full bg-white px-2 py-0.5 tabular-nums">{countText.format(cart.length)}</span>
              </h3>
              {stale && !locked && <button type="button" onClick={() => {
                setCart(cart.flatMap(line => {
                  const item = current.get(line.itemId);
                  if (!item || item.quantity < 1) return [];
                  return [{ ...line, name: item.name, sku: item.sku, price: item.price,
                    quantity: Math.min(line.quantity, item.quantity) }];
                }));
                setConfirmedTotal(null);
                setError('');
              }} className={button + ' mt-2 px-2 text-left text-sm font-medium text-emerald-800 underline'}>
                {copy.refresh}
              </button>}
              {cart.length === 0 ? <p className="mt-3 text-sm text-slate-600">{copy.empty}</p> :
                <ul className="mt-2 divide-y divide-slate-200">
                  {cart.map(line => {
                    const item = current.get(line.itemId);
                    return <li key={line.itemId} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-semibold">{line.name}</p>
                        <p className="text-sm text-slate-600 tabular-nums">{formatBDT(line.price * line.quantity)}</p>
                        {(!item || line.quantity > item.quantity || item.price !== line.price) &&
                          <p className="text-xs text-red-700">{copy.invalid}</p>}
                      </div>
                      <div className="flex items-center gap-0.5">
                        <button type="button" aria-label={copy.less + ' ' + line.name} disabled={locked || line.quantity <= 1}
                          onClick={() => quantity(item, line.itemId, -1)} className={button + ' grid place-items-center bg-white hover:bg-slate-100'}>
                          <Minus size={16} aria-hidden="true" />
                        </button>
                        <span className="min-w-5 text-center text-sm tabular-nums">{countText.format(line.quantity)}</span>
                        <button type="button" aria-label={copy.extra + ' ' + line.name}
                          disabled={locked || !item || line.quantity >= item.quantity}
                          onClick={() => quantity(item, line.itemId, 1)} className={button + ' grid place-items-center bg-white hover:bg-slate-100'}>
                          <Plus size={16} aria-hidden="true" />
                        </button>
                        <button type="button" aria-label={copy.remove + ' ' + line.name} disabled={locked}
                          onClick={() => quantity(item, line.itemId, -line.quantity)}
                          className={button + ' grid place-items-center text-slate-600 hover:bg-slate-100'}>
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </div>
                    </li>;
                  })}
                </ul>}
            </section>
          </div>
        </div>
        <footer className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 sm:px-6">
          {(error || blocked || (stale && !locked)) && <p role="alert" className="mb-2 break-words text-sm leading-snug text-red-800">
            {error || (blocked ? copy.blocked : copy.invalid)}
          </p>}
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
            <div className="min-w-0">
              <p className="break-words text-xs text-slate-600">{copy.subtotal} {formatBDT(subtotal)} · {taxLabel?.trim() || TRANSLATIONS[locale].vat} {formatBDT(tax)}</p>
              <p className="mt-1 text-base font-bold tabular-nums">{copy.total} <span className="ml-1 text-lg">{formatBDT(total)}</span></p>
            </div>
            <button ref={saveButton} type="button" disabled={busy || (!pending && (stale || blocked || !cart.length || total <= 0 || !cashConfirmed))}
              onClick={() => void submit()}
              className={button + ' w-full bg-emerald-800 px-4 text-sm font-semibold text-white hover:bg-emerald-900 sm:w-auto'}>
              {busy ? copy.working : pending ? copy.retry : copy.cash}
            </button>
          </div>
          <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-3">
            <label className="inline-flex min-h-11 items-start gap-2 text-sm leading-snug text-slate-700 sm:items-center">
              <input type="checkbox" checked={cashConfirmed} disabled={locked || stale || blocked || cart.length === 0 || total <= 0}
                onChange={event => setConfirmedTotal(event.target.checked ? total : null)} className="mt-0.5 size-5 shrink-0 accent-emerald-800 sm:mt-0" />
              <span className="break-words">{copy.check}</span>
            </label>
            <button type="button" onClick={onDetailed} disabled={locked}
              className={button + ' self-start text-sm font-medium text-slate-700 underline decoration-slate-400 underline-offset-4'}>
              {copy.details}
            </button>
          </div>
        </footer>
      </div>
    </dialog>
  );
}
