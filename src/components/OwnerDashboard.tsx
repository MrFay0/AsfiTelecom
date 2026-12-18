import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  LayoutDashboard,
  ShoppingCart,
  Users,
  Receipt,
  Package,
  ShieldCheck,
  LogIn,
  LogOut,
  Database,
} from 'lucide-react';
import {
  BOOTSTRAPPED_OWNER_EMAIL,
  db,
  handleFirestoreError,
  logoutUser,
  OperationType,
  signInWithGoogle,
} from '../firebase';
import { PAYMENT_METHOD_LABELS, SHOP_INFO, TRANSACTION_TYPE_LABELS, t } from '../i18n/translations';
import { STARTER_PRODUCTS, STARTER_SERVICES } from '../data/catalogAssets';
import {
  formatBDT,
  todayIsoDate,
  type AppView,
  type CustomerDue,
  type Language,
  type Order,
  type OwnerTab,
  type Product,
  type RepairService,
  type RepairTicket,
  type Transaction,
} from '../types';
import { SalesPosTab } from './owner/SalesPosTab';
import { DuesTab } from './owner/DuesTab';
import { ExpensesTab } from './owner/ExpensesTab';
import { CatalogOrdersTab } from './owner/CatalogOrdersTab';

interface OwnerDashboardProps {
  lang: Language;
  onToggleLang: (lang: Language) => void;
  authReady: boolean;
  user: User | null;
  products: Product[];
  services: RepairService[];
  onRefreshCatalog: () => void;
  onNavigateView: (view: AppView) => void;
}

export const OwnerDashboard: React.FC<OwnerDashboardProps> = ({
  lang,
  onToggleLang,
  authReady,
  user,
  products,
  services,
  onRefreshCatalog,
  onNavigateView,
}) => {
  const copy = t(lang);
  const [activeTab, setActiveTab] = useState<OwnerTab>('overview');
  const [checkingAdmin, setCheckingAdmin] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [dues, setDues] = useState<CustomerDue[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [repairs, setRepairs] = useState<RepairTicket[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [dateRange, setDateRange] = useState<'today' | 'month' | 'all'>('all');
  const [seeding, setSeeding] = useState(false);

  // Verify admin access
  useEffect(() => {
    let active = true;
    const verifyRole = async () => {
      if (!authReady) return;
      if (!user || !user.emailVerified) {
        if (active) {
          setIsAdmin(false);
          setCheckingAdmin(false);
        }
        return;
      }

      if (user.email === BOOTSTRAPPED_OWNER_EMAIL) {
        if (active) {
          setIsAdmin(true);
          setCheckingAdmin(false);
        }
        return;
      }

      try {
        const adminSnap = await getDoc(doc(db, 'admins', user.uid));
        if (active) {
          setIsAdmin(adminSnap.exists());
          setCheckingAdmin(false);
        }
      } catch {
        if (active) {
          setIsAdmin(false);
          setCheckingAdmin(false);
        }
      }
    };
    void verifyRole();
    return () => {
      active = false;
    };
  }, [authReady, user]);

  const loadOwnerData = useCallback(async () => {
    if (!authReady || !user || !isAdmin) return;
    setLoadingData(true);
    try {
      const [txSnap, dueSnap, ordSnap, repSnap] = await Promise.all([
        getDocs(query(collection(db, 'transactions'), orderBy('createdAt', 'desc'), limit(150))),
        getDocs(query(collection(db, 'dues'), orderBy('updatedAt', 'desc'), limit(150))),
        getDocs(query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(100))),
        getDocs(query(collection(db, 'repairs'), orderBy('createdAt', 'desc'), limit(100))),
      ]);

      setTransactions(
        txSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Transaction, 'id'>) }))
      );
      setDues(dueSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CustomerDue, 'id'>) })));
      setOrders(ordSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) })));
      setRepairs(
        repSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RepairTicket, 'id'>) }))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'owner_collections');
    } finally {
      setLoadingData(false);
    }
  }, [authReady, user, isAdmin]);

  useEffect(() => {
    if (isAdmin) {
      void loadOwnerData();
    }
  }, [isAdmin, loadOwnerData]);

  const handleRefreshAll = () => {
    void loadOwnerData();
    onRefreshCatalog();
  };

  const handleDeleteTransaction = async (txId: string) => {
    try {
      await deleteDoc(doc(db, 'transactions', txId));
      void loadOwnerData();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `transactions/${txId}`);
    }
  };

  const hasEmptyCatalog = useMemo(
    () =>
      products.every((p) => p.isPreviewOnly) ||
      services.every((s) => s.isPreviewOnly),
    [products, services]
  );

  const handleSeedStarterCatalog = async () => {
    setSeeding(true);
    try {
      const batch = writeBatch(db);
      if (products.every((p) => p.isPreviewOnly)) {
        for (const item of STARTER_PRODUCTS) {
          const { id, ...rest } = item;
          batch.set(doc(db, 'products', id), {
            ...rest,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      if (services.every((s) => s.isPreviewOnly)) {
        for (const srv of STARTER_SERVICES) {
          const { id, ...rest } = srv;
          batch.set(doc(db, 'services', id), {
            ...rest,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      onRefreshCatalog();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'products/services');
    } finally {
      setSeeding(false);
    }
  };

  const todayStr = todayIsoDate();
  const currentMonthPrefix = todayStr.slice(0, 7);

  const scopedTransactions = useMemo(() => {
    if (dateRange === 'today') {
      return transactions.filter((tx) => tx.occurredAt === todayStr);
    }
    if (dateRange === 'month') {
      return transactions.filter((tx) => tx.occurredAt.startsWith(currentMonthPrefix));
    }
    return transactions;
  }, [transactions, dateRange, todayStr, currentMonthPrefix]);

  const metrics = useMemo(() => {
    const todaySales = transactions
      .filter((tx) => tx.occurredAt === todayStr && tx.type !== 'expense')
      .reduce((sum, tx) => sum + tx.amount, 0);

    const totalIncome = scopedTransactions
      .filter((tx) => tx.type !== 'expense')
      .reduce((sum, tx) => sum + tx.amount, 0);

    const totalExpenses = scopedTransactions
      .filter((tx) => tx.type === 'expense')
      .reduce((sum, tx) => sum + tx.amount, 0);

    const netProfit = totalIncome - totalExpenses;
    const totalDue = dues.reduce((sum, d) => sum + (d.dueAmount || 0), 0);

    const cashIncome = scopedTransactions
      .filter((tx) => tx.type !== 'expense' && tx.paymentMethod === 'cash')
      .reduce((sum, tx) => sum + tx.amount, 0);
    const bkashIncome = scopedTransactions
      .filter((tx) => tx.type !== 'expense' && tx.paymentMethod === 'bkash')
      .reduce((sum, tx) => sum + tx.amount, 0);
    const nagadIncome = scopedTransactions
      .filter((tx) => tx.type !== 'expense' && tx.paymentMethod === 'nagad')
      .reduce((sum, tx) => sum + tx.amount, 0);

    return {
      todaySales,
      totalIncome,
      totalExpenses,
      netProfit,
      totalDue,
      cashIncome,
      bkashIncome,
      nagadIncome,
    };
  }, [transactions, scopedTransactions, dues, todayStr]);

  if (!authReady || checkingAdmin) {
    return (
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <div className="text-sm text-slate-600">
          {lang === 'bn' ? 'অ্যাকাউন্ট যাচাই করা হচ্ছে...' : 'Verifying shop owner access...'}
        </div>
      </div>
    );
  }

  if (!user || !isAdmin) {
    return (
      <div className="min-h-[75vh] bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 space-y-5 text-center">
          <div className="w-12 h-12 rounded-xl bg-[#0B1F3A] text-[#EAB308] flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-[#0B1F3A]">{copy.ownerGateTitle}</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              {user && !isAdmin ? copy.ownerUnauthorized : copy.ownerGateDesc}
            </p>
            {user && (
              <p className="text-xs font-mono-num text-slate-500 pt-1">
                {user.email}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#EAB308] text-[#0B1F3A] text-sm font-bold rounded-lg hover:bg-[#CA8A04] transition-colors cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>{user ? (lang === 'bn' ? 'অন্য অ্যাকাউন্টে লগইন' : 'Switch Google Account') : copy.signIn}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateView('storefront')}
              className="w-full py-2.5 px-4 border border-slate-300 text-slate-700 text-sm font-semibold rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              {copy.backToShop}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const navItems: { id: OwnerTab; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: copy.tabOverview, icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'sales', label: copy.tabSales, icon: <ShoppingCart className="w-4 h-4" /> },
    { id: 'dues', label: copy.tabDues, icon: <Users className="w-4 h-4" /> },
    { id: 'expenses', label: copy.tabExpenses, icon: <Receipt className="w-4 h-4" /> },
    { id: 'catalog', label: copy.tabCatalog, icon: <Package className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#F8FAFC] flex flex-col lg:flex-row">
      {/* Sidebar (240px on desktop) */}
      <aside className="lg:w-60 bg-[#0B1F3A] text-white shrink-0 flex flex-col justify-between border-r border-[#132B4D]">
        <div className="p-4 space-y-6">
          <div className="px-2 pt-1">
            <p className="text-xs text-[#EAB308] font-medium">
              {lang === 'bn' ? SHOP_INFO.nameBn : SHOP_INFO.nameEn}
            </p>
            <h1 className="text-base font-bold text-white mt-0.5">{copy.ownerTitle}</h1>
          </div>

          <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === item.id
                    ? 'bg-[#EAB308] text-[#0B1F3A] font-bold'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="p-4 border-t border-white/10 space-y-3 hidden lg:block">
          <div className="flex items-center gap-1 p-1 bg-[#132B4D] rounded-lg">
            <button
              type="button"
              onClick={() => onToggleLang('bn')}
              className={`flex-1 py-1 text-xs font-semibold rounded cursor-pointer ${
                lang === 'bn' ? 'bg-[#EAB308] text-[#0B1F3A]' : 'text-slate-300'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => onToggleLang('en')}
              className={`flex-1 py-1 text-xs font-semibold rounded cursor-pointer ${
                lang === 'en' ? 'bg-[#EAB308] text-[#0B1F3A]' : 'text-slate-300'
              }`}
            >
              EN
            </button>
          </div>
          <div className="text-xs text-slate-400 truncate">{user.email}</div>
          <button
            type="button"
            onClick={() => void logoutUser()}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold text-slate-200 border border-white/15 rounded-lg hover:bg-white/10 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{copy.signOut}</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full space-y-6">
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="text-xl font-bold text-[#0B1F3A]">{copy.tabOverview}</h2>

              <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg">
                {([
                  { id: 'today', label: copy.todayOnly },
                  { id: 'month', label: copy.thisMonth },
                  { id: 'all', label: copy.allDates },
                ] as const).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setDateRange(r.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      dateRange === r.id
                        ? 'bg-[#0B1F3A] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            {hasEmptyCatalog && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-bold text-[#0B1F3A]">{copy.seedStarterCatalog}</p>
                  <p className="text-xs text-slate-600 max-w-2xl">{copy.seedStarterDesc}</p>
                </div>
                <button
                  type="button"
                  disabled={seeding}
                  onClick={() => void handleSeedStarterCatalog()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#EAB308] text-[#0B1F3A] text-xs font-bold rounded-lg hover:bg-[#CA8A04] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Database className="w-4 h-4" />
                  <span>{seeding ? '...' : copy.seedStarterCatalog}</span>
                </button>
              </div>
            )}

            {/* 5 KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
                <p className="text-xs font-medium text-slate-500">{copy.kpiTodaySales}</p>
                <p className="text-2xl font-bold font-mono-num text-[#0B1F3A]">
                  {formatBDT(metrics.todaySales)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
                <p className="text-xs font-medium text-slate-500">{copy.kpiTotalIncome}</p>
                <p className="text-2xl font-bold font-mono-num text-emerald-700">
                  {formatBDT(metrics.totalIncome)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
                <p className="text-xs font-medium text-slate-500">{copy.kpiTotalExpenses}</p>
                <p className="text-2xl font-bold font-mono-num text-red-600">
                  {formatBDT(metrics.totalExpenses)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
                <p className="text-xs font-medium text-slate-500">{copy.kpiNetProfit}</p>
                <p
                  className={`text-2xl font-bold font-mono-num ${
                    metrics.netProfit >= 0 ? 'text-[#0B1F3A]' : 'text-red-600'
                  }`}
                >
                  {formatBDT(metrics.netProfit)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
                <p className="text-xs font-medium text-slate-500">{copy.kpiTotalDue}</p>
                <p className="text-2xl font-bold font-mono-num text-amber-700">
                  {formatBDT(metrics.totalDue)}
                </p>
              </div>
            </div>

            {/* Channel Breakdown */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
              <div className="pt-2 sm:pt-0 sm:pr-4">
                <p className="text-xs text-slate-500">{PAYMENT_METHOD_LABELS.cash[lang]}</p>
                <p className="text-lg font-bold font-mono-num text-[#0B1F3A] mt-0.5">
                  {formatBDT(metrics.cashIncome)}
                </p>
              </div>
              <div className="pt-3 sm:pt-0 sm:px-4">
                <p className="text-xs text-slate-500">{PAYMENT_METHOD_LABELS.bkash[lang]}</p>
                <p className="text-lg font-bold font-mono-num text-[#0B1F3A] mt-0.5">
                  {formatBDT(metrics.bkashIncome)}
                </p>
              </div>
              <div className="pt-3 sm:pt-0 sm:pl-4">
                <p className="text-xs text-slate-500">{PAYMENT_METHOD_LABELS.nagad[lang]}</p>
                <p className="text-lg font-bold font-mono-num text-[#0B1F3A] mt-0.5">
                  {formatBDT(metrics.nagadIncome)}
                </p>
              </div>
            </div>

            {/* Recent Combined Ledger */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-base font-bold text-[#0B1F3A]">{copy.recentTransactions}</h3>
                {loadingData && (
                  <span className="text-xs text-slate-500">
                    {lang === 'bn' ? 'লোড হচ্ছে...' : 'Loading...'}
                  </span>
                )}
              </div>

              {scopedTransactions.length === 0 ? (
                <div className="p-8 text-center space-y-3">
                  <p className="text-sm text-slate-500">
                    {lang === 'bn'
                      ? 'এই সময়ের কোনো লেনদেন পাওয়া যায়নি।'
                      : 'No transactions recorded in this period yet.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('sales')}
                    className="px-4 py-2 bg-[#0B1F3A] text-white text-xs font-semibold rounded-lg cursor-pointer"
                  >
                    {copy.recordSaleTitle}
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">{copy.date}</th>
                        <th className="py-3 px-4">{lang === 'bn' ? 'ধরন' : 'Type'}</th>
                        <th className="py-3 px-4">{copy.itemTitle}</th>
                        <th className="py-3 px-4">{copy.paymentMethod}</th>
                        <th className="py-3 px-4 text-right">{copy.unitPrice}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {scopedTransactions.slice(0, 25).map((tx) => {
                        const isExp = tx.type === 'expense';
                        return (
                          <tr key={tx.id} className="hover:bg-slate-50">
                            <td className="py-3 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                              {tx.occurredAt}
                            </td>
                            <td className="py-3 px-4 text-xs font-semibold text-slate-700">
                              {lang === 'bn'
                                ? TRANSACTION_TYPE_LABELS[tx.type].bn
                                : TRANSACTION_TYPE_LABELS[tx.type].en}
                            </td>
                            <td className="py-3 px-4 text-slate-900 font-medium">{tx.title}</td>
                            <td className="py-3 px-4 text-xs text-slate-600">
                              {lang === 'bn'
                                ? PAYMENT_METHOD_LABELS[tx.paymentMethod].bn
                                : PAYMENT_METHOD_LABELS[tx.paymentMethod].en}
                            </td>
                            <td
                              className={`py-3 px-4 text-right font-mono-num font-bold whitespace-nowrap ${
                                isExp ? 'text-red-600' : 'text-emerald-700'
                              }`}
                            >
                              {isExp ? '-' : '+'}
                              {formatBDT(tx.amount)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'sales' && (
          <SalesPosTab
            lang={lang}
            products={products}
            transactions={transactions}
            onChanged={handleRefreshAll}
            onDeleteTransaction={(txId) => void handleDeleteTransaction(txId)}
          />
        )}

        {activeTab === 'dues' && (
          <DuesTab lang={lang} dues={dues} onChanged={handleRefreshAll} />
        )}

        {activeTab === 'expenses' && (
          <ExpensesTab
            lang={lang}
            transactions={transactions}
            onChanged={handleRefreshAll}
            onDeleteTransaction={(txId) => void handleDeleteTransaction(txId)}
          />
        )}

        {activeTab === 'catalog' && (
          <CatalogOrdersTab
            lang={lang}
            products={products}
            services={services}
            orders={orders}
            repairs={repairs}
            onChanged={handleRefreshAll}
          />
        )}
      </main>
    </div>
  );
};
