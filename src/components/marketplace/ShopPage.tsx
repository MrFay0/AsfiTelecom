import React, { useMemo, useState } from 'react';
import { Package, RotateCcw, SlidersHorizontal, Star, X } from 'lucide-react';
import { CATEGORY_LABELS, t } from '../../i18n/translations';
import {
  formatBDT,
  getEffectiveProductPrice,
  type Deal,
  type Language,
  type Product,
  type ProductCategory,
} from '../../types';
import { ProductCard } from './ProductCard';

interface ShopPageProps {
  lang: Language;
  products: Product[];
  deals: Deal[];
  loadingCatalog: boolean;
  searchQuery: string;
  selectedCategory: 'all' | ProductCategory;
  ratingMap: Record<string, { avg: number; count: number }>;
  wishlistIds: string[];
  compareIds: string[];
  justAddedId: string | null;
  onSelectCategory: (cat: 'all' | ProductCategory) => void;
  onSearchChange: (q: string) => void;
  onQuickView: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onToggleWishlist: (productId: string) => void;
  onToggleCompare: (productId: string) => void;
}

type ShopSortOption = 'featured' | 'price_asc' | 'price_desc' | 'top_rated' | 'discount';

export const ShopPage: React.FC<ShopPageProps> = ({
  lang,
  products,
  deals,
  loadingCatalog,
  searchQuery,
  selectedCategory,
  ratingMap,
  wishlistIds,
  compareIds,
  justAddedId,
  onSelectCategory,
  onSearchChange,
  onQuickView,
  onAddToCart,
  onToggleWishlist,
  onToggleCompare,
}) => {
  const copy = t(lang);
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [minRating, setMinRating] = useState<number>(0);
  const [sortBy, setSortBy] = useState<ShopSortOption>('featured');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const maxCatalogPrice = useMemo(() => {
    const prices = products.filter((p) => p.active).map((p) => p.price);
    return Math.max(2000, ...prices);
  }, [products]);

  const [priceMin, setPriceMin] = useState<number>(0);
  const [priceMax, setPriceMax] = useState<number>(5000);
  const effectiveMaxSlider = Math.max(maxCatalogPrice, priceMax);

  const availableBrands = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.active && p.brand && p.brand.trim()) {
        set.add(p.brand.trim());
      }
    }
    return Array.from(set).sort();
  }, [products]);

  const toggleBrand = (brand: string) => {
    setSelectedBrands((prev) =>
      prev.includes(brand) ? prev.filter((b) => b !== brand) : [...prev, brand]
    );
  };

  const resetFilters = () => {
    onSelectCategory('all');
    onSearchChange('');
    setSelectedBrands([]);
    setInStockOnly(false);
    setMinRating(0);
    setPriceMin(0);
    setPriceMax(maxCatalogPrice);
    setSortBy('featured');
  };

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products
      .filter((p) => p.active)
      .filter((p) => selectedCategory === 'all' || p.category === selectedCategory)
      .filter((p) => {
        if (selectedBrands.length === 0) return true;
        return Boolean(p.brand && selectedBrands.includes(p.brand.trim()));
      })
      .filter((p) => (inStockOnly ? p.stock > 0 : true))
      .filter((p) => {
        const eff = getEffectiveProductPrice(p, deals).price;
        return eff >= priceMin && eff <= priceMax;
      })
      .filter((p) => {
        if (minRating <= 0) return true;
        const r = ratingMap[p.id];
        const score = r && r.count > 0 ? r.avg : 5;
        return score >= minRating;
      })
      .filter((p) => {
        if (!q) return true;
        return (
          p.nameEn.toLowerCase().includes(q) ||
          p.nameBn.toLowerCase().includes(q) ||
          (p.brand || '').toLowerCase().includes(q) ||
          p.descriptionEn.toLowerCase().includes(q) ||
          p.descriptionBn.toLowerCase().includes(q)
        );
      });

    if (sortBy === 'price_asc') {
      return [...list].sort(
        (a, b) =>
          getEffectiveProductPrice(a, deals).price - getEffectiveProductPrice(b, deals).price
      );
    }
    if (sortBy === 'price_desc') {
      return [...list].sort(
        (a, b) =>
          getEffectiveProductPrice(b, deals).price - getEffectiveProductPrice(a, deals).price
      );
    }
    if (sortBy === 'top_rated') {
      return [...list].sort((a, b) => {
        const ra = ratingMap[a.id]?.avg || 5;
        const rb = ratingMap[b.id]?.avg || 5;
        return rb - ra;
      });
    }
    if (sortBy === 'discount') {
      return [...list].sort(
        (a, b) =>
          getEffectiveProductPrice(b, deals).discountPercent -
          getEffectiveProductPrice(a, deals).discountPercent
      );
    }
    return list;
  }, [
    products,
    deals,
    searchQuery,
    selectedCategory,
    selectedBrands,
    inStockOnly,
    priceMin,
    priceMax,
    minRating,
    ratingMap,
    sortBy,
  ]);

  const filterPanelContent = (
    <div className="space-y-6">
      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
        <h2 className="text-sm font-bold text-[#0B1F3A] flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4" />
          <span>{copy.filtersTitle}</span>
        </h2>
        <button
          type="button"
          onClick={resetFilters}
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#EA580C] hover:underline cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          <span>{copy.clearFilters}</span>
        </button>
      </div>

      {/* Category Filter */}
      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
          {copy.categoriesMenu}
        </p>
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => onSelectCategory('all')}
            className={`w-full text-left px-2.5 py-1.5 text-xs rounded-lg font-medium cursor-pointer transition-colors ${
              selectedCategory === 'all'
                ? 'bg-[#0B1F3A] text-white font-bold'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            {copy.allCategories}
          </button>
          {(Object.keys(CATEGORY_LABELS) as ProductCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => onSelectCategory(cat)}
              className={`w-full text-left px-2.5 py-1.5 text-xs rounded-lg font-medium cursor-pointer transition-colors ${
                selectedCategory === cat
                  ? 'bg-[#0B1F3A] text-white font-bold'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              {lang === 'bn' ? CATEGORY_LABELS[cat].bn : CATEGORY_LABELS[cat].en}
            </button>
          ))}
        </div>
      </div>

      {/* Price Range Filter */}
      <div className="space-y-2.5 border-t border-slate-100 pt-4">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold uppercase tracking-wider text-slate-500">
            {copy.priceRangeLabel}
          </span>
          <span className="font-mono-num font-bold text-[#0B1F3A]">
            {formatBDT(priceMin)} – {formatBDT(priceMax)}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            min={0}
            max={priceMax}
            value={priceMin}
            onChange={(e) => setPriceMin(Math.max(0, Number(e.target.value) || 0))}
            aria-label="Minimum price"
            className="w-full px-2.5 py-1.5 text-xs font-mono-num border border-slate-300 rounded-lg"
          />
          <input
            type="number"
            min={priceMin}
            max={effectiveMaxSlider}
            value={priceMax}
            onChange={(e) =>
              setPriceMax(Math.max(priceMin, Number(e.target.value) || maxCatalogPrice))
            }
            aria-label="Maximum price"
            className="w-full px-2.5 py-1.5 text-xs font-mono-num border border-slate-300 rounded-lg"
          />
        </div>
        <input
          type="range"
          min={0}
          max={effectiveMaxSlider}
          step={50}
          value={priceMax}
          onChange={(e) => setPriceMax(Math.max(priceMin, Number(e.target.value)))}
          className="w-full accent-[#0B1F3A] cursor-pointer"
        />
      </div>

      {/* Brand Filter */}
      {availableBrands.length > 0 && (
        <div className="space-y-2 border-t border-slate-100 pt-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
            {copy.brandsLabel}
          </p>
          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
            {availableBrands.map((brand) => (
              <label
                key={brand}
                className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer hover:text-[#0B1F3A]"
              >
                <input
                  type="checkbox"
                  checked={selectedBrands.includes(brand)}
                  onChange={() => toggleBrand(brand)}
                  className="rounded border-slate-300 accent-[#0B1F3A]"
                />
                <span className="truncate">{brand}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Rating Filter */}
      <div className="space-y-2 border-t border-slate-100 pt-4">
        <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
          {copy.minRatingLabel}
        </p>
        <div className="space-y-1">
          {[0, 4, 3].map((ratingVal) => (
            <button
              key={ratingVal}
              type="button"
              onClick={() => setMinRating(ratingVal)}
              className={`w-full flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-lg cursor-pointer ${
                minRating === ratingVal
                  ? 'bg-amber-50 text-[#0B1F3A] font-bold border border-amber-200'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              {ratingVal === 0 ? (
                <span>{copy.allRatings}</span>
              ) : (
                <>
                  <Star className="w-3.5 h-3.5 text-[#EAB308] fill-[#EAB308]" />
                  <span className="font-mono-num">{ratingVal}.0</span>
                  <span>{copy.starsAndUp}</span>
                </>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* In Stock Toggle */}
      <div className="border-t border-slate-100 pt-4">
        <label className="flex items-center justify-between text-xs font-semibold text-slate-700 cursor-pointer">
          <span>{copy.inStockOnly}</span>
          <input
            type="checkbox"
            checked={inStockOnly}
            onChange={(e) => setInStockOnly(e.target.checked)}
            className="w-4 h-4 accent-[#0B1F3A]"
          />
        </label>
      </div>
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold text-[#0B1F3A]">{copy.shopSectionTitle}</h1>
          <p className="text-sm text-slate-600">{copy.shopSectionSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            className="lg:hidden btn-tactile inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-white border border-slate-300 text-[#0B1F3A] rounded-lg cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>{copy.filtersTitle}</span>
          </button>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as ShopSortOption)}
            aria-label={copy.sortByLabel}
            className="px-3.5 py-2 text-xs sm:text-sm font-medium bg-white border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#EAB308] cursor-pointer"
          >
            <option value="featured">{copy.sortFeatured}</option>
            <option value="price_asc">{copy.sortPriceAsc}</option>
            <option value="price_desc">{copy.sortPriceDesc}</option>
            <option value="top_rated">{copy.sortTopRated}</option>
            <option value="discount">{copy.sortDiscount}</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Desktop Sticky Filter Sidebar */}
        <aside className="hidden lg:block lg:col-span-3 sticky top-20 bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          {filterPanelContent}
        </aside>

        {/* Product Grid Area */}
        <div className="lg:col-span-9 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="font-mono-num">
              {copy.showingResults}: <strong className="text-[#0B1F3A]">{filteredProducts.length}</strong>
            </span>
            {searchQuery.trim() && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 rounded-md text-[#0B1F3A] font-medium">
                <span>&ldquo;{searchQuery}&rdquo;</span>
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="hover:text-red-600 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>

          {loadingCatalog ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <div
                  key={n}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden animate-pulse"
                >
                  <div className="aspect-[4/3] bg-slate-200" />
                  <div className="p-4 space-y-3">
                    <div className="h-3 w-20 bg-slate-200 rounded" />
                    <div className="h-4 w-3/4 bg-slate-200 rounded" />
                    <div className="h-8 w-full bg-slate-200 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
              <Package className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">{copy.searchNoResults}</p>
              <button
                type="button"
                onClick={resetFilters}
                className="btn-tactile px-4 py-2 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg cursor-pointer"
              >
                {copy.clearFilters}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
              {filteredProducts.map((product) => (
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
          )}
        </div>
      </div>

      {/* Mobile Filter Drawer */}
      {mobileFiltersOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-start bg-slate-950/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-80 max-w-[85vw] bg-white h-full overflow-y-auto p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="text-base font-bold text-[#0B1F3A]">{copy.filtersTitle}</span>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {filterPanelContent}
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(false)}
              className="w-full py-2.5 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg cursor-pointer"
            >
              {lang === 'bn' ? 'ফলাফল দেখুন' : 'Show Results'} ({filteredProducts.length})
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
