


import React, { useState } from 'react';
import {
  X,
} from 'lucide-react';
import type {
  InventoryItem,
  Locale,
} from '../../types';
import { TRANSLATIONS } from '../../i18n';
import { errorMessage } from '../../services/ledgerErrors';









interface ItemFormModalProps {
  locale: Locale;
  editingItem: InventoryItem | null;
  onClose: () => void;
  onSubmit: (payload: {
    name: string;
    sku: string;
    category: string;
    quantity: number;
    price: number;
    lowStockThreshold: number;
    /** Quantity shown when the edit form opened (stock-count compare-and-set). */
    openedQuantity?: number;
  }) => Promise<void>;
}

export const ItemFormModal: React.FC<ItemFormModalProps> = ({
  locale,
  editingItem,
  onClose,
  onSubmit,
}) => {
  const t = TRANSLATIONS[locale];
  const [name, setName] = useState(editingItem?.name || '');
  const [sku, setSku] = useState(editingItem?.sku || '');
  const [category, setCategory] = useState(editingItem?.category || 'Staples');
  const [quantity, setQuantity] = useState(editingItem?.quantity ?? 20);
  const [price, setPrice] = useState(editingItem?.price ?? 500);
  const [lowStockThreshold, setLowStockThreshold] = useState(
    editingItem?.lowStockThreshold ?? 10
  );
  // Captured once, when the form opens. The live items listener may update
  // the stored quantity while the form is open; that must not become the
  // expected value, or a count could silently overwrite a sale.
  const [openedQuantity] = useState<number | undefined>(() =>
    editingItem ? Number(editingItem.quantity) : undefined
  );
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim() || !sku.trim()) {
      setError(t.itemNameSkuRequired);
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({
        name: name.trim(),
        sku: sku.trim().toUpperCase(),
        category: category.trim() || 'General',
        quantity: Math.max(0, Number(quantity)),
        price: Math.max(0.01, Number(price)),
        lowStockThreshold: Math.max(1, Number(lowStockThreshold)),
        openedQuantity,
      });
      onClose();
    } catch (err) {
      setError(errorMessage(err, locale, t.failedSaveItem));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 className="text-lg font-semibold text-slate-900">
            {editingItem ? t.edit : t.addItem}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="item-name">
              {t.itemName} *
            </label>
            <input
              id="item-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t.itemNamePlaceholder}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="item-sku">
                {t.sku} *
              </label>
              <input
                id="item-sku"
                type="text"
                required
                disabled={Boolean(editingItem)}
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="SHN-RICE-025"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="item-category">
                {t.category}
              </label>
              <input
                id="item-category"
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder={t.itemCategoryPlaceholder}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="item-quantity">
                {t.quantity}
              </label>
              <input
                id="item-quantity"
                type="number"
                min={0}
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="item-price">
                {t.priceLabel}
              </label>
              <input
                id="item-price"
                type="number"
                min={1}
                step={0.5}
                value={price}
                onChange={(e) => setPrice(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="item-alert-min">
                {t.alertMin}
              </label>
              <input
                id="item-alert-min"
                type="number"
                min={1}
                value={lowStockThreshold}
                onChange={(e) => setLowStockThreshold(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50"
            >
              {submitting ? '...' : t.save}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

