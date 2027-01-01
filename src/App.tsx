import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { MapPin, Phone } from 'lucide-react';
import {
  auth,
  BOOTSTRAPPED_OWNER_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  buildStarterCoupons,
  buildStarterDeals,
  STARTER_BANNERS,
  STARTER_PRODUCTS,
  STARTER_SERVICES,
} from './data/catalogAssets';
import { SHOP_INFO, t } from './i18n/translations';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { HomePage } from './components/marketplace/HomePage';
import { ShopPage } from './components/marketplace/ShopPage';
import { OffersPage } from './components/marketplace/OffersPage';
import { RepairsLocationPage } from './components/marketplace/RepairsLocationPage';
import { ProfilePage } from './components/marketplace/ProfilePage';
import { ProductDetailModal } from './components/marketplace/ProductDetailModal';
import { CompareBar, CompareModal } from './components/marketplace/CompareModal';
import { CartDrawer } from './components/CartDrawer';
import { OwnerDashboard } from './components/OwnerDashboard';
import { AgentConsole } from './components/AgentConsole';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import {
  clampString,
  isDealActive,
  type AppView,
  type CartEntry,
  type Coupon,
  type CustomerProfile,
  type Deal,
  type Language,
  type MarketplacePage,
  type Order,
  type Product,
  type ProductCategory,
  type ProductReview,
  type PromoBanner,
  type RepairService,
  type RepairTicket,
} from './types';

const LANG_STORAGE_KEY = 'asfitelecom_lang_v1';
const CART_STORAGE_KEY = 'asfitelecom_cart_v1';
const WISHLIST_STORAGE_KEY = 'asfitelecom_wishlist_v1';

const VALID_PAGES: MarketplacePage[] = ['home', 'shop', 'offers', 'repairs', 'profile'];

function parseHashRoute(): { view: AppView; page: MarketplacePage } {
  const path = (window.location.pathname || '').replace(/\/+$/, '').toLowerCase();
  const hash = (window.location.hash || '').replace(/^#\/?/, '').toLowerCase();
  if (hash === 'agent-console' || path.endsWith('/agent-console')) {
    return { view: 'agent-console', page: 'home' };
  }
  if (hash === 'owner') return { view: 'owner', page: 'home' };
  if (VALID_PAGES.includes(hash as MarketplacePage)) {
    return { view: 'storefront', page: hash as MarketplacePage };
  }
  return { view: 'storefront', page: 'home' };
}

export const App: React.FC = () => {
  const [lang, setLang] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      return saved === 'bn' ? 'bn' : 'en';
    } catch {
      return 'en';
    }
  });

  const initialRoute = useMemo(() => parseHashRoute(), []);
  const [view, setView] = useState<AppView>(initialRoute.view);
  const [page, setPage] = useState<MarketplacePage>(initialRoute.page);
  const [cartOpen, setCartOpen] = useState(false);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAdminUser, setIsAdminUser] = useState(false);

  const [products, setProducts] = useState<Product[]>(
    STARTER_PRODUCTS.map((p) => ({ ...p, isPreviewOnly: true }))
  );
  const [services, setServices] = useState<RepairService[]>(
    STARTER_SERVICES.map((s) => ({ ...s, isPreviewOnly: true }))
  );
  const [deals, setDeals] = useState<Deal[]>(() =>
    buildStarterDeals().map((d) => ({ ...d, isPreviewOnly: true }))
  );
  const [banners, setBanners] = useState<PromoBanner[]>(
    STARTER_BANNERS.map((b) => ({ ...b, isPreviewOnly: true }))
  );
  const [coupons, setCoupons] = useState<Coupon[]>(() =>
    buildStarterCoupons().map((c) => ({ ...c, isPreviewOnly: true }))
  );
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  const [myOrders, setMyOrders] = useState<Order[]>([]);
  const [myRepairs, setMyRepairs] = useState<RepairTicket[]>([]);
  const [customerProfile, setCustomerProfile] = useState<CustomerProfile | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | ProductCategory>('all');
  const [activeProductModal, setActiveProductModal] = useState<Product | null>(null);
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const [appliedCouponCode, setAppliedCouponCode] = useState('');

  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareModalOpen, setCompareModalOpen] = useState(false);

  const [wishlistIds, setWishlistIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(WISHLIST_STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as string[]) : [];
      return Array.isArray(parsed) ? parsed.slice(0, 50) : [];
    } catch {
      return [];
    }
  });

  const [cart, setCart] = useState<CartEntry[]>(() => {
    try {
      const raw = localStorage.getItem(CART_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as CartEntry[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  // Sync browser hash navigation (Back / Forward buttons)
  useEffect(() => {
    const handleHashChange = () => {
      const next = parseHashRoute();
      setView(next.view);
      setPage(next.page);
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const navigatePage = useCallback((nextPage: MarketplacePage) => {
    setView('storefront');
    setPage(nextPage);
    if (window.location.pathname.toLowerCase().endsWith('/agent-console')) {
      window.history.replaceState(null, '', import.meta.env.BASE_URL || '/');
    }
    if (window.location.hash !== `#${nextPage}`) {
      window.location.hash = `#${nextPage}`;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateOwner = useCallback(() => {
    setView('owner');
    if (window.location.hash !== '#owner') {
      window.location.hash = '#owner';
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleToggleLang = (next: Language) => {
    setLang(next);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // ignore storage errors
    }
  }, [cart]);

  useEffect(() => {
    try {
      localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(wishlistIds));
    } catch {
      // ignore storage errors
    }
  }, [wishlistIds]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    let active = true;
    const checkAdmin = async () => {
      if (!authReady || !user || !user.emailVerified) {
        if (active) setIsAdminUser(false);
        return;
      }
      if (user.email === BOOTSTRAPPED_OWNER_EMAIL) {
        if (active) setIsAdminUser(true);
        return;
      }
      try {
        const lowerEmail = (user.email || '').trim().toLowerCase();
        const [admSnap, stSnap] = await Promise.all([
          getDoc(doc(db, 'admins', user.uid)),
          lowerEmail ? getDoc(doc(db, 'staffInvites', lowerEmail)) : Promise.resolve(null),
        ]);
        if (active) {
          setIsAdminUser(
            admSnap.exists() || Boolean(stSnap && stSnap.exists() && stSnap.data()?.active === true)
          );
        }
      } catch {
        if (active) setIsAdminUser(false);
      }
    };
    void checkAdmin();
    return () => {
      active = false;
    };
  }, [authReady, user]);

  const loadCatalogAndPromos = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const [prodSnap, srvSnap, dealSnap, banSnap, coupSnap] = await Promise.all([
        getDocs(query(collection(db, 'products'), limit(100))),
        getDocs(query(collection(db, 'services'), limit(100))),
        getDocs(query(collection(db, 'deals'), limit(50))),
        getDocs(query(collection(db, 'banners'), limit(30))),
        getDocs(query(collection(db, 'coupons'), limit(50))),
      ]);

      setProducts(
        !prodSnap.empty
          ? prodSnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<Product, 'id'>),
              isPreviewOnly: false,
            }))
          : STARTER_PRODUCTS.map((p) => ({ ...p, isPreviewOnly: true }))
      );

      setServices(
        !srvSnap.empty
          ? srvSnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<RepairService, 'id'>),
              isPreviewOnly: false,
            }))
          : STARTER_SERVICES.map((s) => ({ ...s, isPreviewOnly: true }))
      );

      setDeals(
        !dealSnap.empty
          ? dealSnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<Deal, 'id'>),
              isPreviewOnly: false,
            }))
          : buildStarterDeals().map((d) => ({ ...d, isPreviewOnly: true }))
      );

      setBanners(
        !banSnap.empty
          ? banSnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<PromoBanner, 'id'>),
              isPreviewOnly: false,
            }))
          : STARTER_BANNERS.map((b) => ({ ...b, isPreviewOnly: true }))
      );

      setCoupons(
        !coupSnap.empty
          ? coupSnap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<Coupon, 'id'>),
              isPreviewOnly: false,
            }))
          : buildStarterCoupons().map((c) => ({ ...c, isPreviewOnly: true }))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'products/services/promos');
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  const loadReviews = useCallback(async () => {
    try {
      const revSnap = await getDocs(
        query(collection(db, 'reviews'), orderBy('createdAt', 'desc'), limit(200))
      );
      setReviews(
        revSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ProductReview, 'id'>),
        }))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'reviews');
    }
  }, []);

  useEffect(() => {
    void loadCatalogAndPromos();
    void loadReviews();
  }, [loadCatalogAndPromos, loadReviews]);

  const loadCustomerData = useCallback(async () => {
    if (!authReady || !user || !user.emailVerified) {
      setMyOrders([]);
      setMyRepairs([]);
      setCustomerProfile(null);
      return;
    }
    try {
      const [ordSnap, repSnap, profSnap] = await Promise.all([
        getDocs(query(collection(db, 'orders'), where('customerUid', '==', user.uid), limit(50))),
        getDocs(query(collection(db, 'repairs'), where('customerUid', '==', user.uid), limit(50))),
        getDoc(doc(db, 'customerProfiles', user.uid)),
      ]);
      setMyOrders(ordSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) })));
      setMyRepairs(
        repSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RepairTicket, 'id'>) }))
      );
      if (profSnap.exists()) {
        const prof = profSnap.data() as CustomerProfile;
        setCustomerProfile(prof);
        if (Array.isArray(prof.wishlistIds)) {
          setWishlistIds((localIds) =>
            Array.from(new Set([...prof.wishlistIds, ...localIds])).slice(0, 50)
          );
        }
      } else {
        setCustomerProfile(null);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'orders/repairs/customerProfiles');
    }
  }, [authReady, user]);

  useEffect(() => {
    void loadCustomerData();
  }, [loadCustomerData]);

  const ratingMap = useMemo(() => {
    const acc: Record<string, { sum: number; count: number }> = {};
    for (const r of reviews) {
      if (!acc[r.productId]) acc[r.productId] = { sum: 0, count: 0 };
      acc[r.productId].sum += r.rating;
      acc[r.productId].count += 1;
    }
    const out: Record<string, { avg: number; count: number }> = {};
    for (const [pid, v] of Object.entries(acc)) {
      out[pid] = { avg: v.sum / v.count, count: v.count };
    }
    return out;
  }, [reviews]);

  const activeDealsCount = useMemo(
    () => deals.filter((d) => isDealActive(d)).length,
    [deals]
  );

  const handleAddToCart = (product: Product, qty = 1) => {
    const addQty = Math.max(1, Math.round(qty));
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id
            ? { ...item, qty: Math.min(item.qty + addQty, Math.max(1, product.stock)) }
            : item
        );
      }
      return [...prev, { product, qty: Math.min(addQty, Math.max(1, product.stock)) }];
    });
    setJustAddedId(product.id);
    window.setTimeout(() => {
      setJustAddedId((curr) => (curr === product.id ? null : curr));
    }, 1200);
  };

  const handleUpdateQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.product.id === productId
            ? { ...item, qty: Math.min(item.qty + delta, Math.max(1, item.product.stock)) }
            : item
        )
        .filter((item) => item.qty > 0)
    );
  };

  const handleRemoveCartItem = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const handleToggleWishlist = (productId: string) => {
    setWishlistIds((prev) => {
      const next = prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [productId, ...prev].slice(0, 50);

      if (user && user.emailVerified) {
        const nextProfile: CustomerProfile = {
          uid: user.uid,
          displayName: clampString(user.displayName || customerProfile?.displayName || 'Customer', 100),
          defaultPhone: clampString(customerProfile?.defaultPhone || '', 20),
          wishlistIds: next,
          addresses: customerProfile?.addresses || [],
        };
        void setDoc(doc(db, 'customerProfiles', user.uid), {
          ...nextProfile,
          updatedAt: serverTimestamp(),
        })
          .then(() => setCustomerProfile(nextProfile))
          .catch((error) =>
            handleFirestoreError(error, OperationType.WRITE, `customerProfiles/${user.uid}`)
          );
      }
      return next;
    });
  };

  const handleToggleCompare = (productId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(productId)) return prev.filter((id) => id !== productId);
      if (prev.length >= 3) return [...prev.slice(1), productId];
      return [...prev, productId];
    });
  };

  const compareProducts = useMemo(
    () => compareIds.map((id) => products.find((p) => p.id === id)).filter(Boolean) as Product[],
    [compareIds, products]
  );

  const cartCount = cart.reduce((sum, entry) => sum + entry.qty, 0);
  const copy = t(lang);

  if (view === 'agent-console') {
    return (
      <ErrorBoundary>
        <AgentConsole
          lang={lang}
          onToggleLang={handleToggleLang}
          authReady={authReady}
          user={user}
          onBackToShop={() => navigatePage('home')}
        />
        <OfflineIndicator lang={lang} />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900">
        <Navbar
          lang={lang}
          onToggleLang={handleToggleLang}
          view={view}
          page={page}
          user={user}
          cartCount={cartCount}
          wishlistCount={wishlistIds.length}
          searchQuery={searchQuery}
          products={products}
          deals={deals}
          activeDealsCount={activeDealsCount}
          onSearchChange={setSearchQuery}
          onSubmitSearch={() => navigatePage('shop')}
          onSelectCategory={(cat) => {
            setSelectedCategory(cat);
            navigatePage('shop');
          }}
          onSelectProduct={(prod) => setActiveProductModal(prod)}
          onNavigatePage={navigatePage}
          onNavigateOwner={navigateOwner}
          onOpenCart={() => setCartOpen(true)}
        />

        {view === 'owner' ? (
          <OwnerDashboard
            lang={lang}
            onToggleLang={handleToggleLang}
            authReady={authReady}
            user={user}
            products={products}
            services={services}
            deals={deals}
            banners={banners}
            coupons={coupons}
            onRefreshCatalog={() => void loadCatalogAndPromos()}
            onNavigateView={(nextView) => {
              if (nextView === 'storefront') navigatePage('home');
              else navigateOwner();
            }}
          />
        ) : (
          <>
            <main className="flex-1">
              {page === 'home' && (
                <HomePage
                  lang={lang}
                  user={user}
                  products={products}
                  deals={deals}
                  banners={banners}
                  coupons={coupons}
                  ratingMap={ratingMap}
                  wishlistIds={wishlistIds}
                  compareIds={compareIds}
                  justAddedId={justAddedId}
                  onNavigatePage={navigatePage}
                  onSelectCategory={(cat) => setSelectedCategory(cat)}
                  onQuickView={(prod) => setActiveProductModal(prod)}
                  onAddToCart={(prod) => handleAddToCart(prod, 1)}
                  onToggleWishlist={handleToggleWishlist}
                  onToggleCompare={handleToggleCompare}
                />
              )}

              {page === 'shop' && (
                <ShopPage
                  lang={lang}
                  products={products}
                  deals={deals}
                  loadingCatalog={loadingCatalog}
                  searchQuery={searchQuery}
                  selectedCategory={selectedCategory}
                  ratingMap={ratingMap}
                  wishlistIds={wishlistIds}
                  compareIds={compareIds}
                  justAddedId={justAddedId}
                  onSelectCategory={setSelectedCategory}
                  onSearchChange={setSearchQuery}
                  onQuickView={(prod) => setActiveProductModal(prod)}
                  onAddToCart={(prod) => handleAddToCart(prod, 1)}
                  onToggleWishlist={handleToggleWishlist}
                  onToggleCompare={handleToggleCompare}
                />
              )}

              {page === 'offers' && (
                <OffersPage
                  lang={lang}
                  products={products}
                  deals={deals}
                  banners={banners}
                  coupons={coupons}
                  appliedCouponCode={appliedCouponCode}
                  justAddedId={justAddedId}
                  onQuickView={(prod) => setActiveProductModal(prod)}
                  onAddToCart={(prod) => handleAddToCart(prod, 1)}
                  onApplyCouponInCart={(code) => {
                    setAppliedCouponCode(code);
                    setCartOpen(true);
                  }}
                  onNavigatePage={navigatePage}
                />
              )}

              {page === 'repairs' && (
                <RepairsLocationPage
                  lang={lang}
                  user={user}
                  services={services}
                  onRefreshCustomerHistory={() => void loadCustomerData()}
                />
              )}

              {page === 'profile' && (
                <ProfilePage
                  lang={lang}
                  user={user}
                  profile={customerProfile}
                  products={products}
                  deals={deals}
                  ratingMap={ratingMap}
                  wishlistIds={wishlistIds}
                  compareIds={compareIds}
                  justAddedId={justAddedId}
                  myOrders={myOrders}
                  myRepairs={myRepairs}
                  onRefreshCustomerHistory={() => void loadCustomerData()}
                  onProfileSaved={(prof) => setCustomerProfile(prof)}
                  onQuickView={(prod) => setActiveProductModal(prod)}
                  onAddToCart={(prod) => handleAddToCart(prod, 1)}
                  onToggleWishlist={handleToggleWishlist}
                  onToggleCompare={handleToggleCompare}
                  onNavigatePage={navigatePage}
                />
              )}
            </main>

            {/* Shared Marketplace Footer */}
            <footer className="bg-[#0B1F3A] text-slate-300 border-t border-[#132B4D] pb-16 lg:pb-0">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                <div className="space-y-1.5">
                  <p className="text-lg font-bold text-white">
                    {lang === 'bn' ? SHOP_INFO.nameBn : SHOP_INFO.nameEn}
                  </p>
                  <p className="text-sm">
                    {lang === 'bn' ? SHOP_INFO.proprietorBn : SHOP_INFO.proprietorEn} ·{' '}
                    <a
                      href={`tel:${SHOP_INFO.phoneRaw}`}
                      className="inline-flex items-center gap-1 text-[#EAB308] font-mono-num hover:underline"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>{SHOP_INFO.phone}</span>
                    </a>
                  </p>
                  <p className="text-xs text-slate-400">
                    <a
                      href={SHOP_INFO.mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-[#EAB308] transition-colors inline-flex items-center gap-1"
                    >
                      <MapPin className="w-3 h-3 text-[#EAB308] shrink-0" />
                      <span>{lang === 'bn' ? SHOP_INFO.addressBn : SHOP_INFO.addressEn}</span>
                    </a>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-5 text-xs text-slate-400">
                  <button
                    type="button"
                    onClick={() => navigatePage('home')}
                    className="hover:text-white transition-colors cursor-pointer"
                  >
                    {copy.navHome}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigatePage('shop')}
                    className="hover:text-white transition-colors cursor-pointer"
                  >
                    {copy.navShop}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigatePage('offers')}
                    className="hover:text-white transition-colors cursor-pointer"
                  >
                    {copy.navOffers}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigatePage('repairs')}
                    className="hover:text-white transition-colors cursor-pointer"
                  >
                    {copy.navRepairs}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigatePage('profile')}
                    className="hover:text-white transition-colors cursor-pointer"
                  >
                    {copy.navProfile}
                  </button>
                  <button
                    type="button"
                    onClick={navigateOwner}
                    className="hover:text-[#EAB308] transition-colors cursor-pointer"
                  >
                    {copy.navOwner}
                  </button>
                  <PWAInstallButton lang={lang} variant="footer" />
                </div>
              </div>
            </footer>
          </>
        )}

        <ProductDetailModal
          lang={lang}
          user={user}
          product={activeProductModal}
          deals={deals}
          reviews={reviews}
          isAdmin={isAdminUser}
          isWishlisted={activeProductModal ? wishlistIds.includes(activeProductModal.id) : false}
          isCompared={activeProductModal ? compareIds.includes(activeProductModal.id) : false}
          onClose={() => setActiveProductModal(null)}
          onAddToCart={handleAddToCart}
          onToggleWishlist={handleToggleWishlist}
          onToggleCompare={handleToggleCompare}
          onReviewsChanged={() => void loadReviews()}
        />

        {view === 'storefront' && (
          <CompareBar
            lang={lang}
            compareProducts={compareProducts}
            onRemoveCompare={(id) => handleToggleCompare(id)}
            onClearCompare={() => setCompareIds([])}
            onOpenCompareModal={() => setCompareModalOpen(true)}
          />
        )}

        <CompareModal
          open={compareModalOpen}
          lang={lang}
          compareProducts={compareProducts}
          deals={deals}
          ratingMap={ratingMap}
          onClose={() => setCompareModalOpen(false)}
          onRemoveCompare={(id) => handleToggleCompare(id)}
          onAddToCart={(prod) => handleAddToCart(prod, 1)}
        />

        <CartDrawer
          open={cartOpen}
          lang={lang}
          user={user}
          cart={cart}
          deals={deals}
          coupons={coupons}
          savedAddresses={customerProfile?.addresses || []}
          appliedCouponCode={appliedCouponCode}
          onApplyCouponCode={setAppliedCouponCode}
          onClose={() => setCartOpen(false)}
          onUpdateQty={handleUpdateQty}
          onRemoveItem={handleRemoveCartItem}
          onClearCart={() => setCart([])}
          onOrderCreated={() => void loadCustomerData()}
        />

        <OfflineIndicator lang={lang} />
      </div>
    </ErrorBoundary>
  );
};
