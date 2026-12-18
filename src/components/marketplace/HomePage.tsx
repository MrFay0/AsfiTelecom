import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRight,
  BatteryCharging,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  HardDrive,
  Headphones,
  MapPin,
  Microscope,
  Package,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tag,
  Ticket,
  Truck,
  Wrench,
  Zap,
} from 'lucide-react';
import { signInWithGoogle } from '../../firebase';
import { CATEGORY_LABELS, SHOP_INFO, t } from '../../i18n/translations';
import { resolveProductImage, SHOP_BANNER_IMAGE } from '../../data/catalogAssets';
import {
  formatBDT,
  formatCountdownHMS,
  isDealActive,
  type Coupon,
  type Deal,
  type Language,
  type MarketplacePage,
  type Product,
  type ProductCategory,
  type PromoBanner,
} from '../../types';
import { ProductCard } from './ProductCard';

interface HomePageProps {
  lang: Language;
  user: User | null;
  products: Product[];
  deals: Deal[];
  banners: PromoBanner[];
  coupons: Coupon[];
  ratingMap: Record<string, { avg: number; count: number }>;
  wishlistIds: string[];
  compareIds: string[];
  justAddedId: string | null;
  onNavigatePage: (page: MarketplacePage) => void;
  onSelectCategory: (cat: ProductCategory) => void;
  onQuickView: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onToggleWishlist: (productId: string) => void;
  onToggleCompare: (productId: string) => void;
}

const CATEGORY_ICONS: Record<ProductCategory, React.ReactNode> = {
  chargers: <Zap className="w-5 h-5" />,
  batteries: <BatteryCharging className="w-5 h-5" />,
  headphones: <Headphones className="w-5 h-5" />,
  memory_cards: <HardDrive className="w-5 h-5" />,
  sim_cards: <Smartphone className="w-5 h-5" />,
  accessories: <Package className="w-5 h-5" />,
};

export const HomePage: React.FC<HomePageProps> = ({
  lang,
  user,
  products,
  deals,
  banners,
  coupons,
  ratingMap,
  wishlistIds,
  compareIds,
  justAddedId,
  onNavigatePage,
  onSelectCategory,
  onQuickView,
  onAddToCart,
  onToggleWishlist,
  onToggleCompare,
}) => {
  const copy = t(lang);
  const [slideIdx, setSlideIdx] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const activeBanners = useMemo(() => {
    const list = banners.filter((b) => b.active).sort((a, b) => a.sortOrder - b.sortOrder);
    return list;
  }, [banners]);

  useEffect(() => {
    if (activeBanners.length <= 1) return;
    const id = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % activeBanners.length);
    }, 5500);
    return () => window.clearInterval(id);
  }, [activeBanners.length]);

  const activeDeals = useMemo(
    () => deals.filter((d) => isDealActive(d, nowMs)),
    [deals, nowMs]
  );

  const soonestDealEnd = useMemo(() => {
    if (activeDeals.length === 0) return '';
    return [...activeDeals].sort((a, b) => Date.parse(a.endsAt) - Date.parse(b.endsAt))[0].endsAt;
  }, [activeDeals]);

  const countdown = useMemo(
    () => (soonestDealEnd ? formatCountdownHMS(soonestDealEnd, nowMs) : null),
    [soonestDealEnd, nowMs]
  );

  const activeProducts = useMemo(() => products.filter((p) => p.active), [products]);
  const activeCoupons = useMemo(() => coupons.filter((c) => c.active), [coupons]);

  const currentBanner = activeBanners[slideIdx % Math.max(1, activeBanners.length)];

  const bannerThemeClass =
    currentBanner?.accentTheme === 'deal_orange'
      ? 'from-[#7C2D12] via-[#9A3412] to-[#0B1F3A]'
      : currentBanner?.accentTheme === 'emerald'
      ? 'from-[#064E3B] via-[#065F46] to-[#0B1F3A]'
      : 'from-[#0B1F3A] via-[#132B4D] to-[#1E3A5F]';

  return (
    <div className="space-y-10 pb-14">
      {/* 1. Daraz / CartUp 3-Column Hero Marketplace Hub */}
      <section className="bg-slate-100/80 border-b border-slate-200 pt-4 pb-6">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* Left Rail: Quick Category Menu */}
            <aside className="hidden lg:flex lg:col-span-3 bg-white border border-slate-200 rounded-xl p-2 flex-col justify-between shadow-xs">
              <div className="space-y-0.5">
                <p className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {copy.categoriesMenu}
                </p>
                {(Object.keys(CATEGORY_LABELS) as ProductCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      onSelectCategory(cat);
                      onNavigatePage('shop');
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#0B1F3A] rounded-lg transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5 truncate">
                      <span className="text-[#0B1F3A]/70">{CATEGORY_ICONS[cat]}</span>
                      <span className="truncate">
                        {lang === 'bn' ? CATEGORY_LABELS[cat].bn : CATEGORY_LABELS[cat].en}
                      </span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => onNavigatePage('offers')}
                className="mt-2 w-full flex items-center justify-between px-3 py-2 bg-orange-50 hover:bg-orange-100 text-[#EA580C] text-xs font-bold rounded-lg transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Flame className="w-4 h-4" />
                  <span>{copy.flashDealsTitle}</span>
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </aside>

            {/* Center: Interactive Promotional Banner Carousel */}
            <div className="lg:col-span-6 relative rounded-xl overflow-hidden border border-slate-200 shadow-sm min-h-[290px] sm:min-h-[340px] flex flex-col justify-between">
              <div
                className={`absolute inset-0 bg-gradient-to-br ${bannerThemeClass} transition-colors duration-500`}
              />
              <img
                src={SHOP_BANNER_IMAGE}
                alt={copy.bannerCaptionTitle}
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-20 mix-blend-luminosity"
              />
              <div className="relative z-10 p-6 sm:p-8 flex-1 flex flex-col justify-between text-white">
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#EAB308] text-[#0B1F3A] text-[11px] font-bold rounded-md">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{copy.heroBadge}</span>
                  </span>
                  {activeBanners.length > 1 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="Previous slide"
                        onClick={() =>
                          setSlideIdx(
                            (prev) => (prev - 1 + activeBanners.length) % activeBanners.length
                          )
                        }
                        className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="Next slide"
                        onClick={() => setSlideIdx((prev) => (prev + 1) % activeBanners.length)}
                        className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="space-y-3 my-4">
                  <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold leading-tight tracking-tight balance-text">
                    {currentBanner
                      ? lang === 'bn'
                        ? currentBanner.titleBn
                        : currentBanner.titleEn
                      : copy.heroTitle}
                  </h1>
                  <p className="text-sm sm:text-base text-slate-200 leading-relaxed max-w-lg">
                    {currentBanner
                      ? lang === 'bn'
                        ? currentBanner.subtitleBn
                        : currentBanner.subtitleEn
                      : copy.heroSubtitle}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        onNavigatePage(currentBanner?.targetPage || 'shop')
                      }
                      className="btn-tactile inline-flex items-center gap-2 px-5 py-2.5 bg-[#EAB308] text-[#0B1F3A] text-xs sm:text-sm font-bold rounded-lg hover:bg-[#CA8A04] cursor-pointer"
                    >
                      <span>
                        {currentBanner
                          ? lang === 'bn'
                            ? currentBanner.ctaLabelBn
                            : currentBanner.ctaLabelEn
                          : copy.heroPrimaryCta}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigatePage('repairs')}
                      className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2.5 border border-white/30 text-white text-xs sm:text-sm font-semibold rounded-lg hover:bg-white/10 cursor-pointer"
                    >
                      <Wrench className="w-4 h-4" />
                      <span>{copy.heroSecondaryCta}</span>
                    </button>
                  </div>

                  {activeBanners.length > 1 && (
                    <div className="flex items-center gap-1.5">
                      {activeBanners.map((b, idx) => (
                        <button
                          key={b.id}
                          type="button"
                          aria-label={`Slide ${idx + 1}`}
                          onClick={() => setSlideIdx(idx)}
                          className={`h-2 rounded-full transition-all cursor-pointer ${
                            idx === slideIdx % activeBanners.length
                              ? 'w-6 bg-[#EAB308]'
                              : 'w-2 bg-white/40'
                          }`}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Right Rail: Account + Quick Actions + Coupon Highlight */}
            <aside className="lg:col-span-3 flex flex-col gap-3">
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 shadow-xs flex-1 flex flex-col justify-between">
                <div className="space-y-1.5">
                  <p className="text-xs font-bold text-[#0B1F3A]">
                    {user
                      ? `${lang === 'bn' ? 'স্বাগতম' : 'Hi'}, ${user.displayName || user.email}`
                      : copy.quickActionWelcome}
                  </p>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {user ? copy.quickActionMemberDesc : copy.quickActionGuestDesc}
                  </p>
                </div>

                {!user ? (
                  <button
                    type="button"
                    onClick={() => void signInWithGoogle()}
                    className="btn-tactile w-full py-2 px-3 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg hover:bg-[#132B4D] cursor-pointer"
                  >
                    {copy.signIn}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onNavigatePage('profile')}
                    className="btn-tactile w-full py-2 px-3 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg hover:bg-[#132B4D] cursor-pointer"
                  >
                    {copy.navProfile}
                  </button>
                )}

                <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-slate-100 text-center">
                  <button
                    type="button"
                    onClick={() => onNavigatePage('repairs')}
                    className="p-2 rounded-lg bg-slate-50 hover:bg-amber-50 text-[11px] font-semibold text-[#0B1F3A] flex flex-col items-center gap-1 cursor-pointer"
                  >
                    <Wrench className="w-4 h-4 text-[#0B1F3A]" />
                    <span className="truncate w-full">{copy.quickBookRepair}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigatePage('profile')}
                    className="p-2 rounded-lg bg-slate-50 hover:bg-amber-50 text-[11px] font-semibold text-[#0B1F3A] flex flex-col items-center gap-1 cursor-pointer"
                  >
                    <Package className="w-4 h-4 text-[#0B1F3A]" />
                    <span className="truncate w-full">{copy.quickViewOrders}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigatePage('offers')}
                    className="p-2 rounded-lg bg-orange-50 hover:bg-orange-100 text-[11px] font-semibold text-[#EA580C] flex flex-col items-center gap-1 cursor-pointer"
                  >
                    <Ticket className="w-4 h-4 text-[#EA580C]" />
                    <span className="truncate w-full">{copy.quickViewOffers}</span>
                  </button>
                </div>
              </div>

              {activeCoupons[0] && (
                <button
                  type="button"
                  onClick={() => onNavigatePage('offers')}
                  className="bg-[#0B1F3A] text-white rounded-xl p-3.5 text-left hover:bg-[#132B4D] transition-colors cursor-pointer flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#EAB308]">
                      {lang === 'bn' ? 'প্রোমো কোড' : 'Active Coupon'}
                    </p>
                    <p className="text-sm font-mono-num font-bold truncate">
                      {activeCoupons[0].code} ·{' '}
                      {activeCoupons[0].discountType === 'percent'
                        ? `${activeCoupons[0].discountValue}% OFF`
                        : `${formatBDT(activeCoupons[0].discountValue)} OFF`}
                    </p>
                  </div>
                  <Tag className="w-5 h-5 text-[#EAB308] shrink-0" />
                </button>
              )}
            </aside>
          </div>
        </div>
      </section>

      {/* 2. Flash Deals Section with Live Countdown */}
      {activeDeals.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-4">
          <div className="bg-white border border-orange-200 rounded-xl p-4 sm:p-5 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-orange-100">
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center gap-2 text-[#EA580C] font-bold text-lg sm:text-xl">
                  <Flame className="w-5 h-5 fill-[#EA580C]" />
                  <h2>{copy.flashDealsTitle}</h2>
                </div>
                {countdown && !countdown.expired && (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-slate-500 font-medium">{copy.endsIn}:</span>
                    <div className="flex items-center gap-1 font-mono-num font-bold text-white">
                      {countdown.days > 0 && (
                        <span className="px-2 py-1 bg-[#0B1F3A] rounded">
                          {countdown.days}d
                        </span>
                      )}
                      <span className="px-2 py-1 bg-[#EA580C] rounded">{countdown.hours}</span>
                      <span className="text-[#EA580C]">:</span>
                      <span className="px-2 py-1 bg-[#EA580C] rounded">{countdown.minutes}</span>
                      <span className="text-[#EA580C]">:</span>
                      <span className="px-2 py-1 bg-[#EA580C] rounded">{countdown.seconds}</span>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => onNavigatePage('offers')}
                className="btn-tactile inline-flex items-center gap-1.5 text-xs font-bold text-[#EA580C] hover:underline cursor-pointer"
              >
                <span>{copy.seeAllOffers}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {activeDeals.slice(0, 4).map((deal) => {
                const product = activeProducts.find((p) => p.id === deal.productId);
                if (!product) return null;
                const img = resolveProductImage(product.imageUrl);
                const stockPct = Math.min(100, Math.max(15, product.stock * 3));

                return (
                  <div
                    key={deal.id}
                    className="group border border-slate-200 hover:border-orange-300 rounded-xl overflow-hidden bg-white flex flex-col justify-between transition-all"
                  >
                    <button
                      type="button"
                      onClick={() => onQuickView(product)}
                      className="text-left block cursor-pointer"
                    >
                      <div className="relative aspect-[4/3] bg-slate-100 overflow-hidden">
                        {img && (
                          <img
                            src={img}
                            alt={lang === 'bn' ? deal.titleBn : deal.titleEn}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        )}
                        <span className="absolute top-2 left-2 px-2 py-0.5 bg-[#DC2626] text-white text-[10px] font-mono-num font-bold rounded">
                          -{deal.discountPercent}%
                        </span>
                      </div>
                      <div className="p-3.5 space-y-2">
                        <h3 className="text-sm font-semibold text-[#0B1F3A] line-clamp-1">
                          {lang === 'bn' ? product.nameBn : product.nameEn}
                        </h3>
                        <div className="flex items-baseline gap-2">
                          <span className="text-lg font-bold font-mono-num text-[#EA580C]">
                            {formatBDT(deal.dealPrice)}
                          </span>
                          <span className="text-xs font-mono-num text-slate-400 line-through">
                            {formatBDT(deal.originalPrice)}
                          </span>
                        </div>
                        <div className="space-y-1">
                          <div className="h-1.5 w-full bg-orange-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#EA580C] rounded-full"
                              style={{ width: `${stockPct}%` }}
                            />
                          </div>
                          <p className="text-[10px] font-mono-num text-slate-500">
                            {product.stock > 0
                              ? `${product.stock} ${lang === 'bn' ? 'টি বাকি আছে' : 'units left'}`
                              : copy.outOfStock}
                          </p>
                        </div>
                      </div>
                    </button>
                    <div className="px-3.5 pb-3.5">
                      <button
                        type="button"
                        disabled={product.stock <= 0}
                        onClick={() => onAddToCart(product)}
                        className="btn-tactile w-full py-2 bg-[#EA580C] hover:bg-[#DC2626] text-white text-xs font-bold rounded-lg disabled:bg-slate-200 disabled:text-slate-400 cursor-pointer"
                      >
                        {justAddedId === product.id ? copy.added : copy.addToCart}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* 3. Category Showcase Tiles */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg sm:text-xl font-bold text-[#0B1F3A]">
            {copy.categoryShowcaseTitle}
          </h2>
          <button
            type="button"
            onClick={() => onNavigatePage('shop')}
            className="text-xs font-bold text-[#0B1F3A] hover:text-[#EA580C] inline-flex items-center gap-1 cursor-pointer"
          >
            <span>{copy.viewAllShop}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {(Object.keys(CATEGORY_LABELS) as ProductCategory[]).map((cat) => {
            const count = activeProducts.filter((p) => p.category === cat).length;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  onSelectCategory(cat);
                  onNavigatePage('shop');
                }}
                className="card-interactive bg-white border border-slate-200 rounded-xl p-4 flex flex-col items-center text-center gap-2.5 cursor-pointer"
              >
                <div className="w-11 h-11 rounded-xl bg-[#0B1F3A] text-[#EAB308] flex items-center justify-center">
                  {CATEGORY_ICONS[cat]}
                </div>
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-[#0B1F3A]">
                    {lang === 'bn' ? CATEGORY_LABELS[cat].bn : CATEGORY_LABELS[cat].en}
                  </p>
                  <p className="text-[11px] font-mono-num text-slate-400">
                    {count} {lang === 'bn' ? 'টি পণ্য' : 'items'}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. Top Accessories & Best Sellers Grid */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg sm:text-xl font-bold text-[#0B1F3A]">{copy.bestSellersTitle}</h2>
          <button
            type="button"
            onClick={() => onNavigatePage('shop')}
            className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg hover:bg-[#132B4D] cursor-pointer"
          >
            <span>{copy.viewAllShop}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {activeProducts.slice(0, 6).map((product) => (
            <ProductCard
              key={product.id}
              lang={lang}
              product={product}
              deals={deals}
              avgRating={ratingMap[product.id]?.avg || 5}
              reviewCount={ratingMap[product.id]?.count || 0}
              isWishlisted={wishlistIds.includes(product.id)}
              isCompared={compareIds.includes(product.id)}
              isAdded={justAddedId === product.id}
              onQuickView={onQuickView}
              onAddToCart={onAddToCart}
              onToggleWishlist={onToggleWishlist}
              onToggleCompare={onToggleCompare}
            />
          ))}
        </div>
      </section>

      {/* 5. Repair Lab & Satellite Map Banner Strip */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6">
        <div className="bg-[#0B1F3A] text-white rounded-2xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-lg">
          <div className="space-y-3 max-w-2xl">
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#EAB308] font-semibold">
              <span className="inline-flex items-center gap-1.5">
                <Microscope className="w-4 h-4" />
                <span>{lang === 'bn' ? 'মাইক্রোস্কোপ ল্যাব' : 'Microscope IC Lab'}</span>
              </span>
              <span className="text-slate-600">·</span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                <span>{lang === 'bn' ? 'সার্ভিস ওয়ারেন্টি' : 'Service Warranty'}</span>
              </span>
              <span className="text-slate-600">·</span>
              <span className="inline-flex items-center gap-1.5">
                <Truck className="w-4 h-4" />
                <span>{lang === 'bn' ? 'সিদ্ধিরগঞ্জ পিকআপ/ডেলিভারি' : 'Local Pickup & COD'}</span>
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold">{copy.repairStripTitle}</h2>
            <p className="text-sm text-slate-300 leading-relaxed">{copy.repairStripDesc}</p>
            <p className="text-xs text-slate-400 inline-flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#EAB308] shrink-0" />
              <span>{lang === 'bn' ? SHOP_INFO.addressBn : SHOP_INFO.addressEn}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigatePage('repairs')}
              className="btn-tactile inline-flex items-center gap-2 px-5 py-3 bg-[#EAB308] text-[#0B1F3A] text-xs sm:text-sm font-bold rounded-lg hover:bg-[#CA8A04] cursor-pointer"
            >
              <Wrench className="w-4 h-4" />
              <span>{copy.heroSecondaryCta}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigatePage('repairs')}
              className="btn-tactile inline-flex items-center gap-2 px-4 py-3 border border-white/25 text-white text-xs sm:text-sm font-semibold rounded-lg hover:bg-white/10 cursor-pointer"
            >
              <Clock className="w-4 h-4 text-[#EAB308]" />
              <span>{copy.shopHoursValue}</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
