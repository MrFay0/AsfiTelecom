import React from 'react';
import { ShoppingBag, ArrowLeft } from 'lucide-react';
import { SHOP_INFO, t } from '../i18n/translations';
import type { AppView, Language } from '../types';

interface NavbarProps {
  lang: Language;
  view: AppView;
  cartCount: number;
  onNavigateView: (view: AppView, anchor?: string) => void;
  onOpenCart: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  lang,
  view,
  cartCount,
  onNavigateView,
  onOpenCart,
}) => {
  const copy = t(lang);
  const brandName = lang === 'bn' ? SHOP_INFO.nameBn : SHOP_INFO.nameEn;

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/90">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-element brand wordmark */}
        <button
          type="button"
          onClick={() => onNavigateView('storefront', 'top')}
          className="text-xl font-bold tracking-tight text-[#0B1F3A] whitespace-nowrap shrink-0 cursor-pointer hover:text-[#132B4D] transition-colors btn-tactile"
        >
          {brandName}
        </button>

        {/* Zone 2: 4 concise single-line nav links */}
        <nav
          aria-label="Primary Navigation"
          className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600"
        >
          <button
            type="button"
            onClick={() => onNavigateView('storefront', 'shop')}
            className="nav-link-glide hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1"
          >
            {copy.navShop}
          </button>
          <button
            type="button"
            onClick={() => onNavigateView('storefront', 'repairs')}
            className="nav-link-glide hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1"
          >
            {copy.navRepairs}
          </button>
          <button
            type="button"
            onClick={() => onNavigateView('storefront', 'track')}
            className="nav-link-glide hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1"
          >
            {copy.navTrack}
          </button>
          <button
            type="button"
            data-active={view === 'owner'}
            onClick={() => onNavigateView('owner')}
            className={`nav-link-glide hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 ${
              view === 'owner' ? 'text-[#0B1F3A] font-semibold' : ''
            }`}
          >
            {copy.navOwner}
          </button>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center shrink-0">
          {view === 'owner' ? (
            <button
              type="button"
              onClick={() => onNavigateView('storefront', 'top')}
              className="btn-tactile inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0B1F3A] rounded-lg hover:bg-[#132B4D] hover:shadow-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{copy.backToShop}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenCart}
              className="btn-tactile inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-[#0B1F3A] bg-[#EAB308] rounded-lg hover:bg-[#CA8A04] hover:shadow-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" />
              <span className="font-mono-num">
                {copy.cartButton} ({cartCount})
              </span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
