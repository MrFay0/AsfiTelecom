import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  Search,
  Wrench,
  Smartphone,
  Phone,
  MapPin,
  CheckCircle2,
  Package,
  LogIn,
  LogOut,
  X,
  Plus,
  Minus,
  Clock,
  ShieldCheck,
  Microscope,
  Truck,
  ArrowUpRight,
  MessageCircle,
  Copy,
  Check,
  Navigation,
} from 'lucide-react';
import { db, handleFirestoreError, logoutUser, OperationType, signInWithGoogle } from '../firebase';
import {
  CATEGORY_LABELS,
  ORDER_STATUS_LABELS,
  REPAIR_STATUS_LABELS,
  SERVICE_CATEGORY_LABELS,
  SHOP_INFO,
  t,
} from '../i18n/translations';
import { resolveProductImage, SHOP_BANNER_IMAGE } from '../data/catalogAssets';
import {
  buildShopWhatsAppUrl,
  copyTextToClipboard,
  formatWhatsAppRepairInquiry,
} from '../utils/whatsapp';
import {
  clampPositiveNumber,
  clampString,
  DATE_REGEX,
  formatBDT,
  generateShortCode,
  getWarrantyDaysLeft,
  PHONE_REGEX,
  todayIsoDate,
  type Language,
  type Order,
  type Product,
  type ProductCategory,
  type RepairService,
  type RepairTicket,
  type ServiceCategory,
} from '../types';

interface StorefrontViewProps {
  lang: Language;
  onToggleLang: (lang: Language) => void;
  user: User | null;
  products: Product[];
  services: RepairService[];
  myOrders: Order[];
  myRepairs: RepairTicket[];
  loadingCatalog: boolean;
  onAddToCart: (product: Product, qty?: number) => void;
  onRefreshCustomerHistory: () => void;
  onOpenOwner: () => void;
}

type SortOption = 'featured' | 'price_asc' | 'price_desc' | 'stock';

const ORDER_STEPS = ['pending', 'confirmed', 'completed'] as const;
const REPAIR_STEPS = ['pending', 'diagnosing', 'in_progress', 'ready', 'completed'] as const;

export const StorefrontView: React.FC<StorefrontViewProps> = ({
  lang,
  onToggleLang,
  user,
  products,
  services,
  myOrders,
  myRepairs,
  loadingCatalog,
  onAddToCart,
  onRefreshCustomerHistory,
  onOpenOwner,
}) => {
  const copy = t(lang);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | ProductCategory>('all');
  const [sortBy, setSortBy] = useState<SortOption>('featured');
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);
  const [modalQty, setModalQty] = useState(1);
  const [justAddedId, setJustAddedId] = useState<string | null>(null);

  // Repair booking form state
  const [repName, setRepName] = useState('');
  const [repPhone, setRepPhone] = useState('');
  const [repDevice, setRepDevice] = useState('');
  const [repCategory, setRepCategory] = useState<ServiceCategory>('display');
  const [repDate, setRepDate] = useState(todayIsoDate());
  const [repNotes, setRepNotes] = useState('');
  const [repSubmitting, setRepSubmitting] = useState(false);
  const [repError, setRepError] = useState('');
  const [repTicketCode, setRepTicketCode] = useState('');
  const [repCopied, setRepCopied] = useState(false);

  const activeProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = products
      .filter((p) => p.active)
      .filter((p) => selectedCategory === 'all' || p.category === selectedCategory)
      .filter((p) => {
        if (!q) return true;
        return (
          p.nameEn.toLowerCase().includes(q) ||
          p.nameBn.toLowerCase().includes(q) ||
          p.descriptionEn.toLowerCase().includes(q) ||
          p.descriptionBn.toLowerCase().includes(q)
        );
      });

    if (sortBy === 'price_asc') {
      return [...list].sort((a, b) => a.price - b.price);
    }
    if (sortBy === 'price_desc') {
      return [...list].sort((a, b) => b.price - a.price);
    }
    if (sortBy === 'stock') {
      return [...list].sort((a, b) => b.stock - a.stock);
    }
    return list;
  }, [products, searchTerm, selectedCategory, sortBy]);

  const activeServices = useMemo(() => services.filter((s) => s.active), [services]);

  const selectedServiceInfo = useMemo(
    () => activeServices.find((s) => s.category === repCategory) || null,
    [activeServices, repCategory]
  );

  const handleQuickAdd = (product: Product, qty = 1) => {
    onAddToCart(product, qty);
    setJustAddedId(product.id);
    window.setTimeout(() => {
      setJustAddedId((curr) => (curr === product.id ? null : curr));
    }, 1200);
  };

  const openProductModal = (product: Product) => {
    setModalQty(1);
    setActiveProduct(product);
  };

  const handleSubmitRepair = async (e: React.FormEvent) => {
    e.preventDefault();
    setRepError('');

    let activeUser = user;
    if (!activeUser) {
      try {
        activeUser = await signInWithGoogle();
      } catch {
        setRepError(copy.repairSignInHint);
        return;
      }
    }

    const cleanName = clampString(repName || activeUser.displayName || '', 100);
    const cleanPhone = clampString(repPhone, 20);
    const cleanDevice = clampString(repDevice, 100);
    const cleanNotes = clampString(repNotes, 400);

    if (!cleanName) {
      setRepError(lang === 'bn' ? 'ক্রেতার নাম লিখুন।' : 'Please enter customer name.');
      return;
    }
    if (!PHONE_REGEX.test(cleanPhone)) {
      setRepError(
        lang === 'bn'
          ? 'সঠিক মোবাইল নম্বর দিন (যেমন 017XXXXXXXX)।'
          : 'Please enter a valid mobile number.'
      );
      return;
    }
    if (!cleanDevice) {
      setRepError(
        lang === 'bn'
          ? 'ফোনের ব্র্যান্ড ও মডেল লিখুন।'
          : 'Please enter your phone brand & model.'
      );
      return;
    }
    if (!DATE_REGEX.test(repDate)) {
      setRepError(lang === 'bn' ? 'সঠিক তারিখ বাছাই করুন।' : 'Please select a valid date.');
      return;
    }

    const estimatedCost = clampPositiveNumber(selectedServiceInfo?.estimatedPrice ?? 0);
    const ticketCode = generateShortCode('REP');

    setRepSubmitting(true);
    try {
      await addDoc(collection(db, 'repairs'), {
        ticketCode,
        customerUid: activeUser.uid,
        customerName: cleanName,
        phone: cleanPhone,
        deviceModel: cleanDevice,
        issueCategory: repCategory,
        issueNotes: cleanNotes,
        preferredDate: repDate,
        estimatedCost,
        finalCost: 0,
        warrantyDays: 0,
        warrantyExpiresAt: '',
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setRepTicketCode(ticketCode);
      setRepDevice('');
      setRepNotes('');
      onRefreshCustomerHistory();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'repairs');
    } finally {
      setRepSubmitting(false);
    }
  };

  const handleCancelOrder = async (order: Order) => {
    if (!user || order.status !== 'pending') return;
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      onRefreshCustomerHistory();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
    }
  };

  const handleCancelRepair = async (ticket: RepairTicket) => {
    if (!user || ticket.status !== 'pending') return;
    try {
      await updateDoc(doc(db, 'repairs', ticket.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      onRefreshCustomerHistory();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `repairs/${ticket.id}`);
    }
  };

  const capabilities = [
    {
      icon: <Clock className="w-5 h-5 text-[#EAB308]" />,
      title: lang === 'bn' ? 'দ্রুত একই দিনে ডেলিভারি' : 'Same-Day Express Repair',
      desc:
        lang === 'bn'
          ? 'ডিসপ্লে, ব্যাটারি ও চার্জিং পোর্ট ৩০–১২০ মিনিটে।'
          : 'Displays, batteries & charging ports completed in 30–120 mins.',
    },
    {
      icon: <Microscope className="w-5 h-5 text-[#EAB308]" />,
      title: lang === 'bn' ? 'মাইক্রোস্কোপ আইসি ল্যাব' : 'Microscope IC Lab',
      desc:
        lang === 'bn'
          ? 'মাদারবোর্ড ও ডেড ফোন নিখুঁতভাবে মাইক্রো-সোল্ডারিং।'
          : 'Precision stereo-microscope motherboard & water-damage recovery.',
    },
    {
      icon: <ShieldCheck className="w-5 h-5 text-[#EAB308]" />,
      title: lang === 'bn' ? 'আসল পার্টস ও এক্সেসরিজ' : 'Tested Parts & Accessories',
      desc:
        lang === 'bn'
          ? 'চার্জার, ব্যাটারি, হেডফোন, মেমোরি ও সিম কার্ড।'
          : 'Verified chargers, batteries, audio gear, memory & SIM packs.',
    },
    {
      icon: <Truck className="w-5 h-5 text-[#EAB308]" />,
      title: lang === 'bn' ? 'দোকান পিকআপ ও ডেলিভারি' : 'Pickup & Local COD',
      desc:
        lang === 'bn'
          ? 'সিদ্ধিরগঞ্জ ও নারায়ণগঞ্জে সরাসরি পিকআপ বা হোম ডেলিভারি।'
          : 'Shop pickup in Siddhirganj or Cash on Delivery nearby.',
    },
  ];

  return (
    <div id="top" className="min-h-screen flex flex-col">
      {/* Hero Section with utility bar + split showcase */}
      <section className="bg-[#0B1F3A] text-white border-b border-[#132B4D] relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-32 right-0 w-[520px] h-[520px] rounded-full bg-[#EAB308]/10 blur-3xl"
        />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 pb-12 lg:pb-16 relative">
          {/* Sub-header Utility Strip (Language & Account + mobile shortcuts) */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-5 mb-8 border-b border-white/10">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1 p-1 bg-[#132B4D] rounded-lg">
                <button
                  type="button"
                  onClick={() => onToggleLang('bn')}
                  className={`btn-tactile px-3 py-1 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                    lang === 'bn'
                      ? 'bg-[#EAB308] text-[#0B1F3A]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  বাংলা
                </button>
                <button
                  type="button"
                  onClick={() => onToggleLang('en')}
                  className={`btn-tactile px-3 py-1 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                    lang === 'en'
                      ? 'bg-[#EAB308] text-[#0B1F3A]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  English
                </button>
              </div>

              {/* Mobile-only quick jump */}
              <div className="flex md:hidden items-center gap-3 text-xs text-slate-300">
                <a href="#shop" className="hover:text-[#EAB308]">
                  {copy.navShop}
                </a>
                <a href="#repairs" className="hover:text-[#EAB308]">
                  {copy.navRepairs}
                </a>
                <button
                  type="button"
                  onClick={onOpenOwner}
                  className="text-[#EAB308] font-semibold cursor-pointer"
                >
                  {copy.navOwner}
                </button>
              </div>
            </div>

            <div className="flex items-center gap-4 text-xs text-slate-300">
              <a
                href={`tel:${SHOP_INFO.phoneRaw}`}
                className="inline-flex items-center gap-1.5 hover:text-[#EAB308] transition-colors font-mono-num whitespace-nowrap shrink-0"
              >
                <Phone className="w-3.5 h-3.5 text-[#EAB308]" />
                <span>{SHOP_INFO.phone}</span>
              </a>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              {user ? (
                <div className="flex items-center gap-3">
                  <span className="text-slate-200 truncate max-w-[160px]">
                    {user.displayName || user.email}
                  </span>
                  <button
                    type="button"
                    onClick={() => void logoutUser()}
                    className="inline-flex items-center gap-1 text-slate-300 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{copy.signOut}</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  className="inline-flex items-center gap-1.5 text-slate-100 hover:text-[#EAB308] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{copy.signIn}</span>
                </button>
              )}
            </div>
          </div>

          {/* Balanced 2-Column Hero Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
              <p className="animate-enter text-xs sm:text-sm font-medium text-[#EAB308] tracking-wide">
                {copy.heroBadge}
              </p>
              <h1 className="animate-enter-delay-1 text-3xl sm:text-4xl lg:text-5xl font-bold leading-tight tracking-tight balance-text">
                {copy.heroTitle}
              </h1>
              <p className="animate-enter-delay-2 text-base sm:text-lg text-slate-300 leading-relaxed max-w-2xl">
                {copy.heroSubtitle}
              </p>
              <div className="animate-enter-delay-2 flex flex-wrap items-center gap-4 pt-2">
                <a
                  href="#repairs"
                  className="btn-tactile inline-flex items-center gap-2 px-6 py-3 bg-[#EAB308] text-[#0B1F3A] text-sm font-bold rounded-lg hover:bg-[#CA8A04] hover:shadow-lg whitespace-nowrap shrink-0"
                >
                  <Wrench className="w-4 h-4" />
                  <span>{copy.heroPrimaryCta}</span>
                </a>
                <a
                  href="#shop"
                  className="btn-tactile inline-flex items-center gap-2 px-6 py-3 border border-white/25 text-white text-sm font-semibold rounded-lg hover:bg-white/10 hover:border-white/40 whitespace-nowrap shrink-0"
                >
                  <Smartphone className="w-4 h-4" />
                  <span>{copy.heroSecondaryCta}</span>
                </a>
              </div>
              <div className="pt-4 border-t border-white/10 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs sm:text-sm text-slate-300">
                <span className="font-medium text-white">
                  {lang === 'bn' ? SHOP_INFO.proprietorBn : SHOP_INFO.proprietorEn}
                </span>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <a
                  href="#location"
                  className="inline-flex items-center gap-1.5 hover:text-[#EAB308] transition-colors"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#EAB308] shrink-0" />
                  <span>{lang === 'bn' ? SHOP_INFO.addressBn : SHOP_INFO.addressEn}</span>
                </a>
              </div>
            </div>

            <div className="lg:col-span-5 animate-enter-delay-1">
              <div className="group relative h-72 sm:h-80 lg:h-full min-h-[310px] rounded-xl overflow-hidden border border-white/15 bg-[#132B4D] shadow-xl">
                <img
                  src={SHOP_BANNER_IMAGE}
                  alt={copy.bannerCaptionTitle}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B1F3A]/95 via-[#0B1F3A]/20 to-transparent" />
                <div className="absolute bottom-0 left-0 right-0 p-5 flex items-end justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-[#EAB308]">
                      {lang === 'bn' ? SHOP_INFO.nameBn : SHOP_INFO.nameEn}
                    </p>
                    <p className="text-sm font-semibold text-white mt-0.5">
                      {copy.bannerCaptionTitle}
                    </p>
                  </div>
                  <a
                    href={`tel:${SHOP_INFO.phoneRaw}`}
                    className="btn-tactile inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-[#EAB308] text-white hover:text-[#0B1F3A] text-xs font-semibold backdrop-blur-sm transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>{lang === 'bn' ? 'কল করুন' : 'Call Shop'}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Full-Width 4-Column Shop Capabilities Strip */}
      <section className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {capabilities.map((cap, idx) => (
              <div
                key={idx}
                className="p-4 rounded-xl border border-slate-200/80 bg-slate-50/50 hover:bg-white hover:border-[#0B1F3A]/25 hover:shadow-sm transition-all duration-200 flex items-start gap-3.5"
              >
                <div className="w-10 h-10 rounded-lg bg-[#0B1F3A] flex items-center justify-center shrink-0">
                  {cap.icon}
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-[#0B1F3A]">{cap.title}</h2>
                  <p className="text-xs text-slate-600 leading-relaxed">{cap.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 2: Accessories & SIM Cards Catalog */}
      <section id="shop" className="py-14 bg-[#F8FAFC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <h2 className="text-2xl sm:text-3xl font-bold text-[#0B1F3A] balance-text">
                {copy.shopSectionTitle}
              </h2>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                {copy.shopSectionSubtitle}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto">
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={copy.searchPlaceholder}
                  className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308] transition-shadow"
                />
              </div>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="Sort products"
                className="px-3.5 py-2.5 text-sm font-medium bg-white border border-slate-300 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#EAB308] cursor-pointer"
              >
                <option value="featured">
                  {lang === 'bn' ? 'সাজান: জনপ্রিয়' : 'Sort: Featured'}
                </option>
                <option value="price_asc">
                  {lang === 'bn' ? 'দাম: কম থেকে বেশি' : 'Price: Low to High'}
                </option>
                <option value="price_desc">
                  {lang === 'bn' ? 'দাম: বেশি থেকে কম' : 'Price: High to Low'}
                </option>
                <option value="stock">
                  {lang === 'bn' ? 'স্টক: বেশি আগে' : 'Availability: In Stock'}
                </option>
              </select>
            </div>
          </div>

          {/* Category Filter Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`btn-tactile px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === 'all'
                  ? 'bg-[#0B1F3A] text-white shadow-sm'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {copy.allCategories}
            </button>
            {(Object.keys(CATEGORY_LABELS) as ProductCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`btn-tactile px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-[#0B1F3A] text-white shadow-sm'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {lang === 'bn' ? CATEGORY_LABELS[cat].bn : CATEGORY_LABELS[cat].en}
              </button>
            ))}
          </div>

          {/* Product Grid */}
          {loadingCatalog ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden"
                >
                  <div className="aspect-[4/3] bg-slate-200" />
                  <div className="p-5 space-y-3">
                    <div className="h-3 w-24 bg-slate-200 rounded" />
                    <div className="h-5 w-3/4 bg-slate-200 rounded" />
                    <div className="h-9 w-full bg-slate-200 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : activeProducts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
              <Package className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-medium text-slate-700">
                {lang === 'bn'
                  ? 'এই ক্যাটাগরিতে কোনো পণ্য পাওয়া যায়নি।'
                  : 'No products matched your search or filter.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {activeProducts.map((product) => {
                const imgSrc = resolveProductImage(product.imageUrl);
                const isOut = product.stock <= 0;
                const isAdded = justAddedId === product.id;

                return (
                  <article
                    key={product.id}
                    className="group card-interactive bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
                  >
                    <button
                      type="button"
                      onClick={() => openProductModal(product)}
                      className="aspect-[4/3] w-full bg-slate-100 overflow-hidden relative block text-left cursor-pointer"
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
                      <div className="absolute inset-0 bg-[#0B1F3A]/0 group-hover:bg-[#0B1F3A]/15 transition-colors duration-200 flex items-end justify-end p-3">
                        <span className="opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200 px-2.5 py-1 bg-white/95 text-[#0B1F3A] text-xs font-semibold rounded-md shadow-sm">
                          {copy.viewDetails}
                        </span>
                      </div>
                    </button>

                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <span>
                            {lang === 'bn'
                              ? CATEGORY_LABELS[product.category].bn
                              : CATEGORY_LABELS[product.category].en}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              isOut
                                ? 'text-red-600 font-medium'
                                : 'text-emerald-700 font-medium'
                            }
                          >
                            {isOut ? copy.outOfStock : `${copy.inStock} (${product.stock})`}
                          </span>
                        </div>
                        <h3 className="text-base font-semibold text-[#0B1F3A] leading-snug group-hover:text-[#132B4D] transition-colors">
                          {lang === 'bn' ? product.nameBn : product.nameEn}
                        </h3>
                        <p className="text-sm text-slate-600 line-clamp-2">
                          {lang === 'bn' ? product.descriptionBn : product.descriptionEn}
                        </p>
                      </div>

                      <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                        <span className="text-lg font-bold font-mono-num text-[#0B1F3A]">
                          {formatBDT(product.price)}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openProductModal(product)}
                            className="btn-tactile px-3 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 hover:border-slate-400 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {copy.viewDetails}
                          </button>
                          <button
                            type="button"
                            disabled={isOut}
                            onClick={() => handleQuickAdd(product, 1)}
                            className={`btn-tactile px-3.5 py-2 text-xs font-bold rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                              isOut
                                ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                                : isAdded
                                ? 'bg-emerald-600 text-white'
                                : 'bg-[#0B1F3A] text-white hover:bg-[#132B4D]'
                            }`}
                          >
                            {isAdded ? copy.added : copy.addToCart}
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Section 3: Mobile Servicing Rates + Repair Booking Form */}
      <section id="repairs" className="py-14 bg-white border-t border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
          <div className="space-y-2 max-w-2xl">
            <h2 className="text-2xl sm:text-3xl font-bold text-[#0B1F3A] balance-text">
              {copy.repairSectionTitle}
            </h2>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              {copy.repairSectionSubtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left: Servicing Catalog List */}
            <div className="lg:col-span-7 divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white overflow-hidden">
              {activeServices.map((srv) => {
                const isSelected = repCategory === srv.category;
                return (
                  <div
                    key={srv.id}
                    onClick={() => setRepCategory(srv.category)}
                    className={`p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors cursor-pointer ${
                      isSelected ? 'bg-amber-50/60' : 'hover:bg-slate-50/90'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span className={isSelected ? 'font-semibold text-[#0B1F3A]' : ''}>
                          {lang === 'bn'
                            ? SERVICE_CATEGORY_LABELS[srv.category].bn
                            : SERVICE_CATEGORY_LABELS[srv.category].en}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{lang === 'bn' ? srv.turnaroundBn : srv.turnaroundEn}</span>
                      </div>
                      <h3 className="text-base font-semibold text-[#0B1F3A]">
                        {lang === 'bn' ? srv.titleBn : srv.titleEn}
                      </h3>
                      <p className="text-sm text-slate-600">
                        {lang === 'bn' ? srv.descriptionBn : srv.descriptionEn}
                      </p>
                    </div>

                    <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                      <span className="text-base font-bold font-mono-num text-[#0B1F3A]">
                        {formatBDT(srv.estimatedPrice)}+
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRepCategory(srv.category);
                        }}
                        className={`btn-tactile px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                          isSelected
                            ? 'bg-[#0B1F3A] text-white'
                            : 'text-[#0B1F3A] bg-[#EAB308]/20 hover:bg-[#EAB308]/40'
                        }`}
                      >
                        {isSelected
                          ? lang === 'bn'
                            ? 'নির্বাচিত'
                            : 'Selected'
                          : lang === 'bn'
                          ? 'বাছাই করুন'
                          : 'Select Issue'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right: Repair Booking Form */}
            <div className="lg:col-span-5 bg-[#0B1F3A] text-white rounded-xl p-6 sm:p-7 space-y-5 shadow-lg">
              <div className="space-y-1">
                <h3 className="text-xl font-bold">{copy.bookRepairTitle}</h3>
                <p className="text-xs text-slate-300">
                  {lang === 'bn'
                    ? 'ফোন মেরামতের জন্য আগে থেকে সিরিয়াল বুক করুন।'
                    : 'Reserve your repair slot and get a live ticket code.'}
                </p>
              </div>

              {selectedServiceInfo && (
                <div className="p-3.5 rounded-lg bg-[#132B4D] border border-white/10 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs text-slate-300">
                      {lang === 'bn' ? 'আনুমানিক খরচ ও সময়' : 'Estimated Fee & Time'}
                    </p>
                    <p className="text-sm font-semibold text-white truncate">
                      {lang === 'bn' ? selectedServiceInfo.titleBn : selectedServiceInfo.titleEn}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-base font-bold font-mono-num text-[#EAB308]">
                      {formatBDT(selectedServiceInfo.estimatedPrice)}+
                    </p>
                    <p className="text-xs text-slate-300">
                      {lang === 'bn'
                        ? selectedServiceInfo.turnaroundBn
                        : selectedServiceInfo.turnaroundEn}
                    </p>
                  </div>
                </div>
              )}

              {repTicketCode && (
                <div className="animate-modal-in p-4 bg-emerald-950/60 border border-emerald-500/40 rounded-lg space-y-2">
                  <div className="flex items-center gap-2 text-emerald-300 text-sm font-bold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{copy.repairSubmittedTitle}</span>
                  </div>
                  <p className="text-sm font-mono-num font-bold text-[#EAB308]">
                    {repTicketCode}
                  </p>
                </div>
              )}

              <form onSubmit={handleSubmitRepair} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    {copy.customerName}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={repName}
                    onChange={(e) => setRepName(e.target.value)}
                    placeholder={user?.displayName || (lang === 'bn' ? 'আপনার নাম' : 'Your name')}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#132B4D] border border-white/15 rounded-lg text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-200 mb-1">
                      {copy.phoneNumber}
                    </label>
                    <input
                      type="tel"
                      required
                      maxLength={20}
                      value={repPhone}
                      onChange={(e) => setRepPhone(e.target.value)}
                      placeholder="017XXXXXXXX"
                      className="w-full px-3.5 py-2.5 text-sm font-mono-num bg-[#132B4D] border border-white/15 rounded-lg text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-200 mb-1">
                      {copy.preferredDate}
                    </label>
                    <input
                      type="date"
                      required
                      value={repDate}
                      onChange={(e) => setRepDate(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono-num bg-[#132B4D] border border-white/15 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    {copy.deviceModel}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={repDevice}
                    onChange={(e) => setRepDevice(e.target.value)}
                    placeholder={
                      lang === 'bn'
                        ? 'যেমন: Samsung A52, Redmi Note 11'
                        : 'e.g. Samsung A52, Redmi Note 11'
                    }
                    className="w-full px-3.5 py-2.5 text-sm bg-[#132B4D] border border-white/15 rounded-lg text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    {copy.issueCategory}
                  </label>
                  <select
                    value={repCategory}
                    onChange={(e) => setRepCategory(e.target.value as ServiceCategory)}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#132B4D] border border-white/15 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
                  >
                    {(Object.keys(SERVICE_CATEGORY_LABELS) as ServiceCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {lang === 'bn'
                          ? SERVICE_CATEGORY_LABELS[cat].bn
                          : SERVICE_CATEGORY_LABELS[cat].en}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-200 mb-1">
                    {copy.issueNotes}
                  </label>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={repNotes}
                    onChange={(e) => setRepNotes(e.target.value)}
                    placeholder={
                      lang === 'bn'
                        ? 'ফোনের সমস্যা সংক্ষেপে লিখুন...'
                        : 'Describe the issue briefly...'
                    }
                    className="w-full px-3.5 py-2 text-sm bg-[#132B4D] border border-white/15 rounded-lg text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
                  />
                </div>

                {repError && (
                  <p className="text-xs text-amber-200 bg-red-900/40 border border-red-400/30 rounded-lg px-3 py-2">
                    {repError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={repSubmitting}
                  className="btn-tactile w-full py-3 px-4 bg-[#EAB308] text-[#0B1F3A] text-sm font-bold rounded-lg hover:bg-[#CA8A04] disabled:opacity-60 cursor-pointer"
                >
                  {repSubmitting
                    ? lang === 'bn'
                      ? 'অপেক্ষা করুন...'
                      : 'Submitting...'
                    : copy.submitRepair}
                </button>

                <div className="pt-2 border-t border-white/10 space-y-2">
                  <p className="text-[11px] text-slate-300 text-center">
                    {lang === 'bn'
                      ? 'অথবা সরাসরি হোয়াটসঅ্যাপে বুকিং পাঠান:'
                      : 'Or send your repair details directly on WhatsApp:'}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <a
                      href={buildShopWhatsAppUrl(
                        formatWhatsAppRepairInquiry({
                          lang,
                          ticketCode: repTicketCode || undefined,
                          customerName: clampString(repName || user?.displayName || '', 100),
                          phone: clampString(repPhone, 20),
                          deviceModel: clampString(repDevice, 100),
                          issueCategory: repCategory,
                          preferredDate: repDate,
                          issueNotes: clampString(repNotes, 400),
                          estimatedPrice: selectedServiceInfo?.estimatedPrice,
                        })
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 bg-emerald-600 text-white text-xs font-bold rounded-lg hover:bg-emerald-700 transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>{copy.sendViaWhatsapp}</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        const text = formatWhatsAppRepairInquiry({
                          lang,
                          ticketCode: repTicketCode || undefined,
                          customerName: clampString(repName || user?.displayName || '', 100),
                          phone: clampString(repPhone, 20),
                          deviceModel: clampString(repDevice, 100),
                          issueCategory: repCategory,
                          preferredDate: repDate,
                          issueNotes: clampString(repNotes, 400),
                          estimatedPrice: selectedServiceInfo?.estimatedPrice,
                        });
                        void copyTextToClipboard(text).then((ok) => {
                          if (ok) {
                            setRepCopied(true);
                            window.setTimeout(() => setRepCopied(false), 1800);
                          }
                        });
                      }}
                      className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 bg-[#132B4D] border border-white/15 text-slate-100 text-xs font-semibold rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      {repCopied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                      <span>{repCopied ? copy.copiedText : copy.copyText}</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </div>
      </section>

      {/* Section 4: Customer Orders & Repair Tracking */}
      <section id="track" className="py-14 bg-[#F8FAFC] border-t border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-2xl font-bold text-[#0B1F3A]">{copy.trackSectionTitle}</h2>
              <p className="text-sm text-slate-600">{copy.trackSectionSubtitle}</p>
            </div>
            {!user && (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="btn-tactile inline-flex items-center gap-2 px-4 py-2.5 bg-[#0B1F3A] text-white text-sm font-semibold rounded-lg hover:bg-[#132B4D] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>{copy.signIn}</span>
              </button>
            )}
          </div>

          {user && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <h3 className="text-base font-bold text-[#0B1F3A]">
                  {lang === 'bn' ? 'অনলাইন পণ্যের অর্ডার' : 'Online Product Orders'}
                </h3>
                {myOrders.length === 0 ? (
                  <p className="text-sm text-slate-500 py-4">{copy.noOrdersYet}</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {myOrders.map((order) => {
                      const stepIdx = ORDER_STEPS.indexOf(
                        order.status as (typeof ORDER_STEPS)[number]
                      );
                      return (
                        <div key={order.id} className="py-4 space-y-2.5">
                          <div className="flex items-start justify-between gap-4">
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2 text-xs text-slate-500">
                                <span className="font-mono-num font-semibold text-[#0B1F3A]">
                                  {order.orderCode}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold">
                                  {lang === 'bn'
                                    ? ORDER_STATUS_LABELS[order.status].bn
                                    : ORDER_STATUS_LABELS[order.status].en}
                                </span>
                              </div>
                              <p className="text-sm text-slate-800 truncate">{order.itemsSummary}</p>
                            </div>
                            <div className="text-right shrink-0 space-y-1">
                              <p className="text-sm font-bold font-mono-num text-[#0B1F3A]">
                                {formatBDT(order.totalAmount)}
                              </p>
                              {order.status === 'pending' && (
                                <button
                                  type="button"
                                  onClick={() => void handleCancelOrder(order)}
                                  className="text-xs text-red-600 hover:underline cursor-pointer"
                                >
                                  {copy.cancelRequest}
                                </button>
                              )}
                            </div>
                          </div>

                          {order.status !== 'cancelled' && (
                            <div className="grid grid-cols-3 gap-1.5 pt-1">
                              {ORDER_STEPS.map((st, idx) => (
                                <div key={st} className="space-y-1">
                                  <div
                                    className={`h-1.5 rounded-full transition-colors ${
                                      stepIdx >= idx ? 'bg-[#0B1F3A]' : 'bg-slate-200'
                                    }`}
                                  />
                                  <p className="text-[11px] text-slate-500 truncate">
                                    {lang === 'bn'
                                      ? ORDER_STATUS_LABELS[st].bn
                                      : ORDER_STATUS_LABELS[st].en}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <h3 className="text-base font-bold text-[#0B1F3A]">
                  {lang === 'bn' ? 'সার্ভিসিং টিকেট' : 'Repair Bookings'}
                </h3>
                {myRepairs.length === 0 ? (
                  <p className="text-sm text-slate-500 py-4">{copy.noRepairsYet}</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {myRepairs.map((ticket) => {
                      const stepIdx = REPAIR_STEPS.indexOf(
                        ticket.status as (typeof REPAIR_STEPS)[number]
                      );
                      return (
                        <div key={ticket.id} className="py-4 space-y-2.5">
                          <div className="flex items-start justify-between gap-4">
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2 text-xs text-slate-500">
                                <span className="font-mono-num font-semibold text-[#0B1F3A]">
                                  {ticket.ticketCode}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold">
                                  {lang === 'bn'
                                    ? REPAIR_STATUS_LABELS[ticket.status].bn
                                    : REPAIR_STATUS_LABELS[ticket.status].en}
                                </span>
                              </div>
                              <p className="text-sm font-medium text-slate-800 truncate">
                                {ticket.deviceModel}
                              </p>
                              <p className="text-xs text-slate-500 font-mono-num">
                                {ticket.preferredDate}
                              </p>
                              {(ticket.warrantyDays || 0) > 0 && ticket.warrantyExpiresAt && (
                                (() => {
                                  const daysLeft = getWarrantyDaysLeft(ticket.warrantyExpiresAt);
                                  const expired = daysLeft !== null && daysLeft < 0;
                                  return (
                                    <p
                                      className={`text-xs font-medium ${
                                        expired ? 'text-slate-500' : 'text-emerald-700'
                                      }`}
                                    >
                                      <ShieldCheck className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />
                                      {expired
                                        ? `${copy.warrantyExpired} (${ticket.warrantyExpiresAt})`
                                        : lang === 'bn'
                                        ? `ওয়ারেন্টি: ${ticket.warrantyExpiresAt} পর্যন্ত (${daysLeft} দিন বাকি)`
                                        : `Warranty valid until ${ticket.warrantyExpiresAt} (${daysLeft}d left)`}
                                    </p>
                                  );
                                })()
                              )}
                            </div>
                            <div className="text-right shrink-0 space-y-1">
                              <p className="text-sm font-bold font-mono-num text-[#0B1F3A]">
                                {formatBDT(
                                  ticket.finalCost > 0 ? ticket.finalCost : ticket.estimatedCost
                                )}
                              </p>
                              {ticket.status === 'pending' && (
                                <button
                                  type="button"
                                  onClick={() => void handleCancelRepair(ticket)}
                                  className="text-xs text-red-600 hover:underline cursor-pointer"
                                >
                                  {copy.cancelRequest}
                                </button>
                              )}
                            </div>
                          </div>

                          {ticket.status !== 'cancelled' && (
                            <div className="grid grid-cols-5 gap-1 pt-1">
                              {REPAIR_STEPS.map((st, idx) => (
                                <div key={st} className="space-y-1">
                                  <div
                                    className={`h-1.5 rounded-full transition-colors ${
                                      stepIdx >= idx ? 'bg-[#EAB308]' : 'bg-slate-200'
                                    }`}
                                  />
                                  <p className="text-[10px] text-slate-500 truncate">
                                    {lang === 'bn'
                                      ? REPAIR_STATUS_LABELS[st].bn
                                      : REPAIR_STATUS_LABELS[st].en}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Product Detail Quick Modal */}
      {activeProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setActiveProduct(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-modal-in bg-white border border-slate-200 rounded-xl max-w-lg w-full overflow-hidden shadow-2xl"
          >
            <div className="relative aspect-[4/3] bg-slate-100">
              {resolveProductImage(activeProduct.imageUrl) ? (
                <img
                  src={resolveProductImage(activeProduct.imageUrl)!}
                  alt={lang === 'bn' ? activeProduct.nameBn : activeProduct.nameEn}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <Smartphone className="w-12 h-12 text-slate-400" />
                </div>
              )}
              <button
                type="button"
                onClick={() => setActiveProduct(null)}
                aria-label="Close"
                className="btn-tactile absolute top-3 right-3 p-2 bg-white/95 text-slate-800 rounded-lg hover:bg-white shadow-sm cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span>
                  {lang === 'bn'
                    ? CATEGORY_LABELS[activeProduct.category].bn
                    : CATEGORY_LABELS[activeProduct.category].en}
                </span>
                <span aria-hidden="true">·</span>
                <span className={activeProduct.stock > 0 ? 'text-emerald-700 font-medium' : 'text-red-600'}>
                  {activeProduct.stock > 0
                    ? `${copy.inStock} (${activeProduct.stock})`
                    : copy.outOfStock}
                </span>
              </div>
              <h3 className="text-xl font-bold text-[#0B1F3A]">
                {lang === 'bn' ? activeProduct.nameBn : activeProduct.nameEn}
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                {lang === 'bn' ? activeProduct.descriptionBn : activeProduct.descriptionEn}
              </p>

              <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
                <span className="text-2xl font-bold font-mono-num text-[#0B1F3A]">
                  {formatBDT(activeProduct.price * modalQty)}
                </span>

                <div className="flex items-center gap-3">
                  <div className="flex items-center border border-slate-300 rounded-lg bg-slate-50">
                    <button
                      type="button"
                      onClick={() => setModalQty((q) => Math.max(1, q - 1))}
                      className="p-2 text-slate-700 hover:bg-slate-200/70 rounded-l-lg cursor-pointer"
                      aria-label="Decrease"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-3 text-sm font-mono-num font-bold">{modalQty}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setModalQty((q) => Math.min(Math.max(1, activeProduct.stock), q + 1))
                      }
                      className="p-2 text-slate-700 hover:bg-slate-200/70 rounded-r-lg cursor-pointer"
                      aria-label="Increase"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={activeProduct.stock <= 0}
                    onClick={() => {
                      handleQuickAdd(activeProduct, modalQty);
                      setActiveProduct(null);
                    }}
                    className="btn-tactile px-5 py-2.5 bg-[#EAB308] text-[#0B1F3A] text-sm font-bold rounded-lg hover:bg-[#CA8A04] disabled:opacity-50 cursor-pointer"
                  >
                    {copy.addToCart}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Section 5: Store Location & Google Map */}
      <section id="location" className="py-14 bg-white border-t border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl">
              <h2 className="text-2xl sm:text-3xl font-bold text-[#0B1F3A] balance-text">
                {copy.locationSectionTitle}
              </h2>
              <p className="text-sm sm:text-base text-slate-600">
                {copy.locationSectionSubtitle}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <a
                href={SHOP_INFO.mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2.5 border border-slate-300 text-[#0B1F3A] text-xs font-bold rounded-lg hover:bg-slate-50 whitespace-nowrap"
              >
                <MapPin className="w-4 h-4 text-[#0B1F3A]" />
                <span>{copy.openInGoogleMaps}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </a>
              <a
                href={SHOP_INFO.directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#EAB308] text-[#0B1F3A] text-xs font-bold rounded-lg hover:bg-[#CA8A04] whitespace-nowrap"
              >
                <Navigation className="w-4 h-4" />
                <span>{copy.getDirections}</span>
              </a>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-4 bg-[#0B1F3A] text-white rounded-xl p-6 flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <div>
                  <p className="text-xs font-semibold text-[#EAB308]">
                    {lang === 'bn' ? SHOP_INFO.proprietorBn : SHOP_INFO.proprietorEn}
                  </p>
                  <h3 className="text-xl font-bold mt-1">
                    {lang === 'bn' ? SHOP_INFO.nameBn : SHOP_INFO.nameEn}
                  </h3>
                </div>

                <div className="space-y-3 text-sm text-slate-200">
                  <div className="flex items-start gap-2.5">
                    <MapPin className="w-4 h-4 text-[#EAB308] shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p>{lang === 'bn' ? SHOP_INFO.addressBn : SHOP_INFO.addressEn}</p>
                      <p className="text-xs font-mono-num text-slate-400">{SHOP_INFO.plusCode}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <Phone className="w-4 h-4 text-[#EAB308] shrink-0" />
                    <a
                      href={`tel:${SHOP_INFO.phoneRaw}`}
                      className="font-mono-num font-semibold text-white hover:text-[#EAB308] transition-colors"
                    >
                      {SHOP_INFO.phone}
                    </a>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <Clock className="w-4 h-4 text-[#EAB308] shrink-0" />
                    <span className="text-xs sm:text-sm">
                      {copy.shopHoursLabel}: {copy.shopHoursValue}
                    </span>
                  </div>
                </div>
              </div>

              <a
                href={SHOP_INFO.directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-tactile w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#EAB308] text-[#0B1F3A] text-xs font-bold rounded-lg hover:bg-[#CA8A04]"
              >
                <Navigation className="w-4 h-4" />
                <span>{copy.getDirections}</span>
              </a>
            </div>

            <div className="lg:col-span-8 rounded-xl overflow-hidden border border-slate-200 bg-slate-100 min-h-[320px] h-80 lg:h-96">
              <iframe
                title={lang === 'bn' ? SHOP_INFO.nameBn : SHOP_INFO.nameEn}
                src={`https://maps.google.com/maps?q=${SHOP_INFO.lat},${SHOP_INFO.lng}&hl=${lang === 'bn' ? 'bn' : 'en'}&z=17&output=embed`}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                className="w-full h-full border-0"
                allowFullScreen
              />
            </div>
          </div>
        </div>
      </section>

      {/* Clean Shop Footer */}
      <footer className="mt-auto bg-[#0B1F3A] text-slate-300 border-t border-[#132B4D]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <p className="text-lg font-bold text-white">
              {lang === 'bn' ? SHOP_INFO.nameBn : SHOP_INFO.nameEn}
            </p>
            <p className="text-sm">
              {lang === 'bn' ? SHOP_INFO.proprietorBn : SHOP_INFO.proprietorEn} ·{' '}
              <a
                href={`tel:${SHOP_INFO.phoneRaw}`}
                className="text-[#EAB308] font-mono-num hover:underline"
              >
                {SHOP_INFO.phone}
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

          <div className="flex flex-wrap items-center gap-6 text-xs text-slate-400">
            <a href="#shop" className="hover:text-white transition-colors">
              {copy.navShop}
            </a>
            <a href="#repairs" className="hover:text-white transition-colors">
              {copy.navRepairs}
            </a>
            <a href="#track" className="hover:text-white transition-colors">
              {copy.navTrack}
            </a>
            <a href="#location" className="hover:text-white transition-colors">
              {copy.openInGoogleMaps}
            </a>
            <button
              type="button"
              onClick={onOpenOwner}
              className="hover:text-[#EAB308] transition-colors cursor-pointer"
            >
              {copy.navOwner}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
