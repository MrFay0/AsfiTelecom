import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  ChevronDown,
  Flame,
  Heart,
  Home,
  LayoutGrid,
  LogIn,
  MapPin,
  Phone,
  Search,
  ShoppingBag,
  Store,
  Tag,
  User as UserIcon,
  Wrench,
  X,
} from 'lucide-react';
import { logoutUser, signInWithGoogle } from '../firebase';
import { CATEGORY_LABELS, SHOP_INFO, t } from '../i18n/translations';
import { resolveProductImage } from '../data/catalogAssets';
import { PWAInstallButton } from './PWAInstallButton';
import {
  formatBDT,
  getEffectiveProductPrice,
  type AppView,
  type Deal,
  type Language,
  type MarketplacePage,
  type Product,
  type ProductCategory,
} from '../types';

interface NavbarProps {
  lang: Language;
  onToggleLang: (lang: Language) => void;
  view: AppView;
  page: MarketplacePage;
  user: User | null;
  cartCount: number;
  wishlistCount: number;
  searchQuery: string;
  products: Product[];
  deals: Deal[];
  activeDealsCount: number;
  onSearchChange: (q: string) => void;
  onSubmitSearch: () => void;
  onSelectCategory: (cat: 'all' | ProductCategory) => void;
  onSelectProduct: (product: Product) => void;
  onNavigatePage: (page: MarketplacePage) => void;
  onNavigateOwner: () => void;
  onOpenCart: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  lang,
  onToggleLang,
  view,
  page,
  user,
  cartCount,
  wishlistCount,
  searchQuery,
  products,
  deals,
  activeDealsCount,
  onSearchChange,
  onSubmitSearch,
  onSelectCategory,
  onSelectProduct,
  onNavigatePage,
  onNavigateOwner,
  onOpenCart,
}) => {
  const copy = t(lang);
  const brandName = lang === 'bn' ? SHOP_INFO.nameBn : SHOP_INFO.nameEn;
  const [megaOpen, setMegaOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const megaRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (megaRef.current && !megaRef.current.contains(e.target as Node)) {
        setMegaOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const searchSuggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter((p) => p.active)
      .filter(
        (p) =>
          p.nameEn.toLowerCase().includes(q) ||
          p.nameBn.toLowerCase().includes(q) ||
          (p.brand || '').toLowerCase().includes(q) ||
          p.descriptionEn.toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [products, searchQuery]);

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of products) {
      if (!p.active) continue;
      map[p.category] = (map[p.category] || 0) + 1;
    }
    return map;
  }, [products]);

  const handleSearchFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchFocused(false);
    onSubmitSearch();
  };

  if (view === 'owner') {
    return (
      <header className="sticky top-0 z-40 bg-[#0B1F3A] text-white border-b border-[#132B4D]">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-13 lg:h-16 flex items-center justify-between gap-2 sm:gap-4">
          <button
            type="button"
            onClick={() => onNavigatePage('home')}
            className="text-sm sm:text-lg lg:text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer hover:text-[#EAB308] transition-colors"
          >
            {brandName} · <span className="text-[#EAB308]">{copy.navOwner}</span>
          </button>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-0.5 p-0.5 sm:p-1 bg-[#132B4D] rounded-lg">
              <button
                type="button"
                onClick={() => onToggleLang('bn')}
                className={`px-2 py-1 text-[11px] sm:text-xs font-semibold rounded whitespace-nowrap shrink-0 cursor-pointer ${
                  lang === 'bn' ? 'bg-[#EAB308] text-[#0B1F3A]' : 'text-slate-300'
                }`}
              >
                বাংলা
              </button>
              <button
                type="button"
                onClick={() => onToggleLang('en')}
                className={`px-2 py-1 text-[11px] sm:text-xs font-semibold rounded whitespace-nowrap shrink-0 cursor-pointer ${
                  lang === 'en' ? 'bg-[#EAB308] text-[#0B1F3A]' : 'text-slate-300'
                }`}
              >
                EN
              </button>
            </div>
            <PWAInstallButton lang={lang} variant="owner" />
            <button
              type="button"
              onClick={() => onNavigatePage('home')}
              className="btn-tactile inline-flex items-center gap-1.5 px-2.5 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm font-semibold text-[#0B1F3A] bg-[#EAB308] rounded-lg hover:bg-[#CA8A04] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">{copy.backToShop}</span>
            </button>
          </div>
        </div>
      </header>
    );
  }

  return (
    <>
      {/* Top Utility Bar */}
      <div className="bg-[#0B1F3A] text-slate-200 border-b border-[#132B4D] text-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-9 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <a
              href={`tel:${SHOP_INFO.phoneRaw}`}
              className="inline-flex items-center gap-1.5 text-white hover:text-[#EAB308] font-mono-num font-semibold whitespace-nowrap shrink-0"
            >
              <Phone className="w-3.5 h-3.5 text-[#EAB308]" />
              <span>{SHOP_INFO.phone}</span>
            </a>
            <span className="hidden sm:inline text-slate-500">·</span>
            <button
              type="button"
              onClick={() => onNavigatePage('repairs')}
              className="hidden sm:inline-flex items-center gap-1 text-slate-300 hover:text-[#EAB308] truncate cursor-pointer"
            >
              <MapPin className="w-3 h-3 text-[#EAB308] shrink-0" />
              <span className="truncate">
                {lang === 'bn' ? 'সিদ্ধিরগঞ্জ, নারায়ণগঞ্জ' : 'Siddhirganj, Narayanganj'}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-0.5 p-0.5 bg-[#132B4D] rounded-md">
              <button
                type="button"
                onClick={() => onToggleLang('bn')}
                className={`px-2 py-0.5 text-[11px] font-semibold rounded cursor-pointer transition-colors ${
                  lang === 'bn' ? 'bg-[#EAB308] text-[#0B1F3A]' : 'text-slate-300 hover:text-white'
                }`}
              >
                বাংলা
              </button>
              <button
                type="button"
                onClick={() => onToggleLang('en')}
                className={`px-2 py-0.5 text-[11px] font-semibold rounded cursor-pointer transition-colors ${
                  lang === 'en' ? 'bg-[#EAB308] text-[#0B1F3A]' : 'text-slate-300 hover:text-white'
                }`}
              >
                EN
              </button>
            </div>

            <PWAInstallButton lang={lang} variant="utility" />

            <button
              type="button"
              onClick={onNavigateOwner}
              className="hidden sm:inline-flex items-center gap-1 text-slate-200 hover:text-[#EAB308] font-medium cursor-pointer"
            >
              <Store className="w-3.5 h-3.5 text-[#EAB308]" />
              <span>{copy.navOwner}</span>
            </button>

            {user ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigatePage('profile')}
                  className="text-white hover:text-[#EAB308] font-medium truncate max-w-[110px] sm:max-w-[150px] cursor-pointer"
                >
                  {user.displayName || user.email}
                </button>
                <button
                  type="button"
                  onClick={() => void logoutUser()}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  {copy.signOut}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="inline-flex items-center gap-1 text-white hover:text-[#EAB308] font-semibold cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5 text-[#EAB308]" />
                <span>{copy.signIn}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Sticky Marketplace Header */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap md:flex-nowrap items-center justify-between gap-3 sm:gap-5">
          {/* Brand + Mega Menu */}
          <div className="flex items-center gap-3 shrink-0" ref={megaRef}>
            <button
              type="button"
              onClick={() => onNavigatePage('home')}
              className="text-lg sm:text-xl font-bold tracking-tight text-[#0B1F3A] whitespace-nowrap cursor-pointer hover:text-[#132B4D] transition-colors"
            >
              {brandName}
            </button>

            <div className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => setMegaOpen((o) => !o)}
                className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] bg-slate-100 hover:bg-slate-200/80 rounded-lg cursor-pointer"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-[#0B1F3A]" />
                <span>{copy.categoriesMenu}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${megaOpen ? 'rotate-180' : ''}`}
                />
              </button>

              {megaOpen && (
                <div className="animate-modal-in absolute left-0 mt-2 w-72 bg-white border border-slate-200 rounded-xl shadow-xl p-2 z-50">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectCategory('all');
                      onNavigatePage('shop');
                      setMegaOpen(false);
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs font-bold text-[#0B1F3A] bg-amber-50 hover:bg-amber-100 rounded-lg mb-1 cursor-pointer"
                  >
                    <span>{copy.allCategoriesMenu}</span>
                    <span className="font-mono-num text-slate-600">
                      {products.filter((p) => p.active).length}
                    </span>
                  </button>
                  <div className="divide-y divide-slate-100">
                    {(Object.keys(CATEGORY_LABELS) as ProductCategory[]).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          onSelectCategory(cat);
                          onNavigatePage('shop');
                          setMegaOpen(false);
                        }}
                        className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-[#0B1F3A] rounded-lg cursor-pointer"
                      >
                        <span>{lang === 'bn' ? CATEGORY_LABELS[cat].bn : CATEGORY_LABELS[cat].en}</span>
                        <span className="font-mono-num text-[11px] text-slate-400">
                          {categoryCounts[cat] || 0}
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="pt-2 mt-1 border-t border-slate-100 grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onNavigatePage('offers');
                        setMegaOpen(false);
                      }}
                      className="px-2.5 py-1.5 text-[11px] font-bold text-[#EA580C] bg-orange-50 hover:bg-orange-100 rounded-lg cursor-pointer"
                    >
                      {copy.flashDealsTitle}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onNavigatePage('repairs');
                        setMegaOpen(false);
                      }}
                      className="px-2.5 py-1.5 text-[11px] font-bold text-[#0B1F3A] bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                    >
                      {copy.navRepairs}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Live Search Bar */}
          <div className="relative order-3 md:order-2 w-full md:flex-1 max-w-xl" ref={searchRef}>
            <form onSubmit={handleSearchFormSubmit} className="relative flex items-center">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  onSearchChange(e.target.value);
                  setSearchFocused(true);
                }}
                placeholder={copy.searchPlaceholder}
                className="w-full pl-10 pr-20 py-2 text-sm bg-slate-100/90 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#EAB308] transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear search"
                  className="absolute right-14 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="submit"
                className="absolute right-1 px-3 py-1 bg-[#0B1F3A] text-white text-xs font-semibold rounded-md hover:bg-[#132B4D] cursor-pointer"
              >
                {lang === 'bn' ? 'খুঁজুন' : 'Search'}
              </button>
            </form>

            {searchFocused && searchQuery.trim().length > 0 && (
              <div className="animate-modal-in absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden z-50">
                {searchSuggestions.length === 0 ? (
                  <p className="p-4 text-xs text-slate-500 text-center">{copy.searchNoResults}</p>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                    {searchSuggestions.map((prod) => {
                      const img = resolveProductImage(prod.imageUrl);
                      const eff = getEffectiveProductPrice(prod, deals);
                      return (
                        <button
                          key={prod.id}
                          type="button"
                          onClick={() => {
                            setSearchFocused(false);
                            onSelectProduct(prod);
                          }}
                          className="w-full p-2.5 flex items-center gap-3 hover:bg-slate-50 text-left cursor-pointer"
                        >
                          <div className="w-10 h-10 rounded-md bg-slate-100 border border-slate-200 overflow-hidden shrink-0">
                            {img && (
                              <img
                                src={img}
                                alt={lang === 'bn' ? prod.nameBn : prod.nameEn}
                                className="w-full h-full object-cover"
                              />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold text-[#0B1F3A] truncate">
                              {lang === 'bn' ? prod.nameBn : prod.nameEn}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {prod.brand ? `${prod.brand} · ` : ''}
                              {lang === 'bn'
                                ? CATEGORY_LABELS[prod.category].bn
                                : CATEGORY_LABELS[prod.category].en}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-xs font-bold font-mono-num text-[#0B1F3A]">
                              {formatBDT(eff.price)}
                            </p>
                            {eff.originalPrice && (
                              <p className="text-[10px] font-mono-num text-slate-400 line-through">
                                {formatBDT(eff.originalPrice)}
                              </p>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Desktop Page Links + Wishlist + Cart */}
          <div className="order-2 md:order-3 flex items-center gap-2 sm:gap-3 shrink-0">
            <nav className="hidden lg:flex items-center gap-4 text-xs font-semibold text-slate-600 mr-1">
              {(
                [
                  { id: 'home', label: copy.navHome },
                  { id: 'shop', label: copy.navShop },
                  { id: 'offers', label: copy.navOffers, badge: activeDealsCount },
                  { id: 'repairs', label: copy.navRepairs },
                  { id: 'profile', label: copy.navProfile },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-active={page === item.id}
                  onClick={() => onNavigatePage(item.id)}
                  className={`nav-link-glide inline-flex items-center gap-1 py-1 cursor-pointer transition-colors ${
                    page === item.id
                      ? 'text-[#0B1F3A] font-bold'
                      : 'hover:text-[#0B1F3A]'
                  }`}
                >
                  <span>{item.label}</span>
                  {'badge' in item && item.badge ? (
                    <span className="px-1.5 py-0.5 text-[10px] font-mono-num font-bold bg-[#EA580C] text-white rounded">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              ))}
            </nav>

            <button
              type="button"
              onClick={() => onNavigatePage('profile')}
              aria-label={copy.profileTabWishlist}
              className="relative p-2 text-slate-600 hover:text-[#0B1F3A] hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              <Heart className={`w-5 h-5 ${wishlistCount > 0 ? 'text-rose-500 fill-rose-500' : ''}`} />
              {wishlistCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-rose-600 text-white text-[10px] font-mono-num font-bold rounded-full flex items-center justify-center">
                  {wishlistCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenCart}
              className="btn-tactile inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-bold text-[#0B1F3A] bg-[#EAB308] rounded-lg hover:bg-[#CA8A04] hover:shadow-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" />
              <span className="font-mono-num">
                {copy.cartButton} ({cartCount})
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 flex items-center justify-around px-1 py-1.5 shadow-[0_-4px_16px_rgba(11,31,58,0.06)]"
      >
        {(
          [
            { id: 'home', label: copy.navHome, icon: Home },
            { id: 'shop', label: copy.navShop, icon: Tag },
            { id: 'offers', label: copy.navOffers, icon: Flame },
            { id: 'repairs', label: copy.navRepairs, icon: Wrench },
            { id: 'profile', label: copy.navProfile, icon: UserIcon },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = page === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigatePage(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 px-2.5 py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                active ? 'text-[#0B1F3A]' : 'text-slate-500'
              }`}
            >
              <Icon
                className={`w-4 h-4 ${
                  active
                    ? item.id === 'offers'
                      ? 'text-[#EA580C]'
                      : 'text-[#0B1F3A]'
                    : ''
                }`}
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
};
