import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { STARTER_PRODUCTS, STARTER_SERVICES } from './data/catalogAssets';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { StorefrontView } from './components/StorefrontView';
import { CartDrawer } from './components/CartDrawer';
import { OwnerDashboard } from './components/OwnerDashboard';
import type {
  AppView,
  CartEntry,
  Language,
  Order,
  Product,
  RepairService,
  RepairTicket,
} from './types';

const LANG_STORAGE_KEY = 'asfitelecom_lang_v1';
const CART_STORAGE_KEY = 'asfitelecom_cart_v1';

export const App: React.FC = () => {
  const [lang, setLang] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      return saved === 'bn' ? 'bn' : 'en';
    } catch {
      return 'en';
    }
  });

  const [view, setView] = useState<AppView>('storefront');
  const [cartOpen, setCartOpen] = useState(false);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [products, setProducts] = useState<Product[]>(
    STARTER_PRODUCTS.map((p) => ({ ...p, isPreviewOnly: true }))
  );
  const [services, setServices] = useState<RepairService[]>(
    STARTER_SERVICES.map((s) => ({ ...s, isPreviewOnly: true }))
  );
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  const [myOrders, setMyOrders] = useState<Order[]>([]);
  const [myRepairs, setMyRepairs] = useState<RepairTicket[]>([]);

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
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const [prodSnap, srvSnap] = await Promise.all([
        getDocs(query(collection(db, 'products'), limit(100))),
        getDocs(query(collection(db, 'services'), limit(100))),
      ]);

      if (!prodSnap.empty) {
        setProducts(
          prodSnap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Product, 'id'>),
            isPreviewOnly: false,
          }))
        );
      } else {
        setProducts(STARTER_PRODUCTS.map((p) => ({ ...p, isPreviewOnly: true })));
      }

      if (!srvSnap.empty) {
        setServices(
          srvSnap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<RepairService, 'id'>),
            isPreviewOnly: false,
          }))
        );
      } else {
        setServices(STARTER_SERVICES.map((s) => ({ ...s, isPreviewOnly: true })));
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'products/services');
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const loadCustomerHistory = useCallback(async () => {
    if (!authReady || !user || !user.emailVerified) {
      setMyOrders([]);
      setMyRepairs([]);
      return;
    }
    try {
      const [ordSnap, repSnap] = await Promise.all([
        getDocs(
          query(collection(db, 'orders'), where('customerUid', '==', user.uid), limit(50))
        ),
        getDocs(
          query(collection(db, 'repairs'), where('customerUid', '==', user.uid), limit(50))
        ),
      ]);
      setMyOrders(ordSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) })));
      setMyRepairs(
        repSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RepairTicket, 'id'>) }))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'orders/repairs');
    }
  }, [authReady, user]);

  useEffect(() => {
    void loadCustomerHistory();
  }, [loadCustomerHistory]);

  const handleNavigateView = (nextView: AppView, anchor?: string) => {
    setView(nextView);
    if (nextView === 'storefront' && anchor) {
      window.setTimeout(() => {
        const el = document.getElementById(anchor);
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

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

  const cartCount = cart.reduce((sum, entry) => sum + entry.qty, 0);

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900">
        <Navbar
          lang={lang}
          view={view}
          cartCount={cartCount}
          onNavigateView={handleNavigateView}
          onOpenCart={() => setCartOpen(true)}
        />

        {view === 'storefront' ? (
          <StorefrontView
            lang={lang}
            onToggleLang={handleToggleLang}
            user={user}
            products={products}
            services={services}
            myOrders={myOrders}
            myRepairs={myRepairs}
            loadingCatalog={loadingCatalog}
            onAddToCart={handleAddToCart}
            onRefreshCustomerHistory={() => void loadCustomerHistory()}
            onOpenOwner={() => handleNavigateView('owner')}
          />
        ) : (
          <OwnerDashboard
            lang={lang}
            onToggleLang={handleToggleLang}
            authReady={authReady}
            user={user}
            products={products}
            services={services}
            onRefreshCatalog={() => void loadCatalog()}
            onNavigateView={(next) => handleNavigateView(next)}
          />
        )}

        <CartDrawer
          open={cartOpen}
          lang={lang}
          user={user}
          cart={cart}
          onClose={() => setCartOpen(false)}
          onUpdateQty={handleUpdateQty}
          onRemoveItem={handleRemoveCartItem}
          onClearCart={() => setCart([])}
          onOrderCreated={() => void loadCustomerHistory()}
        />
      </div>
    </ErrorBoundary>
  );
};
