import React, { useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { Database, Flame, Image as ImageIcon, Plus, Ticket, Trash2 } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  buildStarterCoupons,
  buildStarterDeals,
  STARTER_BANNERS,
} from '../../data/catalogAssets';
import {
  clampPositiveNumber,
  clampString,
  COUPON_REGEX,
  DATE_REGEX,
  formatBDT,
  futureIsoDate,
  futureIsoDateTime,
  type Coupon,
  type Deal,
  type Language,
  type Product,
  type PromoBanner,
} from '../../types';

interface OffersDealsTabProps {
  lang: Language;
  products: Product[];
  deals: Deal[];
  banners: PromoBanner[];
  coupons: Coupon[];
  onChanged: () => void;
}

export const OffersDealsTab: React.FC<OffersDealsTabProps> = ({
  lang,
  products,
  deals,
  banners,
  coupons,
  onChanged,
}) => {
  const [subTab, setSubTab] = useState<'deals' | 'banners' | 'coupons'>('deals');
  const [seedingPromos, setSeedingPromos] = useState(false);

  const firestoreDeals = deals.filter((d) => !d.isPreviewOnly);
  const firestoreBanners = banners.filter((b) => !b.isPreviewOnly);
  const firestoreCoupons = coupons.filter((c) => !c.isPreviewOnly);
  const activeProducts = products.filter((p) => p.active);

  // Deal form
  const [dealProdId, setDealProdId] = useState(activeProducts[0]?.id || '');
  const [dealPrice, setDealPrice] = useState('');
  const [dealHours, setDealHours] = useState('48');
  const [dealBadgeEn, setDealBadgeEn] = useState('FLASH SALE');
  const [dealBadgeBn, setDealBadgeBn] = useState('ফ্ল্যাশ সেল');

  // Banner form
  const [banTitleEn, setBanTitleEn] = useState('');
  const [banTitleBn, setBanTitleBn] = useState('');
  const [banSubEn, setBanSubEn] = useState('');
  const [banSubBn, setBanSubBn] = useState('');
  const [banCtaEn, setBanCtaEn] = useState('Shop Now');
  const [banCtaBn, setBanCtaBn] = useState('এখনই কিনুন');
  const [banTarget, setBanTarget] = useState<'shop' | 'offers' | 'repairs'>('offers');
  const [banTheme, setBanTheme] = useState<'navy_gold' | 'deal_orange' | 'emerald'>('deal_orange');

  // Coupon form
  const [coupCode, setCoupCode] = useState('');
  const [coupType, setCoupType] = useState<'percent' | 'flat'>('percent');
  const [coupVal, setCoupVal] = useState('10');
  const [coupMinOrder, setCoupMinOrder] = useState('500');
  const [coupMaxDisc, setCoupMaxDisc] = useState('200');
  const [coupExpires, setCoupExpires] = useState(() => futureIsoDate(30));
  const [coupDescEn, setCoupDescEn] = useState('');
  const [coupDescBn, setCoupDescBn] = useState('');
  const [coupError, setCoupError] = useState('');

  const hasEmptyPromos =
    firestoreDeals.length === 0 ||
    firestoreBanners.length === 0 ||
    firestoreCoupons.length === 0;

  const handleSeedStarterPromos = async () => {
    setSeedingPromos(true);
    try {
      const batch = writeBatch(db);
      if (firestoreDeals.length === 0) {
        for (const deal of buildStarterDeals()) {
          const { id, ...rest } = deal;
          batch.set(doc(db, 'deals', id), {
            ...rest,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      if (firestoreBanners.length === 0) {
        for (const banner of STARTER_BANNERS) {
          const { id, ...rest } = banner;
          batch.set(doc(db, 'banners', id), {
            ...rest,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      if (firestoreCoupons.length === 0) {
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
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'deals/banners/coupons');
    } finally {
      setSeedingPromos(false);
    }
  };

  const handleCreateDeal = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetProduct = activeProducts.find((p) => p.id === (dealProdId || activeProducts[0]?.id));
    if (!targetProduct) return;
    const numericDealPrice = clampPositiveNumber(Number(dealPrice) || 0);
    if (numericDealPrice <= 0) return;

    const orig = Math.max(targetProduct.compareAtPrice || 0, targetProduct.price);
    const pct =
      orig > numericDealPrice
        ? Math.min(99, Math.max(1, Math.round(((orig - numericDealPrice) / orig) * 100)))
        : 0;
    const hours = Math.max(1, Math.min(720, Math.round(Number(dealHours) || 24)));

    try {
      await addDoc(collection(db, 'deals'), {
        titleEn: clampString(targetProduct.nameEn, 120),
        titleBn: clampString(targetProduct.nameBn, 120),
        productId: clampString(targetProduct.id, 128),
        dealPrice: numericDealPrice,
        originalPrice: clampPositiveNumber(orig),
        discountPercent: pct,
        endsAt: futureIsoDateTime(hours),
        badgeTextEn: clampString(dealBadgeEn || 'FLASH SALE', 40),
        badgeTextBn: clampString(dealBadgeBn || 'ফ্ল্যাশ সেল', 40),
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setDealPrice('');
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'deals');
    }
  };

  const handleToggleDeal = async (deal: Deal) => {
    try {
      await updateDoc(doc(db, 'deals', deal.id), {
        active: !deal.active,
        updatedAt: serverTimestamp(),
      });
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `deals/${deal.id}`);
    }
  };

  const handleDeleteDeal = async (dealId: string) => {
    try {
      await deleteDoc(doc(db, 'deals', dealId));
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `deals/${dealId}`);
    }
  };

  const handleCreateBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!banTitleEn.trim() && !banTitleBn.trim()) return;
    try {
      await addDoc(collection(db, 'banners'), {
        titleEn: clampString(banTitleEn || banTitleBn, 120),
        titleBn: clampString(banTitleBn || banTitleEn, 120),
        subtitleEn: clampString(banSubEn || banSubBn, 240),
        subtitleBn: clampString(banSubBn || banSubEn, 240),
        ctaLabelEn: clampString(banCtaEn || 'Shop Now', 40),
        ctaLabelBn: clampString(banCtaBn || 'কিনুন', 40),
        targetPage: banTarget,
        accentTheme: banTheme,
        sortOrder: Math.min(100, firestoreBanners.length + 1),
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setBanTitleEn('');
      setBanTitleBn('');
      setBanSubEn('');
      setBanSubBn('');
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'banners');
    }
  };

  const handleToggleBanner = async (banner: PromoBanner) => {
    try {
      await updateDoc(doc(db, 'banners', banner.id), {
        active: !banner.active,
        updatedAt: serverTimestamp(),
      });
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `banners/${banner.id}`);
    }
  };

  const handleDeleteBanner = async (bannerId: string) => {
    try {
      await deleteDoc(doc(db, 'banners', bannerId));
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `banners/${bannerId}`);
    }
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setCoupError('');
    const normalized = coupCode.trim().toUpperCase();
    if (!COUPON_REGEX.test(normalized)) {
      setCoupError(
        lang === 'bn'
          ? 'কুপন কোডে ৩–২৪টি বড় হাতের অক্ষর/সংখ্যা ব্যবহার করুন (যেমন ASFI15)।'
          : 'Coupon code must be 3-24 uppercase letters/numbers (e.g. ASFI15).'
      );
      return;
    }
    if (!DATE_REGEX.test(coupExpires)) {
      setCoupError(lang === 'bn' ? 'সঠিক মেয়াদ তারিখ দিন।' : 'Select a valid expiry date.');
      return;
    }
    const val = clampPositiveNumber(Number(coupVal) || 0, 1000000);
    if (val <= 0) return;

    try {
      await setDoc(doc(db, 'coupons', normalized), {
        code: normalized,
        discountType: coupType,
        discountValue: val,
        minOrderAmount: clampPositiveNumber(Number(coupMinOrder) || 0),
        maxDiscount: clampPositiveNumber(Number(coupMaxDisc) || 0),
        expiresAt: coupExpires,
        descriptionEn: clampString(
          coupDescEn ||
            `${coupType === 'percent' ? `${val}%` : formatBDT(val)} off orders ৳${coupMinOrder || 0}+`,
          160
        ),
        descriptionBn: clampString(
          coupDescBn ||
            `${coupMinOrder || 0}+ টাকার অর্ডারে ${coupType === 'percent' ? `${val}%` : formatBDT(val)} ছাড়`,
          160
        ),
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCoupCode('');
      setCoupDescEn('');
      setCoupDescBn('');
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `coupons/${normalized}`);
    }
  };

  const handleToggleCoupon = async (coupon: Coupon) => {
    try {
      await updateDoc(doc(db, 'coupons', coupon.code), {
        active: !coupon.active,
        updatedAt: serverTimestamp(),
      });
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `coupons/${coupon.code}`);
    }
  };

  const handleDeleteCoupon = async (code: string) => {
    try {
      await deleteDoc(doc(db, 'coupons', code));
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `coupons/${code}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('deals')}
            className={`btn-tactile inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md cursor-pointer ${
              subTab === 'deals'
                ? 'bg-white text-[#0B1F3A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Flame className="w-3.5 h-3.5 text-[#EA580C]" />
            <span>
              {lang === 'bn' ? 'ফ্ল্যাশ ডিল' : 'Flash Deals'} ({firestoreDeals.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('banners')}
            className={`btn-tactile inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md cursor-pointer ${
              subTab === 'banners'
                ? 'bg-white text-[#0B1F3A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5 text-[#0B1F3A]" />
            <span>
              {lang === 'bn' ? 'প্রোমো ব্যানার' : 'Promo Banners'} ({firestoreBanners.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('coupons')}
            className={`btn-tactile inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md cursor-pointer ${
              subTab === 'coupons'
                ? 'bg-white text-[#0B1F3A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Ticket className="w-3.5 h-3.5 text-emerald-700" />
            <span>
              {lang === 'bn' ? 'কুপন কোড' : 'Coupons'} ({firestoreCoupons.length})
            </span>
          </button>
        </div>

        {hasEmptyPromos && (
          <button
            type="button"
            disabled={seedingPromos}
            onClick={() => void handleSeedStarterPromos()}
            className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2 bg-[#EAB308] text-[#0B1F3A] text-xs font-bold rounded-lg hover:bg-[#CA8A04] cursor-pointer"
          >
            <Database className="w-3.5 h-3.5" />
            <span>
              {seedingPromos
                ? '...'
                : lang === 'bn'
                ? 'প্রাথমিক অফার ও কুপন লোড করুন'
                : 'Load Starter Deals & Coupons'}
            </span>
          </button>
        )}
      </div>

      {/* SubTab 1: Flash Deals */}
      {subTab === 'deals' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateDeal}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <h3 className="text-sm font-bold text-[#0B1F3A] flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#EA580C]" />
              <span>{lang === 'bn' ? 'নতুন ফ্ল্যাশ ডিল যোগ করুন' : 'Create Flash Deal'}</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <select
                value={dealProdId}
                onChange={(e) => setDealProdId(e.target.value)}
                className="lg:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {activeProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {lang === 'bn' ? p.nameBn : p.nameEn} ({formatBDT(p.price)})
                  </option>
                ))}
              </select>
              <input
                type="number"
                required
                min={1}
                value={dealPrice}
                onChange={(e) => setDealPrice(e.target.value)}
                placeholder={lang === 'bn' ? 'ডিল মূল্য (৳)' : 'Deal Price (৳)'}
                className="px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                required
                min={1}
                max={720}
                value={dealHours}
                onChange={(e) => setDealHours(e.target.value)}
                placeholder={lang === 'bn' ? 'সময় (ঘণ্টা)' : 'Duration (hrs)'}
                className="px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
              />
              <button
                type="submit"
                className="btn-tactile px-4 py-2 bg-[#EA580C] text-white text-xs font-bold rounded-lg hover:bg-[#DC2626] cursor-pointer"
              >
                {lang === 'bn' ? 'ডিল চালু করুন' : 'Launch Deal'}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                maxLength={40}
                value={dealBadgeEn}
                onChange={(e) => setDealBadgeEn(e.target.value)}
                placeholder="Badge (English, e.g. FLASH SALE)"
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                maxLength={40}
                value={dealBadgeBn}
                onChange={(e) => setDealBadgeBn(e.target.value)}
                placeholder="ব্যাজ (বাংলা, যেমন ফ্ল্যাশ সেল)"
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {firestoreDeals.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">
                {lang === 'bn' ? 'কোনো ফ্ল্যাশ ডিল তৈরি করা হয়নি।' : 'No Flash Deals saved yet.'}
              </p>
            ) : (
              firestoreDeals.map((d) => (
                <div key={d.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="px-2 py-0.5 bg-orange-50 text-[#EA580C] font-bold rounded">
                        -{d.discountPercent}%
                      </span>
                      <span className="font-mono-num text-slate-500">Ends {d.endsAt.slice(0, 16)}</span>
                    </div>
                    <p className="text-sm font-bold text-[#0B1F3A] mt-1">
                      {lang === 'bn' ? d.titleBn : d.titleEn}
                    </p>
                    <p className="text-xs font-mono-num text-slate-600">
                      {formatBDT(d.dealPrice)}{' '}
                      <span className="line-through text-slate-400">
                        {formatBDT(d.originalPrice)}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleDeal(d)}
                      className={`px-3 py-1.5 text-xs font-bold rounded-lg cursor-pointer ${
                        d.active
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-slate-100 text-slate-500 border border-slate-200'
                      }`}
                    >
                      {d.active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteDeal(d.id)}
                      aria-label="Delete deal"
                      className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SubTab 2: Promo Banners */}
      {subTab === 'banners' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateBanner}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-sm font-bold text-[#0B1F3A]">
              {lang === 'bn' ? 'নতুন হোমপেজ ব্যানার' : 'Add Hero Promo Banner'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                maxLength={120}
                value={banTitleEn}
                onChange={(e) => setBanTitleEn(e.target.value)}
                placeholder="Banner Title (English)"
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                maxLength={120}
                value={banTitleBn}
                onChange={(e) => setBanTitleBn(e.target.value)}
                placeholder="ব্যানার শিরোনাম (বাংলা)"
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                maxLength={240}
                value={banSubEn}
                onChange={(e) => setBanSubEn(e.target.value)}
                placeholder="Subtitle (English)"
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                maxLength={240}
                value={banSubBn}
                onChange={(e) => setBanSubBn(e.target.value)}
                placeholder="উপ-শিরোনাম (বাংলা)"
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <input
                type="text"
                maxLength={40}
                value={banCtaEn}
                onChange={(e) => setBanCtaEn(e.target.value)}
                placeholder="CTA Label (EN)"
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                maxLength={40}
                value={banCtaBn}
                onChange={(e) => setBanCtaBn(e.target.value)}
                placeholder="বাটন টেক্সট (বাংলা)"
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <select
                value={banTarget}
                onChange={(e) => setBanTarget(e.target.value as 'shop' | 'offers' | 'repairs')}
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                <option value="offers">Target: Offers Page</option>
                <option value="shop">Target: Shop Catalog</option>
                <option value="repairs">Target: Repairs</option>
              </select>
              <select
                value={banTheme}
                onChange={(e) =>
                  setBanTheme(e.target.value as 'navy_gold' | 'deal_orange' | 'emerald')
                }
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                <option value="deal_orange">Theme: Deal Coral</option>
                <option value="navy_gold">Theme: Navy & Gold</option>
                <option value="emerald">Theme: Emerald</option>
              </select>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="btn-tactile px-5 py-2 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg hover:bg-[#132B4D] cursor-pointer"
              >
                {lang === 'bn' ? 'ব্যানার সেভ করুন' : 'Save Banner'}
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {firestoreBanners.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">
                {lang === 'bn' ? 'কোনো ব্যানার নেই।' : 'No banners saved yet.'}
              </p>
            ) : (
              firestoreBanners.map((b) => (
                <div key={b.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-0.5 max-w-xl">
                    <p className="text-sm font-bold text-[#0B1F3A]">
                      {lang === 'bn' ? b.titleBn : b.titleEn}
                    </p>
                    <p className="text-xs text-slate-500">
                      {lang === 'bn' ? b.subtitleBn : b.subtitleEn}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleBanner(b)}
                      className={`px-3 py-1.5 text-xs font-bold rounded-lg cursor-pointer ${
                        b.active
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-slate-100 text-slate-500 border border-slate-200'
                      }`}
                    >
                      {b.active ? 'Active' : 'Hidden'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteBanner(b.id)}
                      aria-label="Delete banner"
                      className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SubTab 3: Discount Coupons */}
      {subTab === 'coupons' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateCoupon}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-sm font-bold text-[#0B1F3A]">
              {lang === 'bn' ? 'নতুন ডিসকাউন্ট কুপন কোড' : 'Create Discount Coupon'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <input
                type="text"
                required
                maxLength={24}
                value={coupCode}
                onChange={(e) => setCoupCode(e.target.value.toUpperCase())}
                placeholder="CODE (e.g. EID20)"
                className="px-3 py-2 text-sm font-mono-num uppercase border border-slate-300 rounded-lg"
              />
              <select
                value={coupType}
                onChange={(e) => setCoupType(e.target.value as 'percent' | 'flat')}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="percent">% Percent Off</option>
                <option value="flat">৳ Flat Discount</option>
              </select>
              <input
                type="number"
                required
                min={1}
                value={coupVal}
                onChange={(e) => setCoupVal(e.target.value)}
                placeholder={coupType === 'percent' ? 'Discount %' : 'Amount (৳)'}
                className="px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                min={0}
                value={coupMinOrder}
                onChange={(e) => setCoupMinOrder(e.target.value)}
                placeholder="Min Order (৳)"
                className="px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
              />
              <input
                type="number"
                min={0}
                value={coupMaxDisc}
                onChange={(e) => setCoupMaxDisc(e.target.value)}
                placeholder="Max Discount (৳)"
                className="px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="date"
                required
                value={coupExpires}
                onChange={(e) => setCoupExpires(e.target.value)}
                className="px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                maxLength={160}
                value={coupDescEn}
                onChange={(e) => setCoupDescEn(e.target.value)}
                placeholder="Description (English)"
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                maxLength={160}
                value={coupDescBn}
                onChange={(e) => setCoupDescBn(e.target.value)}
                placeholder="বিবরণ (বাংলা)"
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            {coupError && <p className="text-xs text-red-600">{coupError}</p>}

            <div className="flex justify-end">
              <button
                type="submit"
                className="btn-tactile px-5 py-2 bg-[#EAB308] text-[#0B1F3A] text-xs font-bold rounded-lg hover:bg-[#CA8A04] cursor-pointer"
              >
                {lang === 'bn' ? 'কুপন সেভ করুন' : 'Save Coupon'}
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {firestoreCoupons.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">
                {lang === 'bn' ? 'কোনো কুপন নেই।' : 'No coupons saved yet.'}
              </p>
            ) : (
              firestoreCoupons.map((c) => (
                <div key={c.code} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 bg-[#0B1F3A] text-[#EAB308] font-mono-num text-xs font-bold rounded">
                        {c.code}
                      </span>
                      <span className="text-xs font-bold text-[#EA580C]">
                        {c.discountType === 'percent'
                          ? `${c.discountValue}% OFF`
                          : `${formatBDT(c.discountValue)} OFF`}
                      </span>
                      <span className="text-xs font-mono-num text-slate-400">
                        Min {formatBDT(c.minOrderAmount)} · Exp {c.expiresAt}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {lang === 'bn' ? c.descriptionBn : c.descriptionEn}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleCoupon(c)}
                      className={`px-3 py-1.5 text-xs font-bold rounded-lg cursor-pointer ${
                        c.active
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-slate-100 text-slate-500 border border-slate-200'
                      }`}
                    >
                      {c.active ? 'Active' : 'Disabled'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteCoupon(c.code)}
                      aria-label="Delete coupon"
                      className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
