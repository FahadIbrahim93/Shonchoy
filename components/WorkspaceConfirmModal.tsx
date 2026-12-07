import React from 'react';
import { AlertTriangle, ShieldCheck, X } from 'lucide-react';
import type { Locale } from '../types';
import { TRANSLATIONS } from '../i18n';

export interface WorkspaceConfirmRequest {
  title: string;
  description: string;
  items?: string[];
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => Promise<void>;
}

interface WorkspaceConfirmModalProps {
  locale?: Locale;
  request: WorkspaceConfirmRequest;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const WorkspaceConfirmModal: React.FC<WorkspaceConfirmModalProps> = ({
  locale = 'en',
  request,
  busy,
  onCancel,
  onConfirm,
}) => {
  const t = TRANSLATIONS[locale];
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workspace-confirm-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-2.5">
            <div
              className={`p-2 rounded-lg shrink-0 ${
                request.destructive
                  ? 'bg-red-50 text-red-700'
                  : 'bg-slate-100 text-slate-800'
              }`}
            >
              {request.destructive ? (
                <AlertTriangle size={18} />
              ) : (
                <ShieldCheck size={18} />
              )}
            </div>
            <h3
              id="workspace-confirm-title"
              className="text-base font-semibold text-slate-900"
            >
              {request.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label={t.close}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 disabled:opacity-40"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-sm text-slate-700 leading-relaxed">
            {request.description}
          </p>

          {request.items && request.items.length > 0 && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 max-h-48 overflow-y-auto space-y-1.5">
              {request.items.map((line, idx) => (
                <p
                  key={idx}
                  className="text-xs text-slate-700 font-mono break-words"
                >
                  {line}
                </p>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40"
            >
              {request.cancelLabel || t.cancel}
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={busy}
              className={`px-4 py-2 text-xs font-medium text-white rounded-lg disabled:opacity-50 ${
                request.destructive
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-slate-900 hover:bg-slate-800'
              }`}
            >
              {busy ? t.processing : request.confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
