import React from 'react';
import {
  Check,
  Flame,
  GitCompareArrows,
  Heart,
  ShoppingBag,
  Smartphone,
  Star,
} from 'lucide-react';
import { CATEGORY_LABELS, t } from '../../i18n/translations';
import { resolveProductImage } from '../../data/catalogAssets';
import {
  formatBDT,
  getEffectiveProductPrice,
  type Deal,
  type Language,
  type Product,
} from '../../types';

interface ProductCardProps {
  lang: Language;
  product: Product;
  deals: Deal[];
  avgRating: number;
  reviewCount: number;
  isWishlisted: boolean;
  isCompared: boolean;
  isAdded: boolean;
  onQuickView: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onToggleWishlist: (productId: string) => void;
  onToggleCompare: (productId: string) => void;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  lang,
  product,
  deals,
  avgRating,
  reviewCount,
  isWishlisted,
  isCompared,
  isAdded,
  onQuickView,
  onAddToCart,
  onToggleWishlist,
  onToggleCompare,
}) => {
  const copy = t(lang);
  const imgSrc = resolveProductImage(product.imageUrl);
  const isOut = product.stock <= 0;
  const pricing = getEffectiveProductPrice(product, deals);

  return (
    <article className="group card-interactive bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
      <div className="relative aspect-[4/3] w-full bg-slate-100 overflow-hidden">
        <button
          type="button"
          onClick={() => onQuickView(product)}
          className="w-full h-full block text-left cursor-pointer"
        >
          {imgSrc ? (
            <img
              src={imgSrc}
              alt={lang === 'bn' ? product.nameBn : product.nameEn}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-105"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-slate-500 p-4">
              <Smartphone className="w-10 h-10 mb-2 text-[#0B1F3A]/40" />
              <span className="text-xs font-medium text-center">
                {lang === 'bn' ? product.nameBn : product.nameEn}
              </span>
            </div>
          )}
        </button>

        {/* Top-left Discount / Flash Deal badge */}
        <div className="absolute top-2.5 left-2.5 flex flex-col gap-1 pointer-events-none">
          {pricing.deal && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#EA580C] text-white text-[10px] font-bold rounded shadow-xs uppercase tracking-wide">
              <Flame className="w-3 h-3" />
              <span>{lang === 'bn' ? pricing.deal.badgeTextBn : pricing.deal.badgeTextEn}</span>
            </span>
          )}
          {pricing.discountPercent > 0 && (
            <span className="w-fit px-2 py-0.5 bg-[#0B1F3A] text-[#EAB308] text-[10px] font-mono-num font-bold rounded shadow-xs">
              -{pricing.discountPercent}%
            </span>
          )}
        </div>

        {/* Top-right Wishlist Heart */}
        <button
          type="button"
          onClick={() => onToggleWishlist(product.id)}
          aria-label={isWishlisted ? copy.wishlistRemove : copy.wishlistAdd}
          className={`btn-tactile absolute top-2.5 right-2.5 w-10 h-10 flex items-center justify-center rounded-lg shadow-xs backdrop-blur-xs cursor-pointer transition-colors {
            isWishlisted
              ? 'bg-rose-600 text-white'
              : 'bg-white/90 text-slate-600 hover:text-rose-600'
          }`}
        >
          <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-white' : ''}`} />
        </button>

        {/* Hover Quick View pill */}
        <button
          type="button"
          onClick={() => onQuickView(product)}
          className="opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200 absolute bottom-2.5 right-2.5 px-2.5 py-1 bg-white/95 text-[#0B1F3A] text-[11px] font-semibold rounded-md shadow-sm cursor-pointer"
        >
          {copy.viewDetails}
        </button>
      </div>

      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="truncate font-medium">
              {product.brand ? `${product.brand} · ` : ''}
              {lang === 'bn'
                ? CATEGORY_LABELS[product.category].bn
                : CATEGORY_LABELS[product.category].en}
            </span>
            <span
              className={`shrink-0 font-semibold ${isOut ? 'text-red-600' : 'text-emerald-700'}`}
            >
              {isOut ? copy.outOfStock : `${product.stock} ${lang === 'bn' ? 'টি' : 'left'}`}
            </span>
          </div>

          <button
            type="button"
            onClick={() => onQuickView(product)}
            className="text-left block w-full cursor-pointer"
          >
            <h3 className="text-sm sm:text-[15px] font-semibold text-[#0B1F3A] leading-snug line-clamp-2 group-hover:text-[#132B4D] transition-colors">
              {lang === 'bn' ? product.nameBn : product.nameEn}
            </h3>
          </button>

          {/* Rating row */}
          <div className="flex items-center gap-1.5 text-xs">
            <div className="flex items-center gap-0.5 text-[#EAB308]">
              <Star className="w-3.5 h-3.5 fill-[#EAB308]" />
              <span className="font-mono-num font-bold text-slate-800">
                {reviewCount > 0 ? avgRating.toFixed(1) : '5.0'}
              </span>
            </div>
            <span className="text-[11px] text-slate-400 font-mono-num">
              ({reviewCount > 0 ? reviewCount : lang === 'bn' ? 'নতুন' : 'New'})
            </span>
          </div>
        </div>

        <div className="pt-2.5 border-t border-slate-100 space-y-2.5">
          <div className="flex items-baseline gap-2">
            <span
              className={`text-lg font-bold font-mono-num ${
                pricing.deal ? 'text-[#EA580C]' : 'text-[#0B1F3A]'
              }`}
            >
              {formatBDT(pricing.price)}
            </span>
            {pricing.originalPrice && (
              <span className="text-xs font-mono-num text-slate-400 line-through">
                {formatBDT(pricing.originalPrice)}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isOut}
              onClick={() => onAddToCart(product)}
              className={`btn-tactile flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-bold rounded-lg whitespace-nowrap cursor-pointer min-h-[40px] ${
                isOut
                  ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  : isAdded
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#0B1F3A] text-white hover:bg-[#132B4D]'
              }`}
            >
              {isAdded ? <Check className="w-3.5 h-3.5" /> : <ShoppingBag className="w-3.5 h-3.5" />}
              <span>{isOut ? copy.outOfStock : isAdded ? copy.added : copy.addToCart}</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleCompare(product.id)}
              aria-label={isCompared ? copy.compareAdded : copy.compareAdd}
              title={isCompared ? copy.compareAdded : copy.compareAdd}
              className={`btn-tactile w-10 h-10 flex items-center justify-center rounded-lg border text-xs font-semibold cursor-pointer transition-colors shrink-0 ${
                isCompared
                  ? 'bg-[#EAB308] text-[#0B1F3A] border-[#EAB308]'
                  : 'bg-white text-slate-600 border-slate-200 hover:border-[#0B1F3A] hover:text-[#0B1F3A]'
              }`}
            >
              <GitCompareArrows className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
};
