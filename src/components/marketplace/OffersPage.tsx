import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, Clock, Copy, Flame, Tag, Ticket } from 'lucide-react';
import { t } from '../../i18n/translations';
import { resolveProductImage } from '../../data/catalogAssets';
import { copyTextToClipboard } from '../../utils/whatsapp';
import {
  formatBDT,
  formatCountdownHMS,
  isDealActive,
  todayIsoDate,
  type Coupon,
  type Deal,
  type Language,
  type MarketplacePage,
  type Product,
  type PromoBanner,
} from '../../types';

interface OffersPageProps {
  lang: Language;
  products: Product[];
  deals: Deal[];
  banners: PromoBanner[];
  coupons: Coupon[];
  appliedCouponCode: string;
  justAddedId: string | null;
  onQuickView: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onApplyCouponInCart: (code: string) => void;
  onNavigatePage: (page: MarketplacePage) => void;
}

export const OffersPage: React.FC<OffersPageProps> = ({
  lang,
  products,
  deals,
  banners,
  coupons,
  appliedCouponCode,
  justAddedId,
  onQuickView,
  onAddToCart,
  onApplyCouponInCart,
  onNavigatePage,
}) => {
  const copy = t(lang);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const activeBanners = useMemo(
    () => banners.filter((b) => b.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [banners]
  );

  const activeDeals = useMemo(
    () => deals.filter((d) => isDealActive(d, nowMs)),
    [deals, nowMs]
  );

  const activeCoupons = useMemo(() => {
    const today = todayIsoDate();
    return coupons.filter((c) => c.active && (!c.expiresAt || c.expiresAt >= today));
  }, [coupons]);

  const handleCopyCode = async (code: string) => {
    const ok = await copyTextToClipboard(code);
    if (ok) {
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode((prev) => (prev === code ? null : prev)), 1800);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-10">
      {/* Header */}
      <div className="bg-gradient-to-r from-[#0B1F3A] via-[#132B4D] to-[#7C2D12] text-white rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-md">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#EAB308]">
            <Flame className="w-4 h-4 text-[#EA580C] fill-[#EA580C]" />
            <span>{copy.navOffers}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold">{copy.offersPageTitle}</h1>
          <p className="text-sm text-slate-200 max-w-2xl">{copy.offersPageSubtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => onNavigatePage('shop')}
          className="btn-tactile inline-flex items-center gap-2 px-5 py-2.5 bg-[#EAB308] text-[#0B1F3A] text-xs sm:text-sm font-bold rounded-lg hover:bg-[#CA8A04] shrink-0 cursor-pointer"
        >
          <span>{copy.viewAllShop}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* Discount Coupons Section */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Ticket className="w-5 h-5 text-[#EA580C]" />
          <h2 className="text-xl font-bold text-[#0B1F3A]">{copy.couponsTitle}</h2>
        </div>

        {activeCoupons.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            {copy.noCouponsYet}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {activeCoupons.map((coupon) => {
              const isApplied = appliedCouponCode === coupon.code;
              return (
                <div
                  key={coupon.id}
                  className="bg-white border-2 border-dashed border-[#EAB308] rounded-xl p-5 flex flex-col justify-between gap-4 shadow-xs"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-3 py-1 bg-[#0B1F3A] text-[#EAB308] font-mono-num text-sm font-bold rounded-lg tracking-wide">
                        {coupon.code}
                      </span>
                      <span className="px-2.5 py-1 bg-orange-50 text-[#EA580C] font-mono-num text-xs font-bold rounded-md">
                        {coupon.discountType === 'percent'
                          ? `${coupon.discountValue}% OFF`
                          : `${formatBDT(coupon.discountValue)} OFF`}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-slate-800">
                      {lang === 'bn' ? coupon.descriptionBn : coupon.descriptionEn}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 font-mono-num">
                      <span>
                        {copy.minSpendLabel}: {formatBDT(coupon.minOrderAmount)}
                      </span>
                      <span>·</span>
                      <span>
                        {copy.validUntilLabel}: {coupon.expiresAt}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => void handleCopyCode(coupon.code)}
                      className="btn-tactile inline-flex items-center justify-center gap-1.5 px-3 py-2 border border-slate-300 text-slate-700 text-xs font-semibold rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      {copiedCode === coupon.code ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedCode === coupon.code ? copy.copiedText : copy.copyText}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onApplyCouponInCart(coupon.code)}
                      className={`btn-tactile flex-1 py-2 px-3 text-xs font-bold rounded-lg cursor-pointer ${
                        isApplied
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[#EAB308] text-[#0B1F3A] hover:bg-[#CA8A04]'
                      }`}
                    >
                      {isApplied ? copy.couponAppliedToast : copy.applyCouponBtn}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Flash Deals Grid */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <Flame className="w-5 h-5 text-[#EA580C]" />
          <h2 className="text-xl font-bold text-[#0B1F3A]">{copy.flashDealsTitle}</h2>
        </div>

        {activeDeals.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            {copy.noDealsYet}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {activeDeals.map((deal) => {
              const product = products.find((p) => p.id === deal.productId && p.active);
              if (!product) return null;
              const img = resolveProductImage(product.imageUrl);
              const timer = formatCountdownHMS(deal.endsAt, nowMs);
              const isAdded = justAddedId === product.id;

              return (
                <article
                  key={deal.id}
                  className="bg-white border border-orange-200 rounded-xl overflow-hidden flex flex-col justify-between shadow-xs"
                >
                  <button
                    type="button"
                    onClick={() => onQuickView(product)}
                    className="text-left block cursor-pointer group"
                  >
                    <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                      {img && (
                        <img
                          src={img}
                          alt={lang === 'bn' ? deal.titleBn : deal.titleEn}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      )}
                      <span className="absolute top-3 left-3 px-2.5 py-1 bg-[#EA580C] text-white text-xs font-bold rounded-md shadow-xs">
                        {lang === 'bn' ? deal.badgeTextBn : deal.badgeTextEn} · -{deal.discountPercent}%
                      </span>
                    </div>
                    <div className="p-4 space-y-2">
                      <p className="text-xs font-bold text-[#EA580C]">
                        {lang === 'bn' ? deal.titleBn : deal.titleEn}
                      </p>
                      <h3 className="text-base font-bold text-[#0B1F3A]">
                        {lang === 'bn' ? product.nameBn : product.nameEn}
                      </h3>
                      <div className="flex items-baseline gap-2.5">
                        <span className="text-xl font-bold font-mono-num text-[#EA580C]">
                          {formatBDT(deal.dealPrice)}
                        </span>
                        <span className="text-sm font-mono-num text-slate-400 line-through">
                          {formatBDT(deal.originalPrice)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs font-mono-num text-slate-600 pt-1">
                        <Clock className="w-3.5 h-3.5 text-[#EA580C]" />
                        <span>
                          {copy.endsIn}: {timer.days > 0 ? `${timer.days}d ` : ''}
                          {timer.hours}:{timer.minutes}:{timer.seconds}
                        </span>
                      </div>
                    </div>
                  </button>
                  <div className="px-4 pb-4">
                    <button
                      type="button"
                      disabled={product.stock <= 0}
                      onClick={() => onAddToCart(product)}
                      className={`btn-tactile w-full py-2.5 text-xs font-bold rounded-lg cursor-pointer ${
                        product.stock <= 0
                          ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                          : isAdded
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[#0B1F3A] text-white hover:bg-[#132B4D]'
                      }`}
                    >
                      {product.stock <= 0 ? copy.outOfStock : isAdded ? copy.added : copy.addToCart}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Promotional Campaign Cards */}
      {activeBanners.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Tag className="w-5 h-5 text-[#0B1F3A]" />
            <h2 className="text-xl font-bold text-[#0B1F3A]">
              {lang === 'bn' ? 'দোকানের বিশেষ ক্যাম্পেইন' : 'Store Campaigns'}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {activeBanners.map((b) => (
              <div
                key={b.id}
                className={`rounded-xl p-5 text-white flex flex-col justify-between gap-4 ${
                  b.accentTheme === 'deal_orange'
                    ? 'bg-gradient-to-br from-[#9A3412] to-[#0B1F3A]'
                    : b.accentTheme === 'emerald'
                    ? 'bg-gradient-to-br from-[#065F46] to-[#0B1F3A]'
                    : 'bg-gradient-to-br from-[#0B1F3A] to-[#1E3A5F]'
                }`}
              >
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold">
                    {lang === 'bn' ? b.titleBn : b.titleEn}
                  </h3>
                  <p className="text-xs text-slate-200 leading-relaxed">
                    {lang === 'bn' ? b.subtitleBn : b.subtitleEn}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigatePage(b.targetPage)}
                  className="btn-tactile w-fit inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#EAB308] text-[#0B1F3A] text-xs font-bold rounded-lg cursor-pointer"
                >
                  <span>{lang === 'bn' ? b.ctaLabelBn : b.ctaLabelEn}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
