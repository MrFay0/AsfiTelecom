import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import {
  Check,
  CheckCircle2,
  Copy,
  MapPin,
  MessageCircle,
  Minus,
  Plus,
  ShoppingBag,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType, signInWithGoogle } from '../firebase';
import { t } from '../i18n/translations';
import { resolveProductImage } from '../data/catalogAssets';
import {
  buildShopWhatsAppUrl,
  copyTextToClipboard,
  formatWhatsAppCartOrder,
} from '../utils/whatsapp';
import {
  clampPositiveNumber,
  clampString,
  computeCouponDiscount,
  formatBDT,
  generateShortCode,
  getEffectiveProductPrice,
  PHONE_REGEX,
  type CartEntry,
  type Coupon,
  type Deal,
  type Language,
  type SavedAddress,
} from '../types';

interface CartDrawerProps {
  open: boolean;
  lang: Language;
  user: User | null;
  cart: CartEntry[];
  deals: Deal[];
  coupons: Coupon[];
  savedAddresses: SavedAddress[];
  appliedCouponCode: string;
  onApplyCouponCode: (code: string) => void;
  onClose: () => void;
  onUpdateQty: (productId: string, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearCart: () => void;
  onOrderCreated: () => void;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  open,
  lang,
  user,
  cart,
  deals,
  coupons,
  savedAddresses,
  appliedCouponCode,
  onApplyCouponCode,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onOrderCreated,
}) => {
  const copy = t(lang);
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [deliveryType, setDeliveryType] = useState<'pickup' | 'cod'>('pickup');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [couponInput, setCouponInput] = useState('');
  const [couponError, setCouponError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmedCode, setConfirmedCode] = useState('');
  const [confirmedMessage, setConfirmedMessage] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const effectivePrices = useMemo(() => {
    const map: Record<string, number> = {};
    for (const entry of cart) {
      map[entry.product.id] = getEffectiveProductPrice(entry.product, deals).price;
    }
    return map;
  }, [cart, deals]);

  if (!open) return null;

  const subtotal = cart.reduce(
    (sum, entry) => sum + (effectivePrices[entry.product.id] ?? entry.product.price) * entry.qty,
    0
  );
  const totalCount = cart.reduce((sum, entry) => sum + entry.qty, 0);

  const matchedCoupon = appliedCouponCode
    ? coupons.find((c) => c.code.toUpperCase() === appliedCouponCode.toUpperCase()) || null
    : null;

  const couponEval = matchedCoupon
    ? computeCouponDiscount(matchedCoupon, subtotal)
    : { valid: false, discountAmount: 0 };

  const discountAmount = couponEval.valid ? couponEval.discountAmount : 0;
  const finalTotal = Math.max(0, subtotal - discountAmount);

  const handleApplyCode = () => {
    setCouponError('');
    const normalized = couponInput.trim().toUpperCase();
    if (!normalized) return;
    const found = coupons.find((c) => c.code.toUpperCase() === normalized);
    if (!found || !found.active) {
      setCouponError(copy.couponInvalidMsg);
      return;
    }
    const res = computeCouponDiscount(found, subtotal);
    if (!res.valid) {
      if (res.reason === 'expired') setCouponError(copy.couponExpiredMsg);
      else if (res.reason === 'min_order') {
        setCouponError(
          `${copy.couponMinOrderMsg} (${copy.minSpendLabel}: ${formatBDT(found.minOrderAmount)})`
        );
      } else {
        setCouponError(copy.couponInvalidMsg);
      }
      return;
    }
    onApplyCouponCode(found.code);
    setCouponInput('');
  };

  const handleFillSavedAddress = (addr: SavedAddress) => {
    setCustomerName(addr.recipientName);
    setPhone(addr.phone);
    setDeliveryType('cod');
    setAddress(`${addr.addressLine}, ${addr.area}`);
  };

  const draftWhatsAppText = formatWhatsAppCartOrder({
    lang,
    cart,
    subtotal,
    couponCode: discountAmount > 0 ? matchedCoupon?.code : undefined,
    discountAmount,
    finalTotal,
    customerName: clampString(customerName || user?.displayName || '', 100),
    phone: clampString(phone, 20),
    deliveryType,
    address: clampString(address, 250),
    notes: clampString(notes, 300),
    effectivePrices,
  });

  const handleCopyText = async (key: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (cart.length === 0) return;

    let activeUser = user;
    if (!activeUser) {
      try {
        activeUser = await signInWithGoogle();
      } catch {
        setErrorMsg(
          lang === 'bn'
            ? 'অর্ডার করতে অনুগ্রহ করে গুগল দিয়ে সাইন ইন করুন।'
            : 'Please sign in with Google to submit your order.'
        );
        return;
      }
    }

    const cleanName = clampString(customerName || activeUser.displayName || '', 100);
    const cleanPhone = clampString(phone, 20);
    const cleanAddress = clampString(
      deliveryType === 'pickup' ? 'In-Shop Pickup — Siddhirganj' : address,
      250
    );

    if (!cleanName) {
      setErrorMsg(lang === 'bn' ? 'আপনার নাম লিখুন।' : 'Please enter your name.');
      return;
    }
    if (!PHONE_REGEX.test(cleanPhone)) {
      setErrorMsg(
        lang === 'bn'
          ? 'সঠিক মোবাইল নম্বর লিখুন (যেমন 017XXXXXXXX)।'
          : 'Please enter a valid mobile number (e.g. 017XXXXXXXX).'
      );
      return;
    }
    if (deliveryType === 'cod' && cleanAddress.length < 5) {
      setErrorMsg(
        lang === 'bn'
          ? 'ডেলিভারির জন্য আপনার সম্পূর্ণ ঠিকানা লিখুন।'
          : 'Please enter your delivery address.'
      );
      return;
    }

    const boundedItems = cart.slice(0, 20).map((entry) => ({
      productId: clampString(entry.product.id, 128),
      name: clampString(lang === 'bn' ? entry.product.nameBn : entry.product.nameEn, 140),
      qty: Math.min(Math.max(1, Math.round(entry.qty)), 100),
      price: clampPositiveNumber(effectivePrices[entry.product.id] ?? entry.product.price),
    }));

    const itemsSummary = clampString(
      boundedItems.map((i) => `${i.name} ×${i.qty}`).join(', '),
      500
    );
    const orderCode = generateShortCode('ORD');

    setSubmitting(true);
    try {
      await addDoc(collection(db, 'orders'), {
        orderCode,
        customerUid: activeUser.uid,
        customerName: cleanName,
        phone: cleanPhone,
        address: cleanAddress,
        deliveryType,
        itemsSummary,
        itemCount: Math.min(totalCount, 100),
        items: boundedItems,
        totalAmount: clampPositiveNumber(finalTotal),
        ...(discountAmount > 0 && matchedCoupon
          ? {
              couponCode: clampString(matchedCoupon.code, 32),
              discountAmount: clampPositiveNumber(discountAmount),
            }
          : {}),
        notes: clampString(notes, 300),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const receiptText = formatWhatsAppCartOrder({
        lang,
        orderCode,
        cart,
        subtotal,
        couponCode: discountAmount > 0 ? matchedCoupon?.code : undefined,
        discountAmount,
        finalTotal,
        customerName: cleanName,
        phone: cleanPhone,
        deliveryType,
        address: cleanAddress,
        notes: clampString(notes, 300),
        effectivePrices,
      });
      setConfirmedMessage(receiptText);
      setConfirmedCode(orderCode);
      onClearCart();
      onApplyCouponCode('');
      onOrderCreated();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'orders');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={copy.cartTitle}
    >
      <div className="animate-drawer-in w-full max-w-md bg-white h-full flex flex-col border-l border-slate-200 shadow-2xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-[#0B1F3A] text-white">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="w-5 h-5 text-[#EAB308]" />
            <h2 className="text-lg font-bold">
              {copy.cartTitle} ({totalCount})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setConfirmedCode('');
              onClose();
            }}
            aria-label="Close cart"
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {confirmedCode ? (
            <div className="p-6 bg-emerald-50 border border-emerald-200 rounded-xl space-y-3">
              <div className="flex items-center gap-2 text-emerald-700 font-bold text-base">
                <CheckCircle2 className="w-5 h-5" />
                <span>{copy.orderPlacedTitle}</span>
              </div>
              <p className="text-sm text-slate-700">
                {lang === 'bn'
                  ? 'আপনার অর্ডার কোড সংরক্ষণ করুন। দোকান থেকে খুব শীঘ্রই আপনার সাথে যোগাযোগ করা হবে।'
                  : 'Save your order reference below. Asfi Telecom will confirm your order shortly.'}
              </p>
              <div className="p-3 bg-white border border-emerald-200 rounded-lg font-mono-num text-base font-semibold text-[#0B1F3A]">
                {confirmedCode}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <a
                  href={buildShopWhatsAppUrl(confirmedMessage)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 bg-emerald-600 text-white text-xs font-bold rounded-lg hover:bg-emerald-700 transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{copy.sendViaWhatsapp}</span>
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopyText('confirmed', confirmedMessage)}
                  className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 bg-white border border-emerald-300 text-emerald-800 text-xs font-semibold rounded-lg hover:bg-emerald-100/50 transition-colors cursor-pointer"
                >
                  {copiedKey === 'confirmed' ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  <span>{copiedKey === 'confirmed' ? copy.copiedText : copy.copyText}</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setConfirmedCode('');
                  setConfirmedMessage('');
                  onClose();
                }}
                className="w-full py-2.5 px-4 bg-[#0B1F3A] text-white text-sm font-semibold rounded-lg hover:bg-[#132B4D] transition-colors cursor-pointer"
              >
                {lang === 'bn' ? 'দোকানে ফিরে যান' : 'Continue Shopping'}
              </button>
            </div>
          ) : cart.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <ShoppingBag className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm text-slate-600 max-w-xs mx-auto">{copy.cartEmpty}</p>
            </div>
          ) : (
            <>
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-slate-50/40">
                {cart.map(({ product, qty }) => {
                  const imgSrc = resolveProductImage(product.imageUrl);
                  const unitPrice = effectivePrices[product.id] ?? product.price;
                  return (
                    <div key={product.id} className="p-3.5 flex items-center gap-3.5">
                      <div className="w-16 h-16 rounded-lg bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                        {imgSrc ? (
                          <img
                            src={imgSrc}
                            alt={lang === 'bn' ? product.nameBn : product.nameEn}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <ShoppingBag className="w-5 h-5 text-slate-400" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {lang === 'bn' ? product.nameBn : product.nameEn}
                        </p>
                        <p className="text-xs font-mono-num text-slate-600 mt-0.5">
                          {formatBDT(unitPrice)} × {qty} ={' '}
                          <span className="font-semibold text-[#0B1F3A]">
                            {formatBDT(unitPrice * qty)}
                          </span>
                        </p>
                        <div className="flex items-center gap-2 mt-2">
                          <button
                            type="button"
                            onClick={() => onUpdateQty(product.id, -1)}
                            aria-label="Decrease quantity"
                            className="w-7 h-7 rounded border border-slate-300 bg-white flex items-center justify-center text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-xs font-mono-num font-semibold w-6 text-center">
                            {qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => onUpdateQty(product.id, 1)}
                            aria-label="Increase quantity"
                            className="w-7 h-7 rounded border border-slate-300 bg-white flex items-center justify-center text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRemoveItem(product.id)}
                            aria-label="Remove item"
                            className="ml-auto p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Coupon Promo Code Box */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <label className="block text-xs font-bold text-[#0B1F3A] flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-[#EA580C]" />
                  <span>{copy.promoCodeLabel}</span>
                </label>

                {matchedCoupon && couponEval.valid ? (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-lg text-xs">
                    <span className="font-mono-num font-bold text-emerald-800">
                      {matchedCoupon.code} (-{formatBDT(discountAmount)})
                    </span>
                    <button
                      type="button"
                      onClick={() => onApplyCouponCode('')}
                      className="text-red-600 font-semibold hover:underline cursor-pointer"
                    >
                      {copy.removeCodeBtn}
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={24}
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder={copy.promoCodePlaceholder}
                      className="flex-1 px-3 py-2 text-xs font-mono-num uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
                    />
                    <button
                      type="button"
                      onClick={handleApplyCode}
                      className="px-3.5 py-2 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg hover:bg-[#132B4D] cursor-pointer"
                    >
                      {copy.applyCodeBtn}
                    </button>
                  </div>
                )}

                {couponError && <p className="text-[11px] text-red-600">{couponError}</p>}
              </div>

              <form onSubmit={handlePlaceOrder} className="space-y-4">
                <div className="py-3 border-y border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>{copy.subtotal}</span>
                    <span className="font-mono-num font-semibold">{formatBDT(subtotal)}</span>
                  </div>
                  {discountAmount > 0 && (
                    <div className="flex items-center justify-between text-xs text-emerald-700 font-semibold">
                      <span>
                        {copy.discountLabel} ({matchedCoupon?.code})
                      </span>
                      <span className="font-mono-num">-{formatBDT(discountAmount)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-sm font-bold text-[#0B1F3A]">
                      {copy.finalPayableLabel}
                    </span>
                    <span className="text-xl font-bold font-mono-num text-[#0B1F3A]">
                      {formatBDT(finalTotal)}
                    </span>
                  </div>
                </div>

                {/* Quick-fill Saved Address Chips */}
                {savedAddresses.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-bold text-slate-600 flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-[#0B1F3A]" />
                      <span>{copy.useSavedAddress}</span>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {savedAddresses.map((addr) => (
                        <button
                          key={addr.id}
                          type="button"
                          onClick={() => handleFillSavedAddress(addr)}
                          className="px-2.5 py-1 text-[11px] font-semibold bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[#0B1F3A] rounded-lg cursor-pointer"
                        >
                          {addr.label}: {addr.area}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {copy.deliveryMethod}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDeliveryType('pickup')}
                      className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                        deliveryType === 'pickup'
                          ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {copy.pickupInShop}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeliveryType('cod')}
                      className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                        deliveryType === 'cod'
                          ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {copy.cashOnDelivery}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {copy.customerName}
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder={user?.displayName || (lang === 'bn' ? 'আপনার নাম' : 'Your full name')}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {copy.phoneNumber}
                  </label>
                  <input
                    type="tel"
                    required
                    maxLength={20}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="017XXXXXXXX"
                    className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
                  />
                </div>

                {deliveryType === 'cod' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {copy.deliveryAddress}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={250}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder={
                        lang === 'bn'
                          ? 'এলাকা, রোড ও বাড়ির ঠিকানা'
                          : 'House, road, area (Siddhirganj / Narayanganj)'
                      }
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {copy.orderNotes}
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={lang === 'bn' ? 'যদি কোনো বিশেষ নির্দেশনা থাকে' : 'Optional note'}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
                  />
                </div>

                {errorMsg && (
                  <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                    {errorMsg}
                  </p>
                )}

                {!user && (
                  <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                    {lang === 'bn'
                      ? 'অর্ডার জমা দিতে পরবর্তী ধাপে গুগল অ্যাকাউন্ট দিয়ে সাইন ইন করা হবে।'
                      : 'You will be prompted to sign in with Google when confirming your order.'}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 px-4 bg-[#EAB308] text-[#0B1F3A] text-sm font-bold rounded-lg hover:bg-[#CA8A04] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {submitting
                    ? lang === 'bn'
                      ? 'অপেক্ষা করুন...'
                      : 'Submitting...'
                    : `${copy.placeOrder} · ${formatBDT(finalTotal)}`}
                </button>

                <div className="pt-2 border-t border-slate-200 space-y-2">
                  <p className="text-[11px] text-slate-500 text-center">
                    {lang === 'bn'
                      ? 'লগইন ছাড়াই সরাসরি অর্ডার করতে চাইলে:'
                      : 'Prefer ordering directly without signing in?'}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <a
                      href={buildShopWhatsAppUrl(draftWhatsAppText)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 bg-emerald-600 text-white text-xs font-bold rounded-lg hover:bg-emerald-700 transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>{copy.orderViaWhatsapp}</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleCopyText('draft', draftWhatsAppText)}
                      className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 bg-white border border-slate-300 text-slate-700 text-xs font-semibold rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      {copiedKey === 'draft' ? (
                        <Check className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                      <span>{copiedKey === 'draft' ? copy.copiedText : copy.copyText}</span>
                    </button>
                  </div>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
