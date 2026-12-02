import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Minus,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { InventoryItem, Locale } from '../types';
import { formatBDT, TRANSLATIONS } from '../i18n';

interface InventoryViewProps {
  locale: Locale;
  items: InventoryItem[];
  onOpenAdd: () => void;
  onEditItem: (item: InventoryItem) => void;
  onAdjustQuantity: (item: InventoryItem, delta: number) => void;
  onDeleteItem: (id: string) => void;
  onCreateRestockTask?: (item: InventoryItem) => void;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  locale,
  items,
  onOpenAdd,
  onEditItem,
  onAdjustQuantity,
  onDeleteItem,
  onCreateRestockTask,
}) => {
  const t = TRANSLATIONS[locale];
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'low' | 'healthy'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const it of items) {
      const cat = it.category.trim() || 'General';
      counts.set(cat, (counts.get(cat) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [items]);

  const effectiveCategory =
    categoryFilter === 'all' || categories.some(([cat]) => cat === categoryFilter)
      ? categoryFilter
      : 'all';

  const hasAnyFilter = Boolean(
    search.trim() || filter !== 'all' || effectiveCategory !== 'all'
  );

  const clearAllFilters = () => {
    setSearch('');
    setFilter('all');
    setCategoryFilter('all');
  };

  const filtered = items.filter((it) => {
    const isLow = it.quantity <= it.lowStockThreshold;
    if (filter === 'low' && !isLow) return false;
    if (filter === 'healthy' && isLow) return false;
    const itemCategory = it.category.trim() || 'General';
    if (effectiveCategory !== 'all' && itemCategory !== effectiveCategory) {
      return false;
    }
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      it.name.toLowerCase().includes(q) ||
      it.sku.toLowerCase().includes(q) ||
      itemCategory.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search
            size={15}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.searchInventory}
            aria-label={t.searchInventory}
            className="w-full pl-9 pr-9 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label={t.clearSearch}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={effectiveCategory}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label={t.category}
            className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-emerald-600"
          >
            <option value="all">
              {t.allCategories} ({items.length})
            </option>
            {categories.map(([cat, count]) => (
              <option key={cat} value={cat}>
                {cat} ({count})
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === 'all'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.all}
            </button>
            <button
              type="button"
              onClick={() => setFilter('low')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === 'low'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.lowStock}
            </button>
            <button
              type="button"
              onClick={() => setFilter('healthy')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === 'healthy'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.inStock}
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenAdd}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 whitespace-nowrap shrink-0"
          >
            <Plus size={14} /> {t.addItem}
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm text-slate-500">{t.noInventory}</p>
            <div className="flex items-center justify-center gap-3">
              {hasAnyFilter && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  {t.clearFilters}
                </button>
              )}
              <button
                type="button"
                onClick={onOpenAdd}
                className="px-4 py-2 text-xs font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700"
              >
                {t.addFirstItem}
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/60 text-left text-xs text-slate-500">
                  <th className="py-3 px-5 font-medium">{t.sku}</th>
                  <th className="py-3 px-4 font-medium">Product</th>
                  <th className="py-3 px-4 font-medium">{t.category}</th>
                  <th className="py-3 px-4 font-medium text-right">{t.unitPrice}</th>
                  <th className="py-3 px-4 font-medium text-right">{t.quantity}</th>
                  <th className="py-3 px-4 font-medium text-right">{t.stockValue}</th>
                  <th className="py-3 px-4 font-medium">{t.status}</th>
                  <th className="py-3 px-5 font-medium text-right">{t.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((it) => {
                  const isLow = it.quantity <= it.lowStockThreshold;
                  return (
                    <tr key={it.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-5 font-mono text-xs text-slate-600 whitespace-nowrap">
                        {it.sku}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900">{it.name}</td>
                      <td className="py-3 px-4 text-xs text-slate-500">{it.category}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {formatBDT(it.price)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onAdjustQuantity(it, -1)}
                            disabled={it.quantity <= 0}
                            aria-label="Decrease stock"
                            className="p-1 text-slate-500 hover:text-slate-900 border border-slate-200 rounded hover:bg-white disabled:opacity-30"
                          >
                            <Minus size={12} />
                          </button>
                          <span className="w-8 text-center font-mono tabular-nums font-medium text-slate-900">
                            {it.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => onAdjustQuantity(it, 1)}
                            aria-label="Increase stock"
                            className="p-1 text-slate-500 hover:text-slate-900 border border-slate-200 rounded hover:bg-white"
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatBDT(it.quantity * it.price)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {isLow ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
                            <AlertTriangle size={13} /> {t.lowStock}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2 size={13} /> {t.inStock}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {isLow && onCreateRestockTask && (
                            <button
                              type="button"
                              onClick={() => onCreateRestockTask(it)}
                              className="px-2 py-1 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md hover:bg-amber-100 mr-1"
                            >
                              {t.addRestockTask}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onEditItem(it)}
                            title={t.edit}
                            className="p-1.5 text-slate-500 hover:text-emerald-700 rounded-md hover:bg-slate-100"
                          >
                            <Edit3 size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteItem(it.id)}
                            title={t.delete}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded-md hover:bg-slate-100"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
