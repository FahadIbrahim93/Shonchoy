import React from 'react';
import { Globe, LogOut, X } from 'lucide-react';
import type { ActiveView, Locale } from '../types';

export type OwnerNavItem = { id: ActiveView; label: string; icon: React.ReactNode };

interface OwnerSidebarProps {
  navItems: OwnerNavItem[];
  activeView: ActiveView;
  onSelect: (view: ActiveView) => void;
  navLabel: string;
  brand: string;
  languageLabel: string;
  closeLabel: string;
  signOutLabel: string;
  locale: Locale;
  onToggleLocale: (next: Locale) => void;
  ownerName: string | null;
  ownerSubtitle: string | null;
  onSignOut: () => void;
  navActiveBg: string;
  mobileNavOpen: boolean;
  onCloseMobileNav: (destination?: 'trigger' | 'heading') => void;
  closeButtonRef: React.RefObject<HTMLButtonElement | null>;
}

export const OwnerSidebar: React.FC<OwnerSidebarProps> = ({
  navItems,
  activeView,
  onSelect,
  navLabel,
  brand,
  languageLabel,
  closeLabel,
  signOutLabel,
  locale,
  onToggleLocale,
  ownerName,
  ownerSubtitle,
  onSignOut,
  navActiveBg,
  mobileNavOpen,
  onCloseMobileNav,
  closeButtonRef,
}) => {
  const navigate = (view: ActiveView) => {
    onSelect(view);
    if (mobileNavOpen) onCloseMobileNav('heading');
  };

  return (
    <>
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => onCloseMobileNav()}
        />
      )}

      <aside
        id="store-navigation"
        role={mobileNavOpen ? 'dialog' : undefined}
        aria-modal={mobileNavOpen || undefined}
        aria-label={navLabel}
        onKeyDown={(event) => {
          if (!mobileNavOpen) return;
          if (event.key === 'Escape') {
            event.preventDefault();
            onCloseMobileNav();
          }
          if (event.key !== 'Tab') return;
          const controls = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')
          ).filter((control) => control.getClientRects().length > 0);
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first && last) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last && first) {
            event.preventDefault();
            first.focus();
          }
        }}
        className={`fixed inset-y-0 left-0 z-50 w-64 max-w-[calc(100%-2rem)] bg-slate-900 text-slate-100 flex flex-col overflow-y-auto overscroll-contain lg:visible ${
          mobileNavOpen ? 'visible' : 'invisible'
        }`}
      >
        <div className="min-h-16 px-4 flex shrink-0 items-center justify-between border-b border-slate-800">
          <a
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              navigate('overview');
            }}
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            {brand}
          </a>
          <button
            type="button"
            ref={closeButtonRef}
            onClick={() => onCloseMobileNav()}
            aria-label={closeLabel}
            className="lg:hidden inline-grid size-11 place-items-center rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <nav aria-label={navLabel} className="flex-1 px-3 py-3 space-y-1">
          {navItems.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full min-h-11 flex items-center gap-3 px-3.5 py-2 rounded-lg text-left text-sm font-medium transition-colors ${
                  isActive ? navActiveBg : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-4">
          <div>
            <div className="flex items-center gap-1.5 text-xs text-slate-400 mb-2 px-1">
              <Globe size={13} />
              <span>{languageLabel}</span>
            </div>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => onToggleLocale('en')}
                aria-pressed={locale === 'en'}
                className={`min-h-11 text-xs font-medium rounded-md transition-colors ${
                  locale === 'en' ? 'bg-slate-900 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => onToggleLocale('bn')}
                aria-pressed={locale === 'bn'}
                className={`min-h-11 text-xs font-medium rounded-md transition-colors ${
                  locale === 'bn' ? 'bg-slate-900 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                বাংলা
              </button>
            </div>
          </div>

          <div className="px-1 flex items-center justify-between gap-2 text-xs text-slate-400">
            <button
              type="button"
              onClick={() => navigate('account')}
              className="min-w-0 text-left hover:text-white transition-colors"
            >
              <p className="font-medium text-slate-200 truncate">{ownerName}</p>
              <p className="text-slate-400 truncate">{ownerSubtitle}</p>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              title={signOutLabel}
              aria-label={signOutLabel}
              className="inline-grid size-11 place-items-center text-slate-300 hover:text-white rounded-md hover:bg-slate-800 shrink-0"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
