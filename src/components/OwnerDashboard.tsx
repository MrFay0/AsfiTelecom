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
  Download,
  AlertTriangle,
  ArrowRight,
  Smartphone,
  Calculator,
  UserCheck,
  Flame,
  Barcode,
  Eye,
  EyeOff,
  Lock,
  MoreHorizontal,
  X,
  CheckCircle2,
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
import {
  buildStarterCoupons,
  buildStarterDeals,
  STARTER_BANNERS,
  STARTER_PRODUCTS,
  STARTER_SERVICES,
} from '../data/catalogAssets';
import {
  clampPositiveNumber,
  formatBDT,
  todayIsoDate,
  type AppView,
  type CashClosing,
  type Coupon,
  type CustomerDue,
  type Deal,
  type Language,
  type Order,
  type OwnerTab,
  type Product,
  type ProductCost,
  type PromoBanner,
  type Recharge,
  type RepairService,
  type RepairTicket,
  type RestockBatch,
  type SaleProfitLog,
  type StaffInvite,
  type Transaction,
} from '../types';
import { SalesPosTab } from './owner/SalesPosTab';
import { DuesTab } from './owner/DuesTab';
import { ExpensesTab } from './owner/ExpensesTab';
import { CatalogOrdersTab } from './owner/CatalogOrdersTab';
import { RestockStickersTab } from './owner/RestockStickersTab';
import { FlexiloadTab } from './owner/FlexiloadTab';
import { CashClosingTab } from './owner/CashClosingTab';
import { StaffAccessTab } from './owner/StaffAccessTab';
import { OffersDealsTab } from './owner/OffersDealsTab';

const HIDE_PROFIT_STORAGE_KEY = 'asfi_owner_hide_profit_v1';

interface OwnerDashboardProps {
  lang: Language;
  onToggleLang: (lang: Language) => void;
  authReady: boolean;
  user: User | null;
  products: Product[];
  services: RepairService[];
  deals: Deal[];
  banners: PromoBanner[];
  coupons: Coupon[];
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
  deals,
  banners,
  coupons,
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
  const [recharges, setRecharges] = useState<Recharge[]>([]);
  const [cashClosings, setCashClosings] = useState<CashClosing[]>([]);
  const [restockBatches, setRestockBatches] = useState<RestockBatch[]>([]);
  const [staffInvites, setStaffInvites] = useState<StaffInvite[]>([]);
  const [productCosts, setProductCosts] = useState<ProductCost[]>([]);
  const [saleProfitLogs, setSaleProfitLogs] = useState<SaleProfitLog[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [dateRange, setDateRange] = useState<'today' | 'month' | 'all'>('all');
  const [seeding, setSeeding] = useState(false);
  const [migratingCosts, setMigratingCosts] = useState(false);
  const [settlingLogs, setSettlingLogs] = useState(false);
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [hideProfit, setHideProfit] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(HIDE_PROFIT_STORAGE_KEY);
      return saved === '0' ? false : true;
    } catch {
      return true;
    }
  });

  const handleToggleHideProfit = useCallback(() => {
    setHideProfit((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(HIDE_PROFIT_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!moreSheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreSheetOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moreSheetOpen]);

  const isBootstrappedOwner = Boolean(
    user?.emailVerified && user?.email === BOOTSTRAPPED_OWNER_EMAIL
  );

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
        const lowerEmail = (user.email || '').trim().toLowerCase();
        const [adminSnap, staffSnap] = await Promise.all([
          getDoc(doc(db, 'admins', user.uid)),
          lowerEmail ? getDoc(doc(db, 'staffInvites', lowerEmail)) : Promise.resolve(null),
        ]);
        const isInvitedActive = Boolean(
          staffSnap && staffSnap.exists() && staffSnap.data()?.active === true
        );
        if (active) {
          setIsAdmin(adminSnap.exists() || isInvitedActive);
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
      const [
        txSnap,
        dueSnap,
        ordSnap,
        repSnap,
        recSnap,
        closeSnap,
        restockSnap,
        staffSnap,
        costsSnap,
        profitSnap,
      ] = await Promise.all([
        getDocs(query(collection(db, 'transactions'), orderBy('createdAt', 'desc'), limit(150))),
        getDocs(query(collection(db, 'dues'), orderBy('updatedAt', 'desc'), limit(150))),
        getDocs(query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(100))),
        getDocs(query(collection(db, 'repairs'), orderBy('createdAt', 'desc'), limit(100))),
        getDocs(query(collection(db, 'recharges'), orderBy('createdAt', 'desc'), limit(150))),
        getDocs(query(collection(db, 'cashClosings'), orderBy('createdAt', 'desc'), limit(60))),
        getDocs(query(collection(db, 'restockBatches'), orderBy('createdAt', 'desc'), limit(50))),
        isBootstrappedOwner
          ? getDocs(query(collection(db, 'staffInvites'), orderBy('createdAt', 'desc'), limit(50)))
          : Promise.resolve(null),
        isBootstrappedOwner
          ? getDocs(query(collection(db, 'productCosts'), limit(200)))
          : Promise.resolve(null),
        isBootstrappedOwner
          ? getDocs(query(collection(db, 'saleProfitLogs'), orderBy('createdAt', 'desc'), limit(150)))
          : Promise.resolve(null),
      ]);

      setTransactions(
        txSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Transaction, 'id'>) }))
      );
      setDues(dueSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CustomerDue, 'id'>) })));
      setOrders(ordSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) })));
      setRepairs(
        repSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RepairTicket, 'id'>) }))
      );
      setRecharges(
        recSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Recharge, 'id'>) }))
      );
      setCashClosings(
        closeSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CashClosing, 'id'>) }))
      );
      setRestockBatches(
        restockSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RestockBatch, 'id'>) }))
      );
      if (staffSnap) {
        setStaffInvites(
          staffSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StaffInvite, 'id'>) }))
        );
      } else {
        setStaffInvites([]);
      }
      if (costsSnap) {
        setProductCosts(
          costsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProductCost, 'id'>) }))
        );
      } else {
        setProductCosts([]);
      }
      if (profitSnap) {
        setSaleProfitLogs(
          profitSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SaleProfitLog, 'id'>) }))
        );
      } else {
        setSaleProfitLogs([]);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'owner_collections');
    } finally {
      setLoadingData(false);
    }
  }, [authReady, user, isAdmin, isBootstrappedOwner]);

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
    () => products.every((p) => p.isPreviewOnly) || services.every((s) => s.isPreviewOnly),
    [products, services]
  );

  const handleSeedStarterCatalog = async () => {
    setSeeding(true);
    try {
      const batch = writeBatch(db);
      if (products.every((p) => p.isPreviewOnly)) {
        for (const item of STARTER_PRODUCTS) {
          const { id, costPrice, ...rest } = item;
          batch.set(doc(db, 'products', id), {
            ...rest,
            costPrice: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          if (isBootstrappedOwner) {
            batch.set(doc(db, 'productCosts', id), {
              productId: id,
              costPrice: clampPositiveNumber(costPrice),
              lastUpdatedByEmail: user?.email || BOOTSTRAPPED_OWNER_EMAIL,
              updatedAt: serverTimestamp(),
            });
          }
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
      if (deals.every((d) => d.isPreviewOnly)) {
        for (const deal of buildStarterDeals()) {
          const { id, ...rest } = deal;
          batch.set(doc(db, 'deals', id), {
            ...rest,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      if (banners.every((b) => b.isPreviewOnly)) {
        for (const banner of STARTER_BANNERS) {
          const { id, ...rest } = banner;
          batch.set(doc(db, 'banners', id), {
            ...rest,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      if (coupons.every((c) => c.isPreviewOnly)) {
        for (const coupon of buildStarterCoupons()) {
          const { id, ...rest } = coupon;
          batch.set(doc(db, 'coupons', id), {
            ...rest,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      onRefreshCatalog();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'products/services/promos');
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

  // Last 7 days cashflow chart data
  const sevenDaySeries = useMemo(() => {
    const days: { date: string; label: string; income: number; expense: number }[] = [];
    for (let i = 6; i >= 0; i -= 1) {
      const dt = new Date();
      dt.setDate(dt.getDate() - i);
      const y = dt.getFullYear();
      const m = String(dt.getMonth() + 1).padStart(2, '0');
      const d = String(dt.getDate()).padStart(2, '0');
      const iso = `${y}-${m}-${d}`;
      const income = transactions
        .filter((tx) => tx.occurredAt === iso && tx.type !== 'expense')
        .reduce((sum, tx) => sum + tx.amount, 0);
      const expense = transactions
        .filter((tx) => tx.occurredAt === iso && tx.type === 'expense')
        .reduce((sum, tx) => sum + tx.amount, 0);
      days.push({
        date: iso,
        label: `${m}/${d}`,
        income,
        expense,
      });
    }
    const maxVal = Math.max(100, ...days.map((d) => Math.max(d.income, d.expense)));
    return { days, maxVal };
  }, [transactions]);

  const lowStockCount = useMemo(
    () => products.filter((p) => !p.isPreviewOnly && p.stock <= 5).length,
    [products]
  );
  const pendingOrdersCount = useMemo(
    () => orders.filter((o) => o.status === 'pending' || o.status === 'confirmed').length,
    [orders]
  );
  const activeRepairsCount = useMemo(
    () => repairs.filter((r) => r.status !== 'completed' && r.status !== 'cancelled').length,
    [repairs]
  );

  const productCostsMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const row of productCosts) {
      map[row.productId || row.id] = clampPositiveNumber(row.costPrice);
    }
    return map;
  }, [productCosts]);

  const legacyCostProducts = useMemo(() => {
    if (!isBootstrappedOwner) return [];
    return products.filter((p) => !p.isPreviewOnly && p.costPrice > 0);
  }, [isBootstrappedOwner, products]);

  const handleMigrateLegacyCosts = async () => {
    if (!isBootstrappedOwner || legacyCostProducts.length === 0) return;
    setMigratingCosts(true);
    try {
      const ownerEmail = user?.email || BOOTSTRAPPED_OWNER_EMAIL;
      const chunkSize = 150;
      for (let i = 0; i < legacyCostProducts.length; i += chunkSize) {
        const chunk = legacyCostProducts.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        for (const prod of chunk) {
          const preservedCost =
            productCostsMap[prod.id] !== undefined && productCostsMap[prod.id] > 0
              ? productCostsMap[prod.id]
              : clampPositiveNumber(prod.costPrice);
          batch.set(doc(db, 'productCosts', prod.id), {
            productId: prod.id,
            costPrice: preservedCost,
            lastUpdatedByEmail: ownerEmail,
            updatedAt: serverTimestamp(),
          });
          batch.update(doc(db, 'products', prod.id), {
            costPrice: 0,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      handleRefreshAll();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'productCosts/products');
    } finally {
      setMigratingCosts(false);
    }
  };

  const scopedProfitLogs = useMemo(() => {
    if (!isBootstrappedOwner) return [];
    if (dateRange === 'today') {
      return saleProfitLogs.filter((log) => log.occurredAt === todayStr);
    }
    if (dateRange === 'month') {
      return saleProfitLogs.filter((log) => log.occurredAt.startsWith(currentMonthPrefix));
    }
    return saleProfitLogs;
  }, [isBootstrappedOwner, saleProfitLogs, dateRange, todayStr, currentMonthPrefix]);

  const ownerProfitStats = useMemo(() => {
    let grossSales = 0;
    let cogs = 0;
    let unsettledLogs = 0;

    for (const log of scopedProfitLogs) {
      grossSales += clampPositiveNumber(log.totalSellAmount);
      if (!log.hasCostSnapshot) unsettledLogs += 1;
      for (const item of log.items || []) {
        const resolvedUnitCost =
          item.unitCostSnapshot >= 0
            ? clampPositiveNumber(item.unitCostSnapshot)
            : clampPositiveNumber(productCostsMap[item.productId] ?? 0);
        cogs += resolvedUnitCost * Math.max(0, item.qty);
      }
    }

    const grossProfit = grossSales - cogs;
    const netProfitAfterCogs = grossProfit - metrics.totalExpenses;
    const totalUnsettledAll = saleProfitLogs.filter((l) => !l.hasCostSnapshot).length;

    return {
      grossSales,
      cogs,
      grossProfit,
      netProfitAfterCogs,
      unsettledLogs,
      totalUnsettledAll,
    };
  }, [scopedProfitLogs, saleProfitLogs, productCostsMap, metrics.totalExpenses]);

  const handleSettleStaffProfitLogs = async () => {
    if (!isBootstrappedOwner) return;
    const unsettled = saleProfitLogs.filter((log) => !log.hasCostSnapshot);
    if (unsettled.length === 0) return;
    setSettlingLogs(true);
    try {
      const chunkSize = 200;
      for (let i = 0; i < unsettled.length; i += chunkSize) {
        const chunk = unsettled.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        for (const log of chunk) {
          let totalCost = 0;
          const nextItems = (log.items || []).map((item) => {
            const unitCost =
              item.unitCostSnapshot >= 0
                ? clampPositiveNumber(item.unitCostSnapshot)
                : clampPositiveNumber(productCostsMap[item.productId] ?? 0);
            totalCost += unitCost * Math.max(0, item.qty);
            return {
              productId: item.productId,
              sku: item.sku,
              name: item.name,
              qty: item.qty,
              unitSellPrice: item.unitSellPrice,
              unitCostSnapshot: unitCost,
            };
          });
          batch.update(doc(db, 'saleProfitLogs', log.id), {
            items: nextItems,
            hasCostSnapshot: true,
            totalCostAmount: clampPositiveNumber(totalCost),
          });
        }
        await batch.commit();
      }
      void loadOwnerData();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'saleProfitLogs');
    } finally {
      setSettlingLogs(false);
    }
  };

  const handleExportProfitCsv = () => {
    if (!isBootstrappedOwner || scopedProfitLogs.length === 0) return;
    const header = [
      'Date',
      'RecordedBy',
      'Items',
      'SoldAmount',
      'CostAmount',
      'Profit',
      'CostStatus',
    ];
    const escapeCell = (val: string | number) => {
      const s = String(val ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };
    const rows = scopedProfitLogs.map((log) => {
      const computedCost = (log.items || []).reduce((sum, item) => {
        const c =
          item.unitCostSnapshot >= 0
            ? clampPositiveNumber(item.unitCostSnapshot)
            : clampPositiveNumber(productCostsMap[item.productId] ?? 0);
        return sum + c * Math.max(0, item.qty);
      }, 0);
      const profit = log.totalSellAmount - computedCost;
      const summary = (log.items || []).map((it) => `${it.name} x${it.qty}`).join('; ');
      return [
        log.occurredAt,
        log.recordedByRole,
        summary,
        log.totalSellAmount,
        computedCost,
        profit,
        log.hasCostSnapshot ? 'settled' : 'estimated',
      ];
    });
    const csv = [header, ...rows].map((row) => row.map(escapeCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `asfitelecom-owner-profit-${dateRange}-${todayStr}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    const header = ['Date', 'Type', 'Category', 'Title', 'Customer', 'Phone', 'PaymentMethod', 'Amount'];
    const escapeCell = (val: string | number) => {
      const s = String(val ?? '');
      return `"${s.replace(/"/g, '""')}"`;
    };
    const rows = scopedTransactions.map((tx) => [
      tx.occurredAt,
      tx.type,
      tx.category,
      tx.title,
      tx.customerName,
      tx.phone,
      tx.paymentMethod,
      tx.type === 'expense' ? -tx.amount : tx.amount,
    ]);
    const csv = [header, ...rows].map((row) => row.map(escapeCell).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `asfitelecom-ledger-${dateRange}-${todayStr}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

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
        <div className="animate-modal-in max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 space-y-5 text-center shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-[#0B1F3A] text-[#EAB308] flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-[#0B1F3A]">{copy.ownerGateTitle}</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              {user && !isAdmin ? copy.ownerUnauthorized : copy.ownerGateDesc}
            </p>
            {user && <p className="text-xs font-mono-num text-slate-500 pt-1">{user.email}</p>}
          </div>

          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="btn-tactile w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#EAB308] text-[#0B1F3A] text-sm font-bold rounded-lg hover:bg-[#CA8A04] cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>
                {user
                  ? lang === 'bn'
                    ? 'অন্য অ্যাকাউন্টে লগইন'
                    : 'Switch Google Account'
                  : copy.signIn}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateView('storefront')}
              className="btn-tactile w-full py-2.5 px-4 border border-slate-300 text-slate-700 text-sm font-semibold rounded-lg hover:bg-slate-50 cursor-pointer"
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
    { id: 'flexiload', label: copy.tabFlexiload, icon: <Smartphone className="w-4 h-4" /> },
    { id: 'closing', label: copy.tabClosing, icon: <Calculator className="w-4 h-4" /> },
    { id: 'catalog', label: copy.tabCatalog, icon: <Package className="w-4 h-4" /> },
    { id: 'restock', label: copy.tabRestock, icon: <Barcode className="w-4 h-4" /> },
    { id: 'offers', label: copy.tabOffers, icon: <Flame className="w-4 h-4" /> },
    ...(isBootstrappedOwner
      ? [{ id: 'staff' as OwnerTab, label: copy.tabStaff, icon: <UserCheck className="w-4 h-4" /> }]
      : []),
  ];

  const primaryMobileTabs: { id: OwnerTab; label: string; icon: React.ReactNode }[] = [
    { id: 'sales', label: lang === 'bn' ? 'POS' : 'POS', icon: <ShoppingCart className="w-5 h-5" /> },
    {
      id: 'overview',
      label: lang === 'bn' ? 'ওভারভিউ' : 'Overview',
      icon: <LayoutDashboard className="w-5 h-5" />,
    },
    {
      id: 'restock',
      label: lang === 'bn' ? 'রিস্টক' : 'Restock',
      icon: <Barcode className="w-5 h-5" />,
    },
    { id: 'dues', label: lang === 'bn' ? 'বাকি' : 'Dues', icon: <Users className="w-5 h-5" /> },
  ];

  const moreTabIds = new Set<OwnerTab>([
    'expenses',
    'flexiload',
    'closing',
    'catalog',
    'offers',
    'staff',
  ]);
  const moreNavItems = navItems.filter((item) => moreTabIds.has(item.id));
  const isMoreActive = moreTabIds.has(activeTab);

  const activeHoverDay = sevenDaySeries.days.find((d) => d.date === hoveredDay) || sevenDaySeries.days[6];
  const maskVal = (val: string) => (hideProfit ? '••••' : val);

  return (
    <div className="min-h-[calc(100vh-3.25rem)] lg:min-h-[calc(100vh-4rem)] bg-[#F8FAFC] flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar (240px on lg+) */}
      <aside className="hidden lg:flex lg:w-60 bg-[#0B1F3A] text-white shrink-0 flex-col justify-between border-r border-[#132B4D]">
        <div className="p-4 space-y-6">
          <div className="px-2 pt-1">
            <p className="text-xs text-[#EAB308] font-medium">
              {lang === 'bn' ? SHOP_INFO.nameBn : SHOP_INFO.nameEn}
            </p>
            <h1 className="text-base font-bold text-white mt-0.5">{copy.ownerTitle}</h1>
          </div>

          <nav className="flex flex-col gap-1">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`btn-tactile flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === item.id
                    ? 'bg-[#EAB308] text-[#0B1F3A] font-bold shadow-sm'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="p-4 border-t border-white/10 space-y-3">
          <div className="flex items-center gap-1 p-1 bg-[#132B4D] rounded-lg">
            <button
              type="button"
              onClick={() => onToggleLang('bn')}
              className={`flex-1 py-1 text-xs font-semibold rounded cursor-pointer transition-colors ${
                lang === 'bn' ? 'bg-[#EAB308] text-[#0B1F3A]' : 'text-slate-300 hover:text-white'
              }`}
            >
              বাংলা
            </button>
            <button
              type="button"
              onClick={() => onToggleLang('en')}
              className={`flex-1 py-1 text-xs font-semibold rounded cursor-pointer transition-colors ${
                lang === 'en' ? 'bg-[#EAB308] text-[#0B1F3A]' : 'text-slate-300 hover:text-white'
              }`}
            >
              EN
            </button>
          </div>
          <div className="text-xs text-slate-400 truncate">{user.email}</div>
          <button
            type="button"
            onClick={() => void logoutUser()}
            className="btn-tactile w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold text-slate-200 border border-white/15 rounded-lg hover:bg-white/10 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{copy.signOut}</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-3 sm:p-6 lg:p-8 pb-24 lg:pb-8 max-w-6xl w-full space-y-5 lg:space-y-6">
        {activeTab === 'overview' && (
          <div className="animate-enter space-y-5 lg:space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg sm:text-xl font-bold text-[#0B1F3A]">{copy.tabOverview}</h2>

              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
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
                      className={`px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        dateRange === r.id
                          ? 'bg-[#0B1F3A] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={scopedTransactions.length === 0}
                  className="btn-tactile inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-300 text-xs font-semibold text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'CSV' : 'Export CSV'}</span>
                </button>
              </div>
            </div>

            {hasEmptyCatalog && (
              <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-bold text-[#0B1F3A]">{copy.seedStarterCatalog}</p>
                  <p className="text-xs text-slate-600 max-w-2xl">{copy.seedStarterDesc}</p>
                </div>
                <button
                  type="button"
                  disabled={seeding}
                  onClick={() => void handleSeedStarterCatalog()}
                  className="btn-tactile inline-flex items-center gap-2 px-4 py-2.5 bg-[#EAB308] text-[#0B1F3A] text-xs font-bold rounded-lg hover:bg-[#CA8A04] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Database className="w-4 h-4" />
                  <span>{seeding ? '...' : copy.seedStarterCatalog}</span>
                </button>
              </div>
            )}

            {/* Owner-Only One-Time Legacy Cost Migration Banner */}
            {isBootstrappedOwner && legacyCostProducts.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Lock className="w-4 h-4 text-[#0B1F3A] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-[#0B1F3A]">
                      {lang === 'bn'
                        ? `${legacyCostProducts.length}টি পণ্যের পুরোনো ক্রয়মূল্য প্রাইভেট ভল্টে সরানো বাকি`
                        : `${legacyCostProducts.length} product(s) still store wholesale cost on the public catalog`}
                    </p>
                    <p className="text-xs text-slate-600">
                      {lang === 'bn'
                        ? 'এক ক্লিকে সেগুলো কেবল মালিকের জন্য গোপন productCosts তালিকায় সরিয়ে নিন এবং পাবলিক তালিকায় ০ সেট করুন।'
                        : 'Move them into your private owner-only vault and clear public costPrice to 0.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={migratingCosts}
                  onClick={() => void handleMigrateLegacyCosts()}
                  className="btn-tactile inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg hover:bg-[#132B4D] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#EAB308]" />
                  <span>
                    {migratingCosts
                      ? lang === 'bn'
                        ? 'সরানো হচ্ছে...'
                        : 'Moving...'
                      : lang === 'bn'
                      ? 'প্রাইভেট ভল্টে সরান'
                      : 'Move to Private Vault'}
                  </span>
                </button>
              </div>
            )}

            {/* Secret Owner-Only True Cost & Profit Panel */}
            {isBootstrappedOwner && (
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-[#0B1F3A]" />
                    <h3 className="text-sm font-bold text-[#0B1F3A]">
                      {lang === 'bn'
                        ? 'মালিকের গোপন লাভ-ক্ষতি (Owner Only)'
                        : 'Owner Private Profit'}
                    </h3>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {ownerProfitStats.totalUnsettledAll > 0 && (
                      <button
                        type="button"
                        disabled={settlingLogs}
                        onClick={() => void handleSettleStaffProfitLogs()}
                        className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 border border-slate-300 text-xs font-semibold text-[#0B1F3A] rounded-lg hover:bg-slate-200 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                        <span>
                          {settlingLogs
                            ? '...'
                            : lang === 'bn'
                            ? `${ownerProfitStats.totalUnsettledAll}টি স্টাফ বিল আপডেট`
                            : `Settle ${ownerProfitStats.totalUnsettledAll} Staff Log(s)`}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleExportProfitCsv}
                      disabled={scopedProfitLogs.length === 0}
                      className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 text-xs font-semibold text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'লাভ CSV' : 'Profit CSV'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleHideProfit}
                      className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B1F3A] text-white text-xs font-semibold rounded-lg hover:bg-[#132B4D] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {hideProfit ? (
                        <>
                          <Eye className="w-3.5 h-3.5 text-[#EAB308]" />
                          <span>{lang === 'bn' ? 'দেখুন' : 'Show'}</span>
                        </>
                      ) : (
                        <>
                          <EyeOff className="w-3.5 h-3.5 text-[#EAB308]" />
                          <span>{lang === 'bn' ? 'লুকান' : 'Hide'}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="p-4 sm:p-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
                  <div className="space-y-0.5">
                    <p className="text-[11px] font-medium text-slate-500">
                      {lang === 'bn' ? 'মোট বিক্রয় (POS)' : 'Gross Sales'}
                    </p>
                    <p className="text-lg font-bold font-mono-num text-[#0B1F3A]">
                      {maskVal(formatBDT(ownerProfitStats.grossSales))}
                    </p>
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-[11px] font-medium text-slate-500">
                      {lang === 'bn' ? 'পণ্যের ক্রয়মূল্য' : 'COGS'}
                    </p>
                    <p className="text-lg font-bold font-mono-num text-slate-700">
                      {maskVal(formatBDT(ownerProfitStats.cogs))}
                    </p>
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-[11px] font-medium text-slate-500">
                      {lang === 'bn' ? 'মোট লাভ (Gross)' : 'Gross Profit'}
                    </p>
                    <p
                      className={`text-lg font-bold font-mono-num ${
                        hideProfit || ownerProfitStats.grossProfit >= 0
                          ? 'text-emerald-700'
                          : 'text-red-600'
                      }`}
                    >
                      {maskVal(formatBDT(ownerProfitStats.grossProfit))}
                    </p>
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-[11px] font-medium text-slate-500">
                      {lang === 'bn' ? 'দোকান খরচ' : 'Expenses'}
                    </p>
                    <p className="text-lg font-bold font-mono-num text-red-600">
                      {maskVal(formatBDT(metrics.totalExpenses))}
                    </p>
                  </div>
                  <div className="space-y-0.5 col-span-2 sm:col-span-1">
                    <p className="text-[11px] font-medium text-slate-500">
                      {lang === 'bn' ? 'আসল নিট লাভ' : 'True Net Profit'}
                    </p>
                    <p
                      className={`text-lg font-bold font-mono-num ${
                        hideProfit || ownerProfitStats.netProfitAfterCogs >= 0
                          ? 'text-[#0B1F3A]'
                          : 'text-red-600'
                      }`}
                    >
                      {maskVal(formatBDT(ownerProfitStats.netProfitAfterCogs))}
                    </p>
                  </div>
                </div>

                {scopedProfitLogs.length > 0 && (
                  <div className="border-t border-slate-100 overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 text-[11px] font-semibold text-slate-600 border-b border-slate-200">
                          <th className="py-2.5 px-4">{copy.date}</th>
                          <th className="py-2.5 px-4">{lang === 'bn' ? 'পণ্য' : 'Items'}</th>
                          <th className="py-2.5 px-4 text-right">{lang === 'bn' ? 'বিক্রয়' : 'Sold'}</th>
                          <th className="py-2.5 px-4 text-right">{lang === 'bn' ? 'ক্রয়' : 'Cost'}</th>
                          <th className="py-2.5 px-4 text-right">{lang === 'bn' ? 'লাভ' : 'Profit'}</th>
                          <th className="py-2.5 px-4">{lang === 'bn' ? 'বিক্রেতা' : 'By'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {scopedProfitLogs.slice(0, 10).map((log) => {
                          const costSum = (log.items || []).reduce((sum, item) => {
                            const c =
                              item.unitCostSnapshot >= 0
                                ? clampPositiveNumber(item.unitCostSnapshot)
                                : clampPositiveNumber(productCostsMap[item.productId] ?? 0);
                            return sum + c * Math.max(0, item.qty);
                          }, 0);
                          const profit = log.totalSellAmount - costSum;
                          const summary = (log.items || [])
                            .map((it) => `${it.name} ×${it.qty}`)
                            .join(', ');
                          return (
                            <tr key={log.id} className="hover:bg-slate-50">
                              <td className="py-2.5 px-4 font-mono-num text-slate-600 whitespace-nowrap">
                                {log.occurredAt}
                              </td>
                              <td className="py-2.5 px-4 text-slate-900 max-w-[220px] truncate">
                                {summary}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-[#0B1F3A] whitespace-nowrap">
                                {maskVal(formatBDT(log.totalSellAmount))}
                              </td>
                              <td className="py-2.5 px-4 text-right font-mono-num text-slate-500 whitespace-nowrap">
                                {maskVal(formatBDT(costSum))}
                              </td>
                              <td
                                className={`py-2.5 px-4 text-right font-mono-num font-bold whitespace-nowrap ${
                                  hideProfit || profit >= 0 ? 'text-emerald-700' : 'text-red-600'
                                }`}
                              >
                                {hideProfit
                                  ? '••••'
                                  : `${profit >= 0 ? '+' : ''}${formatBDT(profit)}`}
                              </td>
                              <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">
                                {log.recordedByRole === 'owner'
                                  ? lang === 'bn'
                                    ? 'মালিক'
                                    : 'Owner'
                                  : lang === 'bn'
                                  ? 'স্টাফ'
                                  : 'Staff'}
                                {!log.hasCostSnapshot && ' *'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* 5 KPI Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
              <div className="card-interactive bg-white border border-slate-200 rounded-xl p-4 space-y-1">
                <p className="text-xs font-medium text-slate-500">{copy.kpiTodaySales}</p>
                <p className="text-2xl font-bold font-mono-num text-[#0B1F3A]">
                  {formatBDT(metrics.todaySales)}
                </p>
              </div>
              <div className="card-interactive bg-white border border-slate-200 rounded-xl p-4 space-y-1">
                <p className="text-xs font-medium text-slate-500">{copy.kpiTotalIncome}</p>
                <p className="text-2xl font-bold font-mono-num text-emerald-700">
                  {formatBDT(metrics.totalIncome)}
                </p>
              </div>
              <div className="card-interactive bg-white border border-slate-200 rounded-xl p-4 space-y-1">
                <p className="text-xs font-medium text-slate-500">{copy.kpiTotalExpenses}</p>
                <p className="text-2xl font-bold font-mono-num text-red-600">
                  {formatBDT(metrics.totalExpenses)}
                </p>
              </div>
              <div className="card-interactive bg-white border border-slate-200 rounded-xl p-4 space-y-1">
                <p className="text-xs font-medium text-slate-500">{copy.kpiNetProfit}</p>
                <p
                  className={`text-2xl font-bold font-mono-num ${
                    metrics.netProfit >= 0 ? 'text-[#0B1F3A]' : 'text-red-600'
                  }`}
                >
                  {formatBDT(metrics.netProfit)}
                </p>
              </div>
              <div className="card-interactive bg-white border border-slate-200 rounded-xl p-4 space-y-1">
                <p className="text-xs font-medium text-slate-500">{copy.kpiTotalDue}</p>
                <p className="text-2xl font-bold font-mono-num text-amber-700">
                  {formatBDT(metrics.totalDue)}
                </p>
              </div>
            </div>

            {/* 7-Day Cashflow Chart + Operational Queue Summary */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#0B1F3A]">
                      {lang === 'bn' ? 'গত ৭ দিনের আয় ও খরচ' : '7-Day Income vs. Expense'}
                    </h3>
                    <p className="text-xs text-slate-500 font-mono-num">
                      {activeHoverDay.date} ·{' '}
                      <span className="text-emerald-700 font-semibold">
                        +{formatBDT(activeHoverDay.income)}
                      </span>{' '}
                      /{' '}
                      <span className="text-red-600 font-semibold">
                        -{formatBDT(activeHoverDay.expense)}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-4 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#0B1F3A]" />
                      {lang === 'bn' ? 'আয়' : 'Income'}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-sm bg-red-500" />
                      {lang === 'bn' ? 'খরচ' : 'Expense'}
                    </span>
                  </div>
                </div>

                <div className="h-44 flex items-end justify-between gap-2 pt-4 border-t border-slate-100">
                  {sevenDaySeries.days.map((day) => {
                    const incPct = Math.max(4, Math.round((day.income / sevenDaySeries.maxVal) * 100));
                    const expPct = Math.max(4, Math.round((day.expense / sevenDaySeries.maxVal) * 100));
                    const isFocused = activeHoverDay.date === day.date;
                    return (
                      <div
                        key={day.date}
                        onMouseEnter={() => setHoveredDay(day.date)}
                        className={`flex-1 h-full flex flex-col justify-end items-center gap-2 rounded-lg p-1.5 transition-colors cursor-pointer ${
                          isFocused ? 'bg-slate-100/80' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="w-full flex-1 flex items-end justify-center gap-1.5">
                          <div
                            style={{ height: `${day.income > 0 ? incPct : 3}%` }}
                            className="w-3 sm:w-4 bg-[#0B1F3A] rounded-t transition-all duration-300"
                            title={`${day.date} Income: ${formatBDT(day.income)}`}
                          />
                          <div
                            style={{ height: `${day.expense > 0 ? expPct : 3}%` }}
                            className="w-3 sm:w-4 bg-red-500 rounded-t transition-all duration-300"
                            title={`${day.date} Expense: ${formatBDT(day.expense)}`}
                          />
                        </div>
                        <span className="text-[11px] font-mono-num text-slate-500">
                          {day.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-[#0B1F3A]">
                    {lang === 'bn' ? 'দোকান কাজের অবস্থা' : 'Active Shop Queue'}
                  </h3>

                  <div className="divide-y divide-slate-100 text-sm">
                    <div className="py-2.5 flex items-center justify-between">
                      <span className="text-slate-600">
                        {lang === 'bn' ? 'অপেক্ষমান অর্ডার' : 'Open Online Orders'}
                      </span>
                      <span className="font-mono-num font-bold text-[#0B1F3A]">
                        {pendingOrdersCount}
                      </span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between">
                      <span className="text-slate-600">
                        {lang === 'bn' ? 'চলমান সার্ভিসিং' : 'Active Repair Jobs'}
                      </span>
                      <span className="font-mono-num font-bold text-[#0B1F3A]">
                        {activeRepairsCount}
                      </span>
                    </div>
                    <div className="py-2.5 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-slate-600">
                        {lowStockCount > 0 && <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />}
                        {lang === 'bn' ? 'কম স্টক পণ্য (≤৫)' : 'Low Stock Items (≤5)'}
                      </span>
                      <span
                        className={`font-mono-num font-bold ${
                          lowStockCount > 0 ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {lowStockCount}
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTab('catalog')}
                  className="btn-tactile w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg hover:bg-[#132B4D] cursor-pointer"
                >
                  <span>{copy.tabCatalog}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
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
                    className="btn-tactile px-4 py-2 bg-[#0B1F3A] text-white text-xs font-semibold rounded-lg cursor-pointer"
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
                          <tr key={tx.id} className="hover:bg-slate-50 transition-colors">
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
          <div className="animate-enter">
            <SalesPosTab
              lang={lang}
              products={products}
              transactions={transactions}
              isBootstrappedOwner={isBootstrappedOwner}
              userEmail={user.email || ''}
              productCostsMap={productCostsMap}
              hideProfit={hideProfit}
              onToggleHideProfit={handleToggleHideProfit}
              onChanged={handleRefreshAll}
              onDeleteTransaction={(txId) => void handleDeleteTransaction(txId)}
            />
          </div>
        )}

        {activeTab === 'dues' && (
          <div className="animate-enter">
            <DuesTab lang={lang} dues={dues} onChanged={handleRefreshAll} />
          </div>
        )}

        {activeTab === 'expenses' && (
          <div className="animate-enter">
            <ExpensesTab
              lang={lang}
              transactions={transactions}
              onChanged={handleRefreshAll}
              onDeleteTransaction={(txId) => void handleDeleteTransaction(txId)}
            />
          </div>
        )}

        {activeTab === 'flexiload' && (
          <div className="animate-enter">
            <FlexiloadTab lang={lang} recharges={recharges} onChanged={handleRefreshAll} />
          </div>
        )}

        {activeTab === 'closing' && (
          <div className="animate-enter">
            <CashClosingTab
              lang={lang}
              userEmail={user.email || ''}
              isBootstrappedOwner={isBootstrappedOwner}
              transactions={transactions}
              cashClosings={cashClosings}
              onChanged={handleRefreshAll}
            />
          </div>
        )}

        {activeTab === 'catalog' && (
          <div className="animate-enter">
            <CatalogOrdersTab
              lang={lang}
              products={products}
              services={services}
              orders={orders}
              repairs={repairs}
              isBootstrappedOwner={isBootstrappedOwner}
              userEmail={user.email || ''}
              productCostsMap={productCostsMap}
              onChanged={handleRefreshAll}
            />
          </div>
        )}

        {activeTab === 'restock' && (
          <div className="animate-enter">
            <RestockStickersTab
              lang={lang}
              userEmail={user.email || ''}
              isBootstrappedOwner={isBootstrappedOwner}
              productCostsMap={productCostsMap}
              products={products}
              restockBatches={restockBatches}
              onChanged={handleRefreshAll}
            />
          </div>
        )}

        {activeTab === 'offers' && (
          <div className="animate-enter">
            <OffersDealsTab
              lang={lang}
              products={products}
              deals={deals}
              banners={banners}
              coupons={coupons}
              onChanged={handleRefreshAll}
            />
          </div>
        )}

        {activeTab === 'staff' && isBootstrappedOwner && (
          <div className="animate-enter">
            <StaffAccessTab
              lang={lang}
              staffInvites={staffInvites}
              onChanged={handleRefreshAll}
            />
          </div>
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (64px) */}
      <nav
        aria-label="Owner quick navigation"
        className="fixed bottom-0 left-0 right-0 z-40 h-16 bg-[#0B1F3A] border-t border-[#132B4D] grid grid-cols-5 lg:hidden"
      >
        {primaryMobileTabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setMoreSheetOpen(false);
              }}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                active ? 'text-[#EAB308]' : 'text-slate-300'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreSheetOpen((v) => !v)}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
            moreSheetOpen || isMoreActive ? 'text-[#EAB308]' : 'text-slate-300'
          }`}
        >
          <MoreHorizontal className="w-5 h-5" />
          <span>{lang === 'bn' ? 'আরও' : 'More'}</span>
        </button>
      </nav>

      {/* Mobile Slide-Up More Sheet */}
      {moreSheetOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="absolute inset-0 bg-slate-950/60"
            onClick={() => setMoreSheetOpen(false)}
          />
          <div className="relative bg-white rounded-t-3xl max-h-[80vh] overflow-y-auto pb-8 shadow-2xl">
            <div className="sticky top-0 bg-white pt-3 pb-2 px-5 border-b border-slate-100 rounded-t-3xl">
              <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-3" />
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold text-[#0B1F3A]">
                  {lang === 'bn' ? 'অন্যান্য মেনু' : 'More Tools'}
                </p>
                <button
                  type="button"
                  onClick={() => setMoreSheetOpen(false)}
                  aria-label="Close menu"
                  className="p-2 -mr-2 text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-3 divide-y divide-slate-100">
              {moreNavItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMoreSheetOpen(false);
                    }}
                    className={`w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl text-sm font-semibold cursor-pointer ${
                      active
                        ? 'bg-[#0B1F3A] text-white'
                        : 'text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <span className={active ? 'text-[#EAB308]' : 'text-slate-500'}>
                      {item.icon}
                    </span>
                    <span>{item.label}</span>
                  </button>
                );
              })}

              <div className="pt-3 mt-2 space-y-2">
                <p className="px-3 text-xs text-slate-500 truncate">{user.email}</p>
                <button
                  type="button"
                  onClick={() => {
                    setMoreSheetOpen(false);
                    void logoutUser();
                  }}
                  className="w-full min-h-[48px] flex items-center gap-3 px-3 rounded-xl text-sm font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{copy.signOut}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
