import React from 'react';
import {
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  HardDriveUpload,
  Link2,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { formatBDT } from '../../i18n';
import { useWorkspace } from './WorkspaceContext';

export const WorkspaceSheetsPanel: React.FC = () => {
  const {
    t,
    theme,
    profile,
    onImportCustomerRows,
    sheetMeta,
    sheetIdInput,
    setSheetIdInput,
    selectedImportTab,
    setSelectedImportTab,
    importTarget,
    setImportTarget,
    sheetPreviewRows,
    setSheetPreviewRows,
    sheetCustomerPreviewRows,
    setSheetCustomerPreviewRows,
    driveFiles,
    inspectingFileId,
    handleUnifiedInvoiceBackup,
    handleSyncToSheet,
    handleCreateMasterSheet,
    handleLinkExistingSheet,
    handlePreviewSheetImport,
    handleImportPreviewedItems,
    handleImportPreviewedCustomers,
    handleEnsureFolder,
    handleUploadDriveBackup,
    handleInspectDriveBackup,
    handleDeleteDriveFile,
  } = useWorkspace();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Google Sheets Sync & Import */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
              <FileSpreadsheet size={18} />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                {t.wsSheetsTitle}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {t.wsSheetsDesc}
              </p>
            </div>
          </div>
          {sheetMeta && (
            <a
              href={sheetMeta.spreadsheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 underline whitespace-nowrap shrink-0"
            >
              Open <ExternalLink size={12} />
            </a>
          )}
        </div>

        {sheetMeta ? (
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {sheetMeta.title}
                </p>
                <p className="text-xs text-slate-500 font-mono mt-0.5">
                  ID: {sheetMeta.spreadsheetId} · Tabs:{' '}
                  {sheetMeta.sheets.map((s) => s.title).join(', ')}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleUnifiedInvoiceBackup}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
              >
                <HardDriveUpload size={13} /> {t.wsBackupAllInvoices}
              </button>
              <button
                type="button"
                onClick={handleSyncToSheet}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 bg-white rounded-lg hover:bg-slate-50"
              >
                <RefreshCw size={13} /> {t.wsSyncNow}
              </button>
              <button
                type="button"
                onClick={handleCreateMasterSheet}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 bg-white rounded-lg hover:bg-slate-50"
              >
                <Plus size={13} /> {t.wsCreateSheet}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleUnifiedInvoiceBackup}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
            >
              <HardDriveUpload size={14} /> {t.wsBackupAllInvoices}
            </button>
            <button
              type="button"
              onClick={handleCreateMasterSheet}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 bg-white rounded-lg hover:bg-slate-50"
            >
              <Plus size={14} /> {t.wsCreateSheet}
            </button>
          </div>
        )}

        <form
          onSubmit={handleLinkExistingSheet}
          className="flex flex-wrap items-end gap-2 pt-2 border-t border-slate-100"
        >
          <div className="flex-1 min-w-[200px]">
            <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="ws-sheet-id">
              {t.wsLinkExistingSheet}
            </label>
            <input
              id="ws-sheet-id"
              type="text"
              value={sheetIdInput}
              onChange={(e) => setSheetIdInput(e.target.value)}
              placeholder="Paste Spreadsheet ID"
              className={`w-full px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono focus:outline-none ${theme.ringFocus}`}
            />
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
          >
            <Link2 size={13} /> {t.wsLinkSheetBtn}
          </button>
        </form>

        {sheetMeta && sheetMeta.sheets.length > 0 && (
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-800">
                {t.wsImportCustomersTitle}
              </p>
              <div className="inline-flex p-0.5 bg-slate-100 rounded-lg text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setImportTarget('inventory');
                    setSheetCustomerPreviewRows([]);
                  }}
                  className={`px-2.5 py-1 rounded-md font-medium ${
                    importTarget === 'inventory'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  {t.wsImportTargetInventory}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImportTarget('customers');
                    setSheetPreviewRows([]);
                  }}
                  className={`px-2.5 py-1 rounded-md font-medium ${
                    importTarget === 'customers'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  {t.wsImportTargetCustomers}
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Worksheet"
                value={selectedImportTab}
                onChange={(e) => {
                  const nextTab = e.target.value;
                  setSelectedImportTab(nextTab);
                  if (nextTab.toLowerCase().includes('customer')) {
                    setImportTarget('customers');
                  } else if (nextTab.toLowerCase().includes('inventory')) {
                    setImportTarget('inventory');
                  }
                }}
                className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                {sheetMeta.sheets.map((s) => (
                  <option key={s.sheetId} value={s.title}>
                    {s.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handlePreviewSheetImport}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                {t.wsPreviewRows}
              </button>
              {sheetPreviewRows.length > 0 && (
                <button
                  type="button"
                  onClick={handleImportPreviewedItems}
                  className={`px-3.5 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
                >
                  Import {sheetPreviewRows.length} SKU(s)
                </button>
              )}
              {sheetCustomerPreviewRows.length > 0 && onImportCustomerRows && (
                <button
                  type="button"
                  onClick={handleImportPreviewedCustomers}
                  className={`px-3.5 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
                >
                  Import {sheetCustomerPreviewRows.length} Customer(s)
                </button>
              )}
            </div>

            {sheetPreviewRows.length > 0 && (
              <div className="border border-slate-200 rounded-lg overflow-hidden max-h-48 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 text-left">
                    <tr>
                      <th className="px-3 py-2 font-medium">SKU</th>
                      <th className="px-3 py-2 font-medium">Name</th>
                      <th className="px-3 py-2 font-medium text-right">
                        Qty
                      </th>
                      <th className="px-3 py-2 font-medium text-right">
                        Price
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sheetPreviewRows.map((row, idx) => (
                      <tr key={`${row.sku}-${idx}`}>
                        <td className="px-3 py-2 font-mono">
                          {row.sku}
                        </td>
                        <td className="px-3 py-2">{row.name}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {row.quantity}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatBDT(row.price)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {sheetCustomerPreviewRows.length > 0 && (
              <div className="border border-slate-200 rounded-lg overflow-hidden max-h-48 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 text-left">
                    <tr>
                      <th className="px-3 py-2 font-medium">{t.customer}</th>
                      <th className="px-3 py-2 font-medium">{t.phone}</th>
                      <th className="px-3 py-2 font-medium">{t.email}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sheetCustomerPreviewRows.map((row, idx) => (
                      <tr key={`${row.name}-${idx}`}>
                        <td className="px-3 py-2 font-medium">{row.name}</td>
                        <td className="px-3 py-2 font-mono">
                          {row.phone || '—'}
                        </td>
                        <td className="px-3 py-2">
                          {row.email || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Google Drive Folder & Files */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
          <div className="p-2 bg-slate-100 text-slate-700 rounded-lg shrink-0">
            <FolderOpen size={18} />
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {t.wsDriveTitle}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {t.wsDriveDesc}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleEnsureFolder}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
          >
            <FolderOpen size={14} /> {t.wsEnsureFolder}
          </button>
          <button
            type="button"
            onClick={handleUploadDriveBackup}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white rounded-lg ${theme.primaryBg} ${theme.primaryHover}`}
          >
            <HardDriveUpload size={14} /> {t.wsUploadBackup}
          </button>
        </div>

        {profile?.driveFolderId && (
          <p className="text-xs text-slate-500 font-mono">
            Records Folder ID: {profile.driveFolderId}
          </p>
        )}

        <div className="border-t border-slate-100 pt-4 space-y-2.5">
          <h4 className="text-xs font-semibold text-slate-700">
            {t.wsRecentDriveFiles} ({driveFiles.length})
          </h4>
          {driveFiles.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              {t.wsNoDriveFiles}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {driveFiles.map((file) => {
                const isJsonBackup =
                  file.name.toLowerCase().endsWith('.json') ||
                  file.mimeType.includes('json');
                return (
                  <div
                    key={file.id}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 truncate">
                        {file.name}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                        {file.mimeType.includes('spreadsheet')
                          ? 'Sheet'
                          : file.mimeType.includes('document')
                          ? 'Doc'
                          : file.mimeType.includes('folder')
                          ? 'Folder'
                          : file.mimeType.includes('pdf')
                          ? 'PDF'
                          : 'Backup JSON'}
                        {file.modifiedTime
                          ? ` · ${file.modifiedTime.slice(0, 10)}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {isJsonBackup && (
                        <button
                          type="button"
                          disabled={inspectingFileId === file.id}
                          onClick={() => handleInspectDriveBackup(file)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 border border-emerald-200 bg-emerald-50 rounded-md hover:bg-emerald-100 disabled:opacity-50"
                        >
                          <RotateCcw size={11} />
                          {inspectingFileId === file.id
                            ? '...'
                            : t.wsInspectBackup}
                        </button>
                      )}
                      {file.webViewLink && (
                        <a
                          href={file.webViewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded-md hover:bg-slate-50"
                        >
                          Open
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteDriveFile(file)}
                        aria-label={`${t.delete} ${file.name}`}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-md hover:bg-red-50"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
