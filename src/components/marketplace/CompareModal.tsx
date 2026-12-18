import React from 'react';
import { GitCompareArrows, ShoppingBag, Star, X } from 'lucide-react';
import { CATEGORY_LABELS, t } from '../../i18n/translations';
import { resolveProductImage } from '../../data/catalogAssets';
import {
  formatBDT,
  getEffectiveProductPrice,
  type Deal,
  type Language,
  type Product,
} from '../../types';

interface CompareBarProps {
  lang: Language;
  compareProducts: Product[];
  onRemoveCompare: (productId: string) => void;
  onClearCompare: () => void;
  onOpenCompareModal: () => void;
}

export const CompareBar: React.FC<CompareBarProps> = ({
  lang,
  compareProducts,
  onRemoveCompare,
  onClearCompare,
  onOpenCompareModal,
}) => {
  const copy = t(lang);
  if (compareProducts.length === 0) return null;

  return (
    <div className="fixed bottom-14 lg:bottom-4 left-1/2 -translate-x-1/2 z-40 w-[94vw] max-w-2xl bg-[#0B1F3A] text-white border border-white/15 rounded-xl p-3 shadow-2xl flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 flex-wrap">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#EAB308]">
          <GitCompareArrows className="w-4 h-4" />
          <span>
            {copy.compareBarTitle} ({compareProducts.length}/3)
          </span>
        </span>
        <div className="flex items-center gap-2">
          {compareProducts.map((p) => (
            <div
              key={p.id}
              className="inline-flex items-center gap-1.5 px-2 py-1 bg-[#132B4D] rounded-lg text-[11px] max-w-[140px]"
            >
              <span className="truncate">{lang === 'bn' ? p.nameBn : p.nameEn}</span>
              <button
                type="button"
                onClick={() => onRemoveCompare(p.id)}
                className="text-slate-300 hover:text-white shrink-0 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2 ml-auto">
        <button
          type="button"
          onClick={onClearCompare}
          className="px-2.5 py-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
        >
          {copy.clearCompare}
        </button>
        <button
          type="button"
          onClick={onOpenCompareModal}
          className="btn-tactile px-3.5 py-1.5 bg-[#EAB308] text-[#0B1F3A] text-xs font-bold rounded-lg hover:bg-[#CA8A04] cursor-pointer"
        >
          {copy.compareNow}
        </button>
      </div>
    </div>
  );
};

interface CompareModalProps {
  open: boolean;
  lang: Language;
  compareProducts: Product[];
  deals: Deal[];
  ratingMap: Record<string, { avg: number; count: number }>;
  onClose: () => void;
  onRemoveCompare: (productId: string) => void;
  onAddToCart: (product: Product) => void;
}

export const CompareModal: React.FC<CompareModalProps> = ({
  open,
  lang,
  compareProducts,
  deals,
  ratingMap,
  onClose,
  onRemoveCompare,
  onAddToCart,
}) => {
  const copy = t(lang);
  if (!open || compareProducts.length === 0) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-in bg-white border border-slate-200 rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto shadow-2xl"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-[#0B1F3A] text-white">
          <h2 className="text-base font-bold inline-flex items-center gap-2">
            <GitCompareArrows className="w-5 h-5 text-[#EAB308]" />
            <span>{copy.compareBarTitle}</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-x-auto p-5">
          <table className="w-full text-left border-collapse min-w-[540px]">
            <thead>
              <tr>
                <th className="py-3 px-3 text-xs font-bold text-slate-500 w-36 border-b border-slate-200">
                  {lang === 'bn' ? 'বৈশিষ্ট্য' : 'Feature'}
                </th>
                {compareProducts.map((prod) => {
                  const img = resolveProductImage(prod.imageUrl);
                  return (
                    <th key={prod.id} className="py-3 px-3 border-b border-slate-200 align-top">
                      <div className="space-y-2 relative">
                        <button
                          type="button"
                          onClick={() => onRemoveCompare(prod.id)}
                          aria-label="Remove from compare"
                          className="absolute top-1 right-1 p-1 bg-white/90 rounded text-slate-500 hover:text-red-600 shadow-xs cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                        <div className="aspect-[4/3] w-full max-w-[180px] rounded-lg overflow-hidden bg-slate-100 border border-slate-200">
                          {img && (
                            <img
                              src={img}
                              alt={lang === 'bn' ? prod.nameBn : prod.nameEn}
                              className="w-full h-full object-cover"
                            />
                          )}
                        </div>
                        <p className="text-sm font-bold text-[#0B1F3A]">
                          {lang === 'bn' ? prod.nameBn : prod.nameEn}
                        </p>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
              <tr>
                <td className="py-3 px-3 font-semibold text-slate-500">{copy.brandsLabel}</td>
                {compareProducts.map((p) => (
                  <td key={p.id} className="py-3 px-3 font-medium text-slate-800">
                    {p.brand || 'Asfi Telecom'}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 px-3 font-semibold text-slate-500">{copy.categoriesMenu}</td>
                {compareProducts.map((p) => (
                  <td key={p.id} className="py-3 px-3 text-slate-700">
                    {lang === 'bn'
                      ? CATEGORY_LABELS[p.category].bn
                      : CATEGORY_LABELS[p.category].en}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 px-3 font-semibold text-slate-500">
                  {lang === 'bn' ? 'দাম' : 'Price'}
                </td>
                {compareProducts.map((p) => {
                  const eff = getEffectiveProductPrice(p, deals);
                  return (
                    <td key={p.id} className="py-3 px-3">
                      <span className="font-mono-num font-bold text-[#0B1F3A] text-base">
                        {formatBDT(eff.price)}
                      </span>
                      {eff.originalPrice && (
                        <span className="ml-2 text-xs font-mono-num text-slate-400 line-through">
                          {formatBDT(eff.originalPrice)}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
              <tr>
                <td className="py-3 px-3 font-semibold text-slate-500">
                  {lang === 'bn' ? 'রেটিং' : 'Rating'}
                </td>
                {compareProducts.map((p) => {
                  const r = ratingMap[p.id];
                  return (
                    <td key={p.id} className="py-3 px-3 font-mono-num">
                      <span className="inline-flex items-center gap-1 font-bold text-[#0B1F3A]">
                        <Star className="w-3.5 h-3.5 text-[#EAB308] fill-[#EAB308]" />
                        {(r?.avg || 5).toFixed(1)}
                      </span>
                      <span className="text-xs text-slate-400 ml-1">({r?.count || 0})</span>
                    </td>
                  );
                })}
              </tr>
              <tr>
                <td className="py-3 px-3 font-semibold text-slate-500">
                  {lang === 'bn' ? 'স্টক' : 'Stock'}
                </td>
                {compareProducts.map((p) => (
                  <td key={p.id} className="py-3 px-3">
                    <span
                      className={`font-semibold ${
                        p.stock > 0 ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {p.stock > 0 ? `${copy.inStock} (${p.stock})` : copy.outOfStock}
                    </span>
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 px-3 font-semibold text-slate-500">
                  {lang === 'bn' ? 'বিবরণ' : 'Details'}
                </td>
                {compareProducts.map((p) => (
                  <td key={p.id} className="py-3 px-3 text-xs text-slate-600">
                    {lang === 'bn' ? p.descriptionBn : p.descriptionEn}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 px-3" />
                {compareProducts.map((p) => (
                  <td key={p.id} className="py-3 px-3">
                    <button
                      type="button"
                      disabled={p.stock <= 0}
                      onClick={() => onAddToCart(p)}
                      className="btn-tactile inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#EAB308] text-[#0B1F3A] text-xs font-bold rounded-lg hover:bg-[#CA8A04] disabled:opacity-50 cursor-pointer"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      <span>{copy.addToCart}</span>
                    </button>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
