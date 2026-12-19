import { collected, due } from './services/invoiceBalance';
import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Building2,
  CreditCard,
  FileText,
  Layers,
  LayoutDashboard,
  Menu,
  Package,
  Plus,
  Users,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  ActiveView,
  CreditNote,
  Customer,
  InventoryItem,
  Invoice,
  InvoiceLineItem,
  Locale,
  Payment,
  PaymentMethod,
  ShonchoySummary,
  UserBusinessProfile,
} from './types';
import { formatMsg, TRANSLATIONS } from './i18n';
import {
  ensureWorkspaceSessionToken,
  initAuth,
  signOutWorkspace,
} from './services/firebase';
import { buildForecast } from './services/forecast';
import { getAccentTheme } from './services/theme';
import {
  ensureUserProfile,
  subscribeOwnerStore,
  updateUserBusinessProfile,
} from './services/firestoreStore';
import {
  cancelInvoiceAtomic,
  createInvoiceAtomic,
  recordPaymentAtomic,
} from './services/invoiceWrites';
import {
  createCustomerRecord,
  createInventoryItem,
  deleteCustomerRecord,
  deleteInventoryItem,
  updateCustomerRecord,
  updateInventoryItem,
} from './services/entityWrites';
import {
  importCustomersBatch,
  importInventoryItemsBatch,
} from './services/importBatches';
import { errorCode, errorMessage, isCancelEndState } from './services/ledgerErrors';
import { createTask, WorkspaceApiError } from './services/workspaceApi';
import {
  filterNavViewsForLaunch,
  isWorkspaceScreensEnabled,
} from './services/workspaceLaunch';
import { AuthGate } from './components/AuthGate';
import { PrivacyPolicyPage } from './components/legal/PrivacyPolicyPage';
import { TermsOfServicePage } from './components/legal/TermsOfServicePage';
import { OverviewView } from './components/OverviewView';
import { QuickSaleDialog } from './components/QuickSaleDialog';
import { CancelInvoiceDialog } from './components/CancelInvoiceDialog';
import { collectedOnInvoice, type CancelConfirmBody } from './services/cancelInvoiceDialog';
import { InvoicesView } from './components/InvoicesView';
import { CustomersView } from './components/CustomersView';
import { InventoryView } from './components/InventoryView';
import { PaymentsView } from './components/PaymentsView';
import { BusinessOnboardingModal } from './components/BusinessOnboardingModal';
import { OwnerSidebar } from './components/OwnerSidebar';
import {
  WorkspaceConfirmModal,
  type WorkspaceConfirmRequest,
} from './components/WorkspaceConfirmModal';
import {
  CreateInvoiceModal,
  CustomerFormModal,
  InvoiceDetailModal,
  ItemFormModal,
  RecordPaymentModal,
} from './components/Modals';
import { resolvePublicPath, type PublicPath } from './services/publicPath';

const AnalyticsView = lazy(() =>
  import('./components/AnalyticsView').then((m) => ({ default: m.AnalyticsView }))
);
const WorkspaceView = lazy(() =>
  import('./components/WorkspaceView').then((m) => ({ default: m.WorkspaceView }))
);
const AccountView = lazy(() =>
  import('./components/AccountView').then((m) => ({ default: m.AccountView }))
);

function formatReadableError(err: unknown, fallback: string, locale: Locale = 'en'): string {
  if (errorCode(err)) return errorMessage(err, locale, fallback);
  if (!(err instanceof Error)) return fallback;
  try {
    const parsed = JSON.parse(err.message) as { error?: string };
    if (parsed?.error) return parsed.error;
  } catch {
    // Plain error message
  }
  return err.message || fallback;
}

const App: React.FC = () => {
  const [locale, setLocale] = useState<Locale>(() => {
    const saved = localStorage.getItem('shonchoy_locale');
    return saved === 'bn' ? 'bn' : 'en';
  });
  const [publicPath, setPublicPath] = useState<PublicPath>(() =>
    resolvePublicPath(window.location.pathname)
  );
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => initAuth((next) => {
    setUser(next);
    setAuthReady(true);
  }), []);

  useEffect(() => {
    const syncPath = () => setPublicPath(resolvePublicPath(window.location.pathname));
    window.addEventListener('popstate', syncPath);
    return () => window.removeEventListener('popstate', syncPath);
  }, []);

  useEffect(() => { document.documentElement.lang = locale; }, [locale]);

  const handleToggleLocale = (next: Locale) => {
    setLocale(next);
    localStorage.setItem('shonchoy_locale', next);
  };

  switch (publicPath) {
    case 'privacy':
      return <PrivacyPolicyPage />;
    case 'terms':
      return <TermsOfServicePage />;
    case 'app':
      break;
    default: {
      const _exhaustive: never = publicPath;
      return _exhaustive;
    }
  }

  if (!authReady) return <div aria-busy="true" />;
  if (!user) return <AuthGate locale={locale} onChangeLocale={handleToggleLocale} />;
  return <OwnerStore key={user.uid} user={user} locale={locale} handleToggleLocale={handleToggleLocale} />;
};

function OwnerStore({ user, locale, handleToggleLocale }: {
  user: User; locale: Locale; handleToggleLocale: (next: Locale) => void;
}) {
  const [activeView, setActiveView] = useState<ActiveView>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const menuClose = useRef<HTMLButtonElement>(null);
  const viewHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 64rem)');
    const closeOnDesktop = () => { if (desktop.matches) setMobileNavOpen(false); };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, []);

  useEffect(() => {
    if (mobileNavOpen) menuClose.current?.focus();
  }, [mobileNavOpen]);

  const closeMobileNav = (destination: 'trigger' | 'heading' = 'trigger') => {
    setMobileNavOpen(false);
    requestAnimationFrame(() => {
      (destination === 'heading' ? viewHeading.current : menuTrigger.current)?.focus();
    });
  };

  const [profile, setProfile] = useState<UserBusinessProfile | null>(null);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [creditNotes, setCreditNotes] = useState<CreditNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [bannerError, setBannerError] = useState('');
  const [bannerNotice, setBannerNotice] = useState('');

  // Modal states
  const [showCreateInvoice, setShowCreateInvoice] = useState(false);
  const [showQuickSale, setShowQuickSale] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentInvoiceId, setPaymentInvoiceId] = useState<string | undefined>(undefined);
  const [cancellingInvoice, setCancellingInvoice] = useState<Invoice | null>(null);
  const [appConfirmRequest, setAppConfirmRequest] =
    useState<WorkspaceConfirmRequest | null>(null);
  const [appConfirmBusy, setAppConfirmBusy] = useState(false);

  const t = TRANSLATIONS[locale];

  useEffect(() => {
    let active = true;
    let unsubscribeStore: (() => void) | undefined;
    setLoading(true);
    setBannerError('');

    ensureUserProfile(user)
      .then(() => {
        if (!active) return;
        const pending = new Set([
          'profile',
          'items',
          'customers',
          'invoices',
          'payments',
          'creditNotes',
        ]);
        function receive<T>(name: string, setter: (value: T) => void) {
          return (value: T) => {
            if (!active) return;
            setter(value);
            pending.delete(name);
            if (!pending.size) setLoading(false);
          };
        }
        unsubscribeStore = subscribeOwnerStore(user.uid, {
          onProfile: receive('profile', setProfile),
          onItems: receive('items', setItems),
          onCustomers: receive('customers', setCustomers),
          onInvoices: receive('invoices', setInvoices),
          onPayments: receive('payments', setPayments),
          onCreditNotes: receive('creditNotes', setCreditNotes),
          onError: (err) => {
            setBannerError(
              formatReadableError(err, t.unableToLoadStore, locale)
            );
            setLoading(false);
          },
        });
      })
      .catch((err) => {
        if (!active) return;
        setBannerError(
          formatReadableError(err, t.unableToInitProfile, locale)
        );
        setLoading(false);
      });

    return () => {
      active = false;
      if (unsubscribeStore) unsubscribeStore();
    };
    // locale only changes owner-facing error copy; re-subscribing the store on
    // a language toggle would refetch every collection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  useEffect(() => {
    setSelectedInvoice((prev) => {
      if (!prev) return null;
      const latest = invoices.find((inv) => inv.id === prev.id);
      return latest || prev;
    });
  }, [invoices]);

  useEffect(() => {
    if (activeView === 'workspace' && !isWorkspaceScreensEnabled(profile)) {
      setActiveView('overview');
    }
  }, [activeView, profile]);

  const workspaceEnabled = isWorkspaceScreensEnabled(profile);

  const handleSignOut = async () => {
    try {
      await signOutWorkspace();
    } catch (err) {
      setBannerError(formatReadableError(err, t.failedSignOut, locale));
    }
  };

  const forecast = useMemo(() => buildForecast(invoices), [invoices]);

  const summary: ShonchoySummary = useMemo(() => {
    const activeInvoices = invoices.filter((i) => !i.cancelled);
    const paidInvoices = activeInvoices.filter((i) => i.paid);
    const unpaidInvoices = activeInvoices.filter((i) => !i.paid);
    const lowStock = items.filter((it) => it.quantity <= it.lowStockThreshold);

    return {
      totalRevenue: activeInvoices.reduce((s, i) => s + collected(i), 0),
      unpaidAmount: unpaidInvoices.reduce((s, i) => s + due(i), 0),
      unpaidCount: unpaidInvoices.length,
      inventoryValue: items.reduce((s, it) => s + it.quantity * it.price, 0),
      totalItems: items.length,
      lowStockCount: lowStock.length,
      paidInvoicesCount: paidInvoices.length,
      totalInvoicesCount: activeInvoices.length,
    };
  }, [invoices, items]);

  const handleCreateInvoice = async (payload: {
    customerId?: string;
    customerName: string;
    customerPhone?: string;
    customerEmail?: string;
    customerAddress?: string;
    items: InvoiceLineItem[];
    vatRate: number;
    paid: boolean;
    paymentMethod?: PaymentMethod;
    transactionId?: string;
    requestId?: string;
    expectedTotal?: number;
  }): Promise<Invoice> => {
    return createInvoiceAtomic(
      user.uid,
      {
        items,
        customers,
        invoices,
        payments,
        invoicePrefix: profile?.invoicePrefix,
      },
      payload
    );
  };

  const handleUpdateProfile = async (
    updates: Partial<
      Omit<UserBusinessProfile, 'uid' | 'email' | 'role' | 'createdAt' | 'updatedAt'>
    >
  ) => {
    await updateUserBusinessProfile(user.uid, updates);
  };

  const handleSaveCustomer = async (payload: {
    name: string;
    phone: string;
    email?: string;
    currentAddress: string;
    addressNote?: string;
  }) => {
    if (editingCustomer) {
      await updateCustomerRecord(editingCustomer, payload);
    } else {
      await createCustomerRecord(user.uid, payload);
    }
    setEditingCustomer(null);
  };

  const handleDeleteCustomer = async (id: string) => {
    try {
      await deleteCustomerRecord(id);
    } catch (err) {
      setBannerError(formatReadableError(err, t.failedDeleteCustomer, locale));
    }
  };

  // The cancel dialog confirmed: issue the numbered credit note with the reason
  // and refund method the owner chose, reusing the dialog's request id on Retry.
  // Errors propagate to the dialog, which shows them and keeps the same request id.
  const handleCancelInvoice = async (body: CancelConfirmBody) => {
    if (!cancellingInvoice) return;
    const invoice =
      invoices.find((inv) => inv.id === cancellingInvoice.id) ?? cancellingInvoice;
    if (invoice.cancelled) return;
    try {
      await cancelInvoiceAtomic(invoice, payments, body);
    } catch (err) {
      // A retry after a lost response reaches an invoice this shop already
      // cancelled; the target state is already reached, so treat it as done (#71).
      if (isCancelEndState(err)) return;
      throw err;
    }
    setBannerError('');
  };

  const handleSaveItem = async (payload: {
    name: string;
    sku: string;
    category: string;
    quantity: number;
    price: number;
    lowStockThreshold: number;
    openedQuantity?: number;
  }) => {
    if (editingItem) {
      await updateInventoryItem(editingItem.id, {
        name: payload.name,
        category: payload.category,
        quantity: payload.quantity,
        price: payload.price,
        lowStockThreshold: payload.lowStockThreshold,
      }, { openedQuantity: payload.openedQuantity });
    } else {
      await createInventoryItem(user.uid, items, payload);
    }
    setEditingItem(null);
  };

  const handleAdjustQuantity = async (item: InventoryItem, delta: number) => {
    const nextQty = Math.max(0, item.quantity + delta);
    try {
      // The quantity rendered on the row the owner clicked is the expected value.
      await updateInventoryItem(
        item.id,
        { quantity: nextQty },
        { openedQuantity: item.quantity }
      );
    } catch (err) {
      setBannerError(formatReadableError(err, t.failedUpdateStock, locale));
    }
  };

  const handleDeleteItem = async (id: string) => {
    try {
      await deleteInventoryItem(id);
    } catch (err) {
      setBannerError(formatReadableError(err, t.failedDeleteItem, locale));
    }
  };

  const handleRecordPayment = async (payload: {
    invoiceId: string;
    method: PaymentMethod;
    transactionId: string;
    amount: number;
  }) => {
    await recordPaymentAtomic(user.uid, { invoices, payments }, payload);
    setSelectedInvoice(null);
  };

  const handleCreateRestockTask = async (item: InventoryItem) => {
    setBannerError('');
    setBannerNotice('');
    try {
      const token = await ensureWorkspaceSessionToken();
      const title = formatMsg(t.wsRestockTaskTitle, {
        name: item.name,
        sku: item.sku,
      });
      const notes = formatMsg(t.wsRestockTaskNotes, {
        qty: item.quantity,
        min: item.lowStockThreshold,
      });
      setAppConfirmRequest({
        title: t.wsConfirmCreateTaskTitle,
        description: t.wsConfirmCreateTaskDesc,
        items: [title, notes],
        confirmLabel: t.wsAddTask,
        cancelLabel: t.cancel,
        onConfirm: async () => {
          await createTask(token, { title, notes }, '@default');
          setBannerNotice(formatMsg(t.wsAddedGoogleTaskMsg, { title }));
        },
      });
    } catch (err) {
      setBannerError(
        formatReadableError(err, t.wsConnectFailed, locale)
      );
    }
  };

  const executeAppConfirm = async () => {
    if (!appConfirmRequest) return;
    setAppConfirmBusy(true);
    try {
      await appConfirmRequest.onConfirm();
      setAppConfirmRequest(null);
    } catch (err) {
      setAppConfirmRequest(null);
      if (err instanceof WorkspaceApiError) {
        setBannerError(err.message);
      } else {
        setBannerError(
          formatReadableError(err, 'Google Workspace request failed.', locale)
        );
      }
    } finally {
      setAppConfirmBusy(false);
    }
  };

  const resolvedSelectedCustomerEmail = selectedInvoice
    ? selectedInvoice.customerEmail ||
      customers.find(
        (c) =>
          (selectedInvoice.customerId && c.id === selectedInvoice.customerId) ||
          c.name.toLowerCase() === selectedInvoice.customerName.toLowerCase() ||
          (selectedInvoice.customerPhone &&
            c.phone === selectedInvoice.customerPhone)
      )?.email
    : undefined;

  const theme = getAccentTheme(profile?.brandAccent);

  const navItems: { id: ActiveView; label: string; icon: React.ReactNode }[] =
    filterNavViewsForLaunch(
      [
        { id: 'overview', label: t.overview, icon: <LayoutDashboard size={16} /> },
        { id: 'invoices', label: t.invoices, icon: <FileText size={16} /> },
        { id: 'customers', label: t.customers, icon: <Users size={16} /> },
        { id: 'inventory', label: t.inventory, icon: <Package size={16} /> },
        { id: 'payments', label: t.payments, icon: <CreditCard size={16} /> },
        { id: 'analytics', label: t.analytics, icon: <BarChart3 size={16} /> },
        { id: 'workspace', label: t.workspace, icon: <Layers size={16} /> },
        {
          id: 'account',
          label: t.accountAndBusiness,
          icon: <Building2 size={16} />,
        },
      ],
      profile
    );

  const menuLabel = locale === 'bn' ? 'মেনু খুলুন' : 'Open menu';
  const navLabel = locale === 'bn' ? 'প্রধান নেভিগেশন' : 'Main navigation';
  const activeTitle = navItems.find((n) => n.id === activeView)?.label || t.overview;

  const primaryAction = () => {
    if (activeView === 'overview' && !loading && profile?.onboardingCompleted) {
      return (
        <button type="button" onClick={() => setShowQuickSale(true)}
          className={`inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-semibold text-white rounded-lg whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-800 ${theme.primaryBg} ${theme.primaryHover}`}>
          <Plus size={14} aria-hidden="true" /> {locale === 'bn' ? 'দ্রুত বিক্রি' : 'Quick sale'}
        </button>
      );
    }
    if (activeView === 'customers') {
      return (
        <button
          type="button"
          onClick={() => {
            setEditingCustomer(null);
            setShowCustomerModal(true);
          }}
          className={`inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0 ${theme.primaryBg} ${theme.primaryHover}`}
        >
          <Plus size={14} /> {t.addCustomer}
        </button>
      );
    }
    if (activeView === 'inventory') {
      return (
        <button
          type="button"
          onClick={() => {
            setEditingItem(null);
            setShowItemModal(true);
          }}
          className={`inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0 ${theme.primaryBg} ${theme.primaryHover}`}
        >
          <Plus size={14} /> {t.addItem}
        </button>
      );
    }
    if (activeView === 'payments') {
      return (
        <button
          type="button"
          onClick={() => {
            setPaymentInvoiceId(undefined);
            setShowPaymentModal(true);
          }}
          className={`inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0 ${theme.primaryBg} ${theme.primaryHover}`}
        >
          <Plus size={14} /> {t.recordPayment}
        </button>
      );
    }
    if (activeView !== 'overview' && activeView !== 'invoices') return null;
    return (
      <button
        type="button"
        onClick={() => setShowCreateInvoice(true)}
        className={`inline-flex min-h-11 items-center gap-1.5 px-3 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0 ${theme.primaryBg} ${theme.primaryHover}`}
      >
        <Plus size={14} /> {t.newInvoice}
      </button>
    );
  };

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <OwnerSidebar
        navItems={navItems}
        activeView={activeView}
        onSelect={setActiveView}
        navLabel={navLabel}
        brand={t.brand}
        languageLabel={t.language}
        closeLabel={t.close}
        signOutLabel={t.signOut}
        locale={locale}
        onToggleLocale={handleToggleLocale}
        ownerName={profile?.displayName || user.displayName || t.storeOwner}
        ownerSubtitle={profile?.businessName || user.email}
        onSignOut={handleSignOut}
        navActiveBg={theme.navActiveBg}
        mobileNavOpen={mobileNavOpen}
        onCloseMobileNav={closeMobileNav}
        closeButtonRef={menuClose}
      />

      {/* Main Content */}
      <div inert={mobileNavOpen || undefined} className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar Contract: Brand/Breadcrumb — Concise Nav — 1 Primary Action */}
        <header className="min-h-16 bg-white border-b border-slate-200 px-3 sm:px-6 py-2 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-1 sm:gap-3 min-w-0">
            <button
              type="button"
              ref={menuTrigger}
              onClick={() => setMobileNavOpen(true)}
              aria-label={menuLabel}
              aria-expanded={mobileNavOpen}
              aria-controls="store-navigation"
              className="lg:hidden inline-grid size-11 shrink-0 place-items-center rounded-lg text-slate-700 hover:bg-slate-100"
            >
              <Menu size={18} />
            </button>
            <h1 ref={viewHeading} tabIndex={-1} className="text-base font-semibold text-slate-900 leading-snug">
              {activeTitle}
            </h1>
          </div>


          <div className="flex items-center shrink-0">{primaryAction()}</div>
        </header>

        <main className="flex-1 p-3 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {bannerError && (
            <div role="alert" className="mb-6 p-3.5 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg flex items-center justify-between gap-4">
              <span>{bannerError}</span>
              <button
                type="button"
                onClick={() => setBannerError('')}
                className="text-xs font-medium underline shrink-0"
              >
                {t.close}
              </button>
            </div>
          )}

          {bannerNotice && (
            <div role="status" className="mb-6 p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm rounded-lg flex items-center justify-between gap-4">
              <span>{bannerNotice}</span>
              <button
                type="button"
                onClick={() => setBannerNotice('')}
                className="text-xs font-medium underline shrink-0"
              >
                {t.close}
              </button>
            </div>
          )}

          {loading ? (
            <div className="space-y-6 animate-pulse">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-28 bg-white border border-slate-200 rounded-xl p-5"
                  />
                ))}
              </div>
              <div className="h-72 bg-white border border-slate-200 rounded-xl" />
            </div>
          ) : (
            <>
              {activeView === 'overview' && (
                <OverviewView
                  locale={locale}
                  summary={summary}
                  invoices={invoices}
                  items={items}
                  forecast={forecast}
                  onNavigate={setActiveView}
                  onSelectInvoice={setSelectedInvoice}
                  onQuickRestock={(it) => handleAdjustQuantity(it, 10)}
                  onCreateRestockTask={
                    workspaceEnabled
                      ? (it) => void handleCreateRestockTask(it)
                      : undefined
                  }
                />
              )}

              {activeView === 'invoices' && (
                <InvoicesView
                  locale={locale}
                  invoices={invoices}
                  payments={payments}
                  onOpenCreate={() => setShowCreateInvoice(true)}
                  onSelectInvoice={setSelectedInvoice}
                  onCancelInvoice={setCancellingInvoice}
                />
              )}

              {activeView === 'customers' && (
                <CustomersView
                  locale={locale}
                  customers={customers}
                  invoices={invoices}
                  onOpenAdd={() => {
                    setEditingCustomer(null);
                    setShowCustomerModal(true);
                  }}
                  onEditCustomer={(c) => {
                    setEditingCustomer(c);
                    setShowCustomerModal(true);
                  }}
                  onDeleteCustomer={handleDeleteCustomer}
                  onSelectInvoice={setSelectedInvoice}
                />
              )}

              {activeView === 'inventory' && (
                <InventoryView
                  locale={locale}
                  items={items}
                  onOpenAdd={() => {
                    setEditingItem(null);
                    setShowItemModal(true);
                  }}
                  onEditItem={(it) => {
                    setEditingItem(it);
                    setShowItemModal(true);
                  }}
                  onAdjustQuantity={handleAdjustQuantity}
                  onDeleteItem={handleDeleteItem}
                  onCreateRestockTask={
                    workspaceEnabled
                      ? (it) => void handleCreateRestockTask(it)
                      : undefined
                  }
                />
              )}

              {activeView === 'payments' && (
                <PaymentsView locale={locale} payments={payments} />
              )}

              {activeView === 'analytics' && (
                <Suspense fallback={<p className="p-4 text-sm text-slate-600">Loading…</p>}>
                  <AnalyticsView
                    locale={locale}
                    forecast={forecast}
                    items={items}
                    invoices={invoices}
                    payments={payments}
                  />
                </Suspense>
              )}

              {activeView === 'workspace' && workspaceEnabled && (
                <Suspense fallback={<p className="p-4 text-sm text-slate-600">Loading…</p>}>
                  <WorkspaceView
                    locale={locale}
                    userEmail={user.email || ''}
                    profile={profile}
                    summary={summary}
                    items={items}
                    customers={customers}
                    invoices={invoices}
                    payments={payments}
                    creditNotes={creditNotes}
                    onUpdateProfile={handleUpdateProfile}
                    onImportInventoryRows={(rows) =>
                      importInventoryItemsBatch(user.uid, items, rows)
                    }
                    onImportCustomerRows={(rows) =>
                      importCustomersBatch(user.uid, customers, rows)
                    }
                  />
                </Suspense>
              )}

              {activeView === 'account' && (
                <Suspense fallback={<p className="p-4 text-sm text-slate-600">Loading…</p>}>
                  <AccountView
                    locale={locale}
                    profile={profile}
                    items={items}
                    customers={customers}
                    invoices={invoices}
                    payments={payments}
                    creditNotes={creditNotes}
                    onUpdateProfile={handleUpdateProfile}
                    onOpenWorkspace={() => setActiveView('workspace')}
                    onSignOut={handleSignOut}
                  />
                </Suspense>
              )}
            </>
          )}
        </main>
      </div>

      {/* Modals */}
      {!loading && profile && !profile.onboardingCompleted && (
        <BusinessOnboardingModal
          locale={locale}
          profile={profile}
          onSave={handleUpdateProfile}
        />
      )}

      {showQuickSale && (
        <QuickSaleDialog
          locale={locale}
          items={items}
          customers={customers}
          // The server owns VAT for sales and stores 0 at launch (see
          // createSale in server/ledger/adminStore.ts); charging profile VAT
          // here makes expectedTotal conflict on every quick sale.
          vatRate={0}
          taxLabel={profile?.taxLabel}
          onClose={() => setShowQuickSale(false)}
          onDetailed={() => { setShowQuickSale(false); setShowCreateInvoice(true); }}
          onSubmit={handleCreateInvoice}
          onSaved={(invoice) => { setShowQuickSale(false); setSelectedInvoice(invoice); }}
        />
      )}

      {showCreateInvoice && (
        <CreateInvoiceModal
          locale={locale}
          items={items}
          customers={customers}
          defaultVatRate={profile?.defaultVatRate}
          taxLabel={profile?.taxLabel}
          onClose={() => setShowCreateInvoice(false)}
          onSubmit={handleCreateInvoice}
          onCreatedAndOpen={(inv) => setSelectedInvoice(inv)}
        />
      )}

      {showCustomerModal && (
        <CustomerFormModal
          locale={locale}
          editingCustomer={editingCustomer}
          onClose={() => {
            setShowCustomerModal(false);
            setEditingCustomer(null);
          }}
          onSubmit={handleSaveCustomer}
        />
      )}

      {selectedInvoice && (
        <InvoiceDetailModal
          locale={locale}
          invoice={invoices.find((inv) => inv.id === selectedInvoice.id) ?? selectedInvoice}
          customerEmail={resolvedSelectedCustomerEmail}
          businessProfile={profile}
          onUpdateProfile={handleUpdateProfile}
          onClose={() => setSelectedInvoice(null)}
          onRecordPayment={(inv) => {
            setSelectedInvoice(null);
            setPaymentInvoiceId(inv.id);
            setShowPaymentModal(true);
          }}
        />
      )}

      {showItemModal && (
        <ItemFormModal
          locale={locale}
          editingItem={editingItem}
          onClose={() => {
            setShowItemModal(false);
            setEditingItem(null);
          }}
          onSubmit={handleSaveItem}
        />
      )}

      {cancellingInvoice && (
        <CancelInvoiceDialog
          locale={locale}
          invoice={invoices.find((inv) => inv.id === cancellingInvoice.id) ?? cancellingInvoice}
          collected={collectedOnInvoice(
            invoices.find((inv) => inv.id === cancellingInvoice.id) ?? cancellingInvoice,
            payments
          )}
          onClose={() => setCancellingInvoice(null)}
          onConfirm={handleCancelInvoice}
        />
      )}

      {showPaymentModal && (
        <RecordPaymentModal
          locale={locale}
          unpaidInvoices={invoices.filter((inv) => !inv.paid)}
          initialInvoiceId={paymentInvoiceId}
          onClose={() => {
            setShowPaymentModal(false);
            setPaymentInvoiceId(undefined);
          }}
          onSubmit={handleRecordPayment}
          onSettledOpenInvoice={(invId) => {
            const target = invoices.find((i) => i.id === invId);
            if (target) {
              setSelectedInvoice(target);
            }
          }}
        />
      )}

      {appConfirmRequest && (
        <WorkspaceConfirmModal
          locale={locale}
          request={appConfirmRequest}
          busy={appConfirmBusy}
          onCancel={() => {
            if (!appConfirmBusy) setAppConfirmRequest(null);
          }}
          onConfirm={() => void executeAppConfirm()}
        />
      )}
    </div>
  );
};

export default App;
