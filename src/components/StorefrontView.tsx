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
  clampPositiveNumber,
  clampString,
  DATE_REGEX,
  formatBDT,
  generateShortCode,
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
  onAddToCart: (product: Product) => void;
  onRefreshCustomerHistory: () => void;
  onOpenOwner: () => void;
}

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
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);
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

  const activeProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products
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
  }, [products, searchTerm, selectedCategory]);

  const activeServices = useMemo(() => services.filter((s) => s.active), [services]);

  const handleQuickAdd = (product: Product) => {
    onAddToCart(product);
    setJustAddedId(product.id);
    window.setTimeout(() => {
      setJustAddedId((curr) => (curr === product.id ? null : curr));
    }, 1200);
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

    const matchedService = activeServices.find((s) => s.category === repCategory);
    const estimatedCost = clampPositiveNumber(matchedService?.estimatedPrice ?? 0);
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

  return (
    <div id="top" className="min-h-screen flex flex-col">
      {/* Hero Section with utility bar + split showcase */}
      <section className="bg-[#0B1F3A] text-white border-b border-[#132B4D]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 pb-14 lg:pb-16">
          {/* Sub-header Utility Strip (Language & Account) */}
          <div className="flex flex-wrap items-center justify-between gap-4 pb-6 mb-8 border-b border-white/10">
            <div className="flex items-center gap-1 p-1 bg-[#132B4D] rounded-lg">
              <button
                type="button"
                onClick={() => onToggleLang('bn')}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  lang === 'en'
                    ? 'bg-[#EAB308] text-[#0B1F3A]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                English
              </button>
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
              <p className="text-xs sm:text-sm font-medium text-[#EAB308] tracking-wide">
                {copy.heroBadge}
              </p>
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold leading-tight tracking-tight balance-text">
                {copy.heroTitle}
              </h1>
              <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-2xl">
                {copy.heroSubtitle}
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-2">
                <a
                  href="#repairs"
                  className="inline-flex items-center gap-2 px-6 py-3 bg-[#EAB308] text-[#0B1F3A] text-sm font-bold rounded-lg hover:bg-[#CA8A04] transition-colors whitespace-nowrap shrink-0"
                >
                  <Wrench className="w-4 h-4" />
                  <span>{copy.heroPrimaryCta}</span>
                </a>
                <a
                  href="#shop"
                  className="inline-flex items-center gap-2 px-6 py-3 border border-white/25 text-white text-sm font-semibold rounded-lg hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
                >
                  <Smartphone className="w-4 h-4" />
                  <span>{copy.heroSecondaryCta}</span>
                </a>
              </div>
              <div className="pt-4 border-t border-white/10 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs sm:text-sm text-slate-300">
                <span>{lang === 'bn' ? SHOP_INFO.proprietorBn : SHOP_INFO.proprietorEn}</span>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#EAB308] shrink-0" />
                  <span>{lang === 'bn' ? SHOP_INFO.addressBn : SHOP_INFO.addressEn}</span>
                </span>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="relative h-72 sm:h-80 lg:h-full min-h-[300px] rounded-xl overflow-hidden border border-white/15 bg-[#132B4D]">
                <img
                  src={SHOP_BANNER_IMAGE}
                  alt={copy.bannerCaptionTitle}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B1F3A]/90 via-[#0B1F3A]/20 to-transparent" />
                <div className="absolute bottom-0 left-0 right-0 p-5">
                  <p className="text-xs font-medium text-[#EAB308]">
                    {lang === 'bn' ? SHOP_INFO.nameBn : SHOP_INFO.nameEn}
                  </p>
                  <p className="text-sm font-semibold text-white mt-0.5">
                    {copy.bannerCaptionTitle}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Accessories & SIM Cards Catalog */}
      <section id="shop" className="py-14 bg-[#F8FAFC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <h2 className="text-2xl sm:text-3xl font-bold text-[#0B1F3A] balance-text">
                {copy.shopSectionTitle}
              </h2>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                {copy.shopSectionSubtitle}
              </p>
            </div>

            <div className="relative w-full md:w-80 shrink-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={copy.searchPlaceholder}
                className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
              />
            </div>
          </div>

          {/* Category Filter Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === 'all'
                  ? 'bg-[#0B1F3A] text-white'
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
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-[#0B1F3A] text-white'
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
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden animate-pulse"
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
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col hover:-translate-y-0.5 hover:shadow-md transition-all duration-200"
                  >
                    <button
                      type="button"
                      onClick={() => setActiveProduct(product)}
                      className="aspect-[4/3] w-full bg-slate-100 overflow-hidden relative block text-left cursor-pointer"
                    >
                      {imgSrc ? (
                        <img
                          src={imgSrc}
                          alt={lang === 'bn' ? product.nameBn : product.nameEn}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-slate-500 p-4">
                          <Smartphone className="w-10 h-10 mb-2 text-[#0B1F3A]/40" />
                          <span className="text-xs font-medium text-center">
                            {lang === 'bn' ? product.nameBn : product.nameEn}
                          </span>
                        </div>
                      )}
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
                          <span className={isOut ? 'text-red-600 font-medium' : 'text-emerald-700 font-medium'}>
                            {isOut
                              ? copy.outOfStock
                              : `${copy.inStock} (${product.stock})`}
                          </span>
                        </div>
                        <h3 className="text-base font-semibold text-[#0B1F3A] leading-snug">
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
                            onClick={() => setActiveProduct(product)}
                            className="px-3 py-2 text-xs font-semibold text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {copy.viewDetails}
                          </button>
                          <button
                            type="button"
                            disabled={isOut}
                            onClick={() => handleQuickAdd(product)}
                            className={`px-3.5 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
            <div className="lg:col-span-7 divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
              {activeServices.map((srv) => (
                <div
                  key={srv.id}
                  className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/80 transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span>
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
                      onClick={() => setRepCategory(srv.category)}
                      className="px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] bg-[#EAB308]/20 hover:bg-[#EAB308]/40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {lang === 'bn' ? 'বাছাই করুন' : 'Select Issue'}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Right: Repair Booking Form */}
            <div className="lg:col-span-5 bg-[#0B1F3A] text-white rounded-xl p-6 sm:p-7 space-y-5">
              <div className="space-y-1">
                <h3 className="text-xl font-bold">{copy.bookRepairTitle}</h3>
                <p className="text-xs text-slate-300">
                  {lang === 'bn'
                    ? 'ফোন মেরামতের জন্য আগে থেকে সিরিয়াল বুক করুন।'
                    : 'Reserve your repair slot and get a live ticket code.'}
                </p>
              </div>

              {repTicketCode && (
                <div className="p-4 bg-emerald-950/60 border border-emerald-500/40 rounded-lg space-y-2">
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
                  className="w-full py-3 px-4 bg-[#EAB308] text-[#0B1F3A] text-sm font-bold rounded-lg hover:bg-[#CA8A04] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {repSubmitting
                    ? lang === 'bn'
                      ? 'অপেক্ষা করুন...'
                      : 'Submitting...'
                    : copy.submitRepair}
                </button>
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
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0B1F3A] text-white text-sm font-semibold rounded-lg hover:bg-[#132B4D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
                    {myOrders.map((order) => (
                      <div key={order.id} className="py-3 flex items-start justify-between gap-4">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            <span className="font-mono-num font-semibold text-[#0B1F3A]">
                              {order.orderCode}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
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
                    ))}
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
                    {myRepairs.map((ticket) => (
                      <div key={ticket.id} className="py-3 flex items-start justify-between gap-4">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 text-xs text-slate-500">
                            <span className="font-mono-num font-semibold text-[#0B1F3A]">
                              {ticket.ticketCode}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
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
                        </div>
                        <div className="text-right shrink-0 space-y-1">
                          <p className="text-sm font-bold font-mono-num text-[#0B1F3A]">
                            {formatBDT(ticket.finalCost > 0 ? ticket.finalCost : ticket.estimatedCost)}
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
                    ))}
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
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full overflow-hidden shadow-2xl">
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
                className="absolute top-3 right-3 p-2 bg-white/90 text-slate-800 rounded-lg hover:bg-white cursor-pointer"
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
                <span>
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
              <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-4">
                <span className="text-2xl font-bold font-mono-num text-[#0B1F3A]">
                  {formatBDT(activeProduct.price)}
                </span>
                <button
                  type="button"
                  disabled={activeProduct.stock <= 0}
                  onClick={() => {
                    handleQuickAdd(activeProduct);
                    setActiveProduct(null);
                  }}
                  className="px-5 py-2.5 bg-[#EAB308] text-[#0B1F3A] text-sm font-bold rounded-lg hover:bg-[#CA8A04] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {copy.addToCart}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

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
              {lang === 'bn' ? SHOP_INFO.addressBn : SHOP_INFO.addressEn}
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
