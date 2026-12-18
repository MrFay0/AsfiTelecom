import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  Heart,
  LogIn,
  MapPin,
  Package,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  User as UserIcon,
  Wrench,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType, signInWithGoogle } from '../../firebase';
import { ORDER_STATUS_LABELS, REPAIR_STATUS_LABELS, t } from '../../i18n/translations';
import {
  clampString,
  formatBDT,
  getWarrantyDaysLeft,
  PHONE_REGEX,
  type CustomerProfile,
  type Deal,
  type Language,
  type MarketplacePage,
  type Order,
  type Product,
  type RepairTicket,
  type SavedAddress,
} from '../../types';
import { ProductCard } from './ProductCard';

interface ProfilePageProps {
  lang: Language;
  user: User | null;
  profile: CustomerProfile | null;
  products: Product[];
  deals: Deal[];
  ratingMap: Record<string, { avg: number; count: number }>;
  wishlistIds: string[];
  compareIds: string[];
  justAddedId: string | null;
  myOrders: Order[];
  myRepairs: RepairTicket[];
  onRefreshCustomerHistory: () => void;
  onProfileSaved: (profile: CustomerProfile) => void;
  onQuickView: (product: Product) => void;
  onAddToCart: (product: Product) => void;
  onToggleWishlist: (productId: string) => void;
  onToggleCompare: (productId: string) => void;
  onNavigatePage: (page: MarketplacePage) => void;
}

type ProfileSubTab = 'overview' | 'addresses' | 'wishlist' | 'orders' | 'repairs';

const ORDER_STEPS = ['pending', 'confirmed', 'completed'] as const;
const REPAIR_STEPS = ['pending', 'diagnosing', 'in_progress', 'ready', 'completed'] as const;

export const ProfilePage: React.FC<ProfilePageProps> = ({
  lang,
  user,
  profile,
  products,
  deals,
  ratingMap,
  wishlistIds,
  compareIds,
  justAddedId,
  myOrders,
  myRepairs,
  onRefreshCustomerHistory,
  onProfileSaved,
  onQuickView,
  onAddToCart,
  onToggleWishlist,
  onToggleCompare,
  onNavigatePage,
}) => {
  const copy = t(lang);
  const [subTab, setSubTab] = useState<ProfileSubTab>('overview');
  const [showAddAddress, setShowAddAddress] = useState(false);
  const [addrLabel, setAddrLabel] = useState(lang === 'bn' ? 'বাসা' : 'Home');
  const [addrRecipient, setAddrRecipient] = useState('');
  const [addrPhone, setAddrPhone] = useState('');
  const [addrArea, setAddrArea] = useState('');
  const [addrLine, setAddrLine] = useState('');
  const [addrError, setAddrError] = useState('');
  const [savingAddr, setSavingAddr] = useState(false);

  const wishlistedProducts = products.filter((p) => p.active && wishlistIds.includes(p.id));
  const savedAddresses = profile?.addresses || [];
  const activeWarrantiesCount = myRepairs.filter((r) => {
    const left = getWarrantyDaysLeft(r.warrantyExpiresAt);
    return (r.warrantyDays || 0) > 0 && left !== null && left >= 0;
  }).length;

  const persistAddresses = async (nextAddresses: SavedAddress[], defaultPhone?: string) => {
    if (!user || !user.emailVerified) return;
    setSavingAddr(true);
    try {
      const sanitizedAddresses = nextAddresses.slice(0, 10).map((a) => ({
        id: clampString(a.id, 64),
        label: clampString(a.label, 40),
        recipientName: clampString(a.recipientName, 100),
        phone: clampString(a.phone, 20),
        area: clampString(a.area, 80),
        addressLine: clampString(a.addressLine, 200),
        isDefault: Boolean(a.isDefault),
      }));

      const nextProfile: CustomerProfile = {
        uid: user.uid,
        displayName: clampString(user.displayName || profile?.displayName || 'Customer', 100),
        defaultPhone: clampString(
          defaultPhone ??
            sanitizedAddresses.find((a) => a.isDefault)?.phone ??
            profile?.defaultPhone ??
            '',
          20
        ),
        wishlistIds: wishlistIds.slice(0, 50),
        addresses: sanitizedAddresses,
      };

      await setDoc(doc(db, 'customerProfiles', user.uid), {
        ...nextProfile,
        updatedAt: serverTimestamp(),
      });
      onProfileSaved(nextProfile);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `customerProfiles/${user.uid}`);
    } finally {
      setSavingAddr(false);
    }
  };

  const handleCreateAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddrError('');
    if (!user) return;
    const cleanRecipient = clampString(addrRecipient || user.displayName || '', 100);
    const cleanPhone = clampString(addrPhone, 20);
    const cleanArea = clampString(addrArea, 80);
    const cleanLine = clampString(addrLine, 200);

    if (!cleanRecipient) {
      setAddrError(lang === 'bn' ? 'প্রাপকের নাম লিখুন।' : 'Enter recipient name.');
      return;
    }
    if (!PHONE_REGEX.test(cleanPhone)) {
      setAddrError(lang === 'bn' ? 'সঠিক মোবাইল নম্বর দিন।' : 'Enter a valid phone number.');
      return;
    }
    if (!cleanArea || !cleanLine) {
      setAddrError(lang === 'bn' ? 'সম্পূর্ণ ঠিকানা লিখুন।' : 'Enter area and address.');
      return;
    }

    const newAddr: SavedAddress = {
      id: `addr-${Date.now()}`,
      label: clampString(addrLabel || 'Home', 40),
      recipientName: cleanRecipient,
      phone: cleanPhone,
      area: cleanArea,
      addressLine: cleanLine,
      isDefault: savedAddresses.length === 0,
    };

    await persistAddresses([...savedAddresses, newAddr], newAddr.isDefault ? cleanPhone : undefined);
    setAddrRecipient('');
    setAddrPhone('');
    setAddrArea('');
    setAddrLine('');
    setShowAddAddress(false);
  };

  const handleSetDefaultAddress = async (addrId: string) => {
    const next = savedAddresses.map((a) => ({ ...a, isDefault: a.id === addrId }));
    await persistAddresses(next);
  };

  const handleDeleteAddress = async (addrId: string) => {
    const remaining = savedAddresses.filter((a) => a.id !== addrId);
    if (remaining.length > 0 && !remaining.some((a) => a.isDefault)) {
      remaining[0] = { ...remaining[0], isDefault: true };
    }
    await persistAddresses(remaining);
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
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 pb-24 space-y-6">
      {/* Header */}
      <div className="bg-[#0B1F3A] text-white rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-md">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-[#EAB308] text-[#0B1F3A] flex items-center justify-center font-bold text-lg shrink-0">
            <UserIcon className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold">
              {user ? user.displayName || user.email : copy.profilePageTitle}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300">
              {user ? user.email : copy.profilePageSubtitle}
            </p>
          </div>
        </div>

        {!user && (
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="btn-tactile inline-flex items-center gap-2 px-5 py-2.5 bg-[#EAB308] text-[#0B1F3A] text-xs sm:text-sm font-bold rounded-lg hover:bg-[#CA8A04] shrink-0 cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            <span>{copy.signIn}</span>
          </button>
        )}
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            { id: 'overview', label: copy.profileTabOverview, icon: UserIcon },
            { id: 'addresses', label: `${copy.profileTabAddresses} (${savedAddresses.length})`, icon: MapPin },
            { id: 'wishlist', label: `${copy.profileTabWishlist} (${wishlistedProducts.length})`, icon: Heart },
            { id: 'orders', label: `${copy.profileTabOrders} (${myOrders.length})`, icon: ShoppingBag },
            { id: 'repairs', label: `${copy.profileTabRepairs} (${myRepairs.length})`, icon: Wrench },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`btn-tactile inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === tab.id
                  ? 'bg-[#0B1F3A] text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Overview Tab */}
      {subTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => setSubTab('orders')}
              className="card-interactive bg-white border border-slate-200 rounded-xl p-4 text-left cursor-pointer"
            >
              <p className="text-xs text-slate-500">{copy.profileTabOrders}</p>
              <p className="text-2xl font-bold font-mono-num text-[#0B1F3A] mt-1">
                {myOrders.length}
              </p>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('repairs')}
              className="card-interactive bg-white border border-slate-200 rounded-xl p-4 text-left cursor-pointer"
            >
              <p className="text-xs text-slate-500">{copy.profileTabRepairs}</p>
              <p className="text-2xl font-bold font-mono-num text-[#0B1F3A] mt-1">
                {myRepairs.length}
              </p>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('repairs')}
              className="card-interactive bg-white border border-slate-200 rounded-xl p-4 text-left cursor-pointer"
            >
              <p className="text-xs text-slate-500">{copy.warrantyActive}</p>
              <p className="text-2xl font-bold font-mono-num text-emerald-700 mt-1">
                {activeWarrantiesCount}
              </p>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('wishlist')}
              className="card-interactive bg-white border border-slate-200 rounded-xl p-4 text-left cursor-pointer"
            >
              <p className="text-xs text-slate-500">{copy.profileTabWishlist}</p>
              <p className="text-2xl font-bold font-mono-num text-rose-600 mt-1">
                {wishlistedProducts.length}
              </p>
            </button>
          </div>

          {!user && (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
              <p className="text-sm text-slate-600 max-w-md mx-auto">{copy.trackSectionSubtitle}</p>
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="btn-tactile inline-flex items-center gap-2 px-5 py-2.5 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>{copy.signIn}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Saved Addresses Tab */}
      {subTab === 'addresses' && (
        <div className="space-y-4">
          {!user ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
              <p className="text-sm text-slate-600">{copy.trackSectionSubtitle}</p>
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="btn-tactile inline-flex items-center gap-2 px-4 py-2 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>{copy.signIn}</span>
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-[#0B1F3A]">{copy.savedAddressesTitle}</h2>
                {savedAddresses.length < 10 && (
                  <button
                    type="button"
                    onClick={() => setShowAddAddress((v) => !v)}
                    className="btn-tactile inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{copy.addAddressBtn}</span>
                  </button>
                )}
              </div>

              {showAddAddress && (
                <form
                  onSubmit={handleCreateAddress}
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={addrLabel}
                      onChange={(e) => setAddrLabel(e.target.value)}
                      placeholder={copy.addressLabelField}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={addrRecipient}
                      onChange={(e) => setAddrRecipient(e.target.value)}
                      placeholder={user.displayName || copy.recipientNameField}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="tel"
                      required
                      maxLength={20}
                      value={addrPhone}
                      onChange={(e) => setAddrPhone(e.target.value)}
                      placeholder="017XXXXXXXX"
                      className="px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={addrArea}
                      onChange={(e) => setAddrArea(e.target.value)}
                      placeholder={copy.areaField}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      required
                      maxLength={200}
                      value={addrLine}
                      onChange={(e) => setAddrLine(e.target.value)}
                      placeholder={copy.fullAddressField}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  {addrError && <p className="text-xs text-red-600">{addrError}</p>}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddAddress(false)}
                      className="px-4 py-2 text-xs font-semibold border border-slate-300 rounded-lg cursor-pointer"
                    >
                      {copy.cancel}
                    </button>
                    <button
                      type="submit"
                      disabled={savingAddr}
                      className="btn-tactile px-4 py-2 text-xs font-bold bg-[#EAB308] text-[#0B1F3A] rounded-lg cursor-pointer"
                    >
                      {savingAddr ? '...' : copy.save}
                    </button>
                  </div>
                </form>
              )}

              {savedAddresses.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
                  {copy.noSavedAddresses}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {savedAddresses.map((addr) => (
                    <div
                      key={addr.id}
                      className={`bg-white border rounded-xl p-4 flex flex-col justify-between gap-3 ${
                        addr.isDefault ? 'border-[#0B1F3A]' : 'border-slate-200'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2 py-0.5 bg-slate-100 text-[#0B1F3A] text-xs font-bold rounded">
                            {addr.label}
                          </span>
                          {addr.isDefault && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {copy.defaultBadge}
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-bold text-slate-900">
                          {addr.recipientName} · <span className="font-mono-num">{addr.phone}</span>
                        </p>
                        <p className="text-xs text-slate-600">
                          {addr.addressLine}, {addr.area}
                        </p>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                        {!addr.isDefault ? (
                          <button
                            type="button"
                            disabled={savingAddr}
                            onClick={() => void handleSetDefaultAddress(addr.id)}
                            className="text-xs font-semibold text-[#0B1F3A] hover:underline cursor-pointer"
                          >
                            {copy.setAsDefault}
                          </button>
                        ) : (
                          <span />
                        )}
                        <button
                          type="button"
                          disabled={savingAddr}
                          onClick={() => void handleDeleteAddress(addr.id)}
                          aria-label="Delete address"
                          className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Wishlist Tab */}
      {subTab === 'wishlist' && (
        <div className="space-y-4">
          {wishlistedProducts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
              <Heart className="w-9 h-9 text-slate-300 mx-auto" />
              <p className="text-sm text-slate-600">{copy.emptyWishlist}</p>
              <button
                type="button"
                onClick={() => onNavigatePage('shop')}
                className="btn-tactile px-4 py-2 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg cursor-pointer"
              >
                {copy.viewAllShop}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {wishlistedProducts.map((product) => (
                <ProductCard
                  key={product.id}
                  lang={lang}
                  product={product}
                  deals={deals}
                  avgRating={ratingMap[product.id]?.avg || 5}
                  reviewCount={ratingMap[product.id]?.count || 0}
                  isWishlisted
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
      )}

      {/* Orders Tab */}
      {subTab === 'orders' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="text-lg font-bold text-[#0B1F3A]">
            {lang === 'bn' ? 'অনলাইন পণ্যের অর্ডার' : 'Online Product Orders'}
          </h2>
          {!user ? (
            <p className="text-sm text-slate-500">{copy.trackSectionSubtitle}</p>
          ) : myOrders.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <Package className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm text-slate-500">{copy.noOrdersYet}</p>
            </div>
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
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono-num font-bold text-[#0B1F3A]">
                            {order.orderCode}
                          </span>
                          <span>·</span>
                          <span className="font-semibold">
                            {lang === 'bn'
                              ? ORDER_STATUS_LABELS[order.status].bn
                              : ORDER_STATUS_LABELS[order.status].en}
                          </span>
                          {order.couponCode && (order.discountAmount || 0) > 0 && (
                            <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 font-mono-num text-[11px] font-bold rounded">
                              {order.couponCode} (-{formatBDT(order.discountAmount || 0)})
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-slate-800">{order.itemsSummary}</p>
                        <p className="text-xs text-slate-500">{order.address}</p>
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
      )}

      {/* Repairs & Warranty Tab */}
      {subTab === 'repairs' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="text-lg font-bold text-[#0B1F3A]">
            {lang === 'bn' ? 'সার্ভিসিং ও ওয়ারেন্টি স্ট্যাটাস' : 'Repair Tickets & Warranty'}
          </h2>
          {!user ? (
            <p className="text-sm text-slate-500">{copy.trackSectionSubtitle}</p>
          ) : myRepairs.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">{copy.noRepairsYet}</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {myRepairs.map((ticket) => {
                const stepIdx = REPAIR_STEPS.indexOf(
                  ticket.status as (typeof REPAIR_STEPS)[number]
                );
                const daysLeft = getWarrantyDaysLeft(ticket.warrantyExpiresAt);
                const expired = daysLeft !== null && daysLeft < 0;
                return (
                  <div key={ticket.id} className="py-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-4">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono-num font-bold text-[#0B1F3A]">
                            {ticket.ticketCode}
                          </span>
                          <span>·</span>
                          <span className="font-semibold">
                            {lang === 'bn'
                              ? REPAIR_STATUS_LABELS[ticket.status].bn
                              : REPAIR_STATUS_LABELS[ticket.status].en}
                          </span>
                        </div>
                        <p className="text-sm font-medium text-slate-800">{ticket.deviceModel}</p>
                        <p className="text-xs text-slate-500 font-mono-num">
                          {ticket.preferredDate}
                        </p>
                        {(ticket.warrantyDays || 0) > 0 && ticket.warrantyExpiresAt && (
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
      )}
    </div>
  );
};
