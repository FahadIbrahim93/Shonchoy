import React from 'react';
import {
  CheckCircle2,
  ExternalLink,
  RefreshCw,
  X,
} from 'lucide-react';
import type {
  CreditNote,
  Customer,
  InventoryItem,
  Invoice,
  Locale,
  Payment,
  ShonchoySummary,
  UserBusinessProfile,
} from '../../types';
import { WORKSPACE_SCOPE_CATALOG } from '../../services/googleWorkspaceAuth';
import type { ImportResult } from '../../services/importSummary';
import { GoogleSignInButton } from '../GoogleSignInButton';
import { WorkspaceConfirmModal } from '../WorkspaceConfirmModal';
import {
  WorkspaceProvider,
  type WorkspaceTab,
} from './WorkspaceContext';
import { WorkspaceSheetsPanel } from './WorkspaceSheetsPanel';
import { WorkspaceDocsPanel } from './WorkspaceDocsPanel';
import { WorkspaceCommsPanel } from './WorkspaceCommsPanel';
import { useWorkspaceController } from './useWorkspaceController';

interface WorkspaceViewProps {
  locale: Locale;
  userEmail: string;
  profile: UserBusinessProfile | null;
  summary: ShonchoySummary;
  items: InventoryItem[];
  customers: Customer[];
  invoices: Invoice[];
  payments: Payment[];
  creditNotes?: CreditNote[];
  onUpdateProfile: (
    updates: Partial<
      Omit<UserBusinessProfile, 'uid' | 'email' | 'role' | 'createdAt' | 'updatedAt'>
    >
  ) => Promise<void>;
  onImportInventoryRows: (
    rows: {
      name: string;
      sku: string;
      category: string;
      quantity: number;
      price: number;
      lowStockThreshold: number;
    }[]
  ) => Promise<ImportResult>;
  onImportCustomerRows?: (
    rows: {
      name: string;
      phone?: string;
      email?: string;
      currentAddress?: string;
    }[]
  ) => Promise<{ createdCount: number; skippedCount: number }>;
}

export const WorkspaceView: React.FC<WorkspaceViewProps> = ({
  locale,
  userEmail,
  profile,
  summary,
  items,
  customers,
  invoices,
  payments,
  creditNotes = [],
  onUpdateProfile,
  onImportInventoryRows,
  onImportCustomerRows,
}) => {
  const {
    workspaceValue,
    accessToken,
    connecting,
    activeTab,
    setActiveTab,
    feedback,
    error,
    setError,
    confirmRequest,
    confirmBusy,
    loadingWorkspaceData,
    loadTabWorkspaceData,
    handleConnectWorkspace,
    executeConfirmed,
    setConfirmRequest,
    inspectedBackup,
    setInspectedBackup,
    theme,
    t,
    onImportCustomerRows: importCustomers,
    restoreFullLedger,
    handleRestoreCustomersFromBackup,
    handleRestoreInventoryFromBackup,
  } = useWorkspaceController({
    locale,
    profile,
    summary,
    items,
    customers,
    invoices,
    payments,
    creditNotes,
    onUpdateProfile,
    onImportInventoryRows,
    onImportCustomerRows,
  });

  return (
    <WorkspaceProvider value={workspaceValue}>
    <div className="space-y-6">
      {/* Connection Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">
              {t.wsTitle}
            </h2>
            <p className="text-xs text-slate-500">
              {userEmail} ·{' '}
              {accessToken ? t.wsConnectedState : t.wsDisconnectedState}
            </p>
            <p className="text-[11px] text-slate-500">
              {t.wsScopesConfiguredLabel}:{' '}
              {WORKSPACE_SCOPE_CATALOG.map((s) => s.product).join(' · ')}
            </p>
          </div>

          <div className="flex items-center gap-3">
            {accessToken ? (
              <button
                type="button"
                onClick={() =>
                  void loadTabWorkspaceData(accessToken, activeTab, {
                    force: true,
                  })
                }
                disabled={loadingWorkspaceData}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  size={14}
                  className={loadingWorkspaceData ? 'animate-spin' : ''}
                />
                {t.wsRefreshData}
              </button>
            ) : (
              <GoogleSignInButton
                label={connecting ? t.authSigningIn : t.wsConnectButton}
                disabled={connecting}
                onClick={handleConnectWorkspace}
              />
            )}
          </div>
        </div>
      </section>

      {!accessToken && (
        <div className="p-3.5 bg-slate-50 border border-slate-200 text-slate-700 text-xs rounded-lg flex flex-wrap items-center justify-between gap-3">
          <span>{t.wsConnectPrompt}</span>
          <GoogleSignInButton
            label={connecting ? t.authSigningIn : t.wsConnectButton}
            disabled={connecting}
            onClick={handleConnectWorkspace}
          />
        </div>
      )}

      {feedback && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm rounded-lg flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={16} className="shrink-0" />
            <span>{feedback.text}</span>
          </div>
          {feedback.linkUrl && (
            <a
              href={feedback.linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold underline shrink-0"
            >
              {feedback.linkLabel || 'Open'} <ExternalLink size={12} />
            </a>
          )}
        </div>
      )}

      {error && (
        <div className="p-3.5 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            className="text-xs font-medium underline shrink-0"
          >
            {t.close}
          </button>
        </div>
      )}

      {/* Workspace Ecosystem Segmented Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
        {(
          [
            { id: 'sheetsDrive', label: t.wsTabSheetsDrive },
            { id: 'docs', label: t.wsTabDocs },
            { id: 'comms', label: t.wsTabComms },
          ] as { id: WorkspaceTab; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'sheetsDrive' && <WorkspaceSheetsPanel />}
      {activeTab === 'docs' && <WorkspaceDocsPanel />}
      {activeTab === 'comms' && <WorkspaceCommsPanel />}

      {/* Drive Backup Snapshot Inspector Modal */}
      {inspectedBackup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setInspectedBackup(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl w-full max-w-lg shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {t.wsRestoreBackupTitle}
                </h3>
                <p className="text-xs text-slate-500 font-mono mt-0.5">
                  {inspectedBackup.fileName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedBackup(null)}
                aria-label={t.close}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {inspectedBackup.snapshot.exportedAt && (
                <p className="text-xs text-slate-600 font-mono">
                  Exported: {inspectedBackup.snapshot.exportedAt.slice(0, 19).replace('T', ' ')}
                </p>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                <div>
                  <span className="text-slate-500 block">{t.invoices}</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {inspectedBackup.snapshot.invoicesCount}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">{t.customers}</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {inspectedBackup.snapshot.customers.length}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">{t.inventory}</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {inspectedBackup.snapshot.items.length}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">{t.payments}</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {inspectedBackup.snapshot.paymentsCount}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5 pt-2">
                <button type="button" onClick={restoreFullLedger} className="px-3 py-2 border rounded-lg">
                  {locale === 'bn' ? 'সম্পূর্ণ হিসাব ফেরান' : 'Restore full ledger'}
                </button>
                {inspectedBackup.snapshot.customers.length > 0 &&
                  importCustomers && (
                    <button
                      type="button"
                      onClick={handleRestoreCustomersFromBackup}
                      className={`px-3.5 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
                    >
                      {t.wsRestoreCustomers} (
                      {inspectedBackup.snapshot.customers.length})
                    </button>
                  )}
                {inspectedBackup.snapshot.items.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRestoreInventoryFromBackup}
                    className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
                  >
                    {t.wsRestoreInventory} (
                    {inspectedBackup.snapshot.items.length})
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {confirmRequest && (
        <WorkspaceConfirmModal
          request={confirmRequest}
          busy={confirmBusy}
          onCancel={() => {
            if (!confirmBusy) setConfirmRequest(null);
          }}
          onConfirm={() => void executeConfirmed()}
        />
      )}
    </div>
    </WorkspaceProvider>
  );
};
