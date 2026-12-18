import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType, signInWithGoogle } from '../../firebase';
import { SERVICE_CATEGORY_LABELS, SHOP_INFO, t } from '../../i18n/translations';
import {
  buildShopWhatsAppUrl,
  copyTextToClipboard,
  formatWhatsAppRepairInquiry,
} from '../../utils/whatsapp';
import {
  clampPositiveNumber,
  clampString,
  DATE_REGEX,
  formatBDT,
  generateShortCode,
  PHONE_REGEX,
  todayIsoDate,
  type Language,
  type RepairService,
  type ServiceCategory,
} from '../../types';

interface RepairsLocationPageProps {
  lang: Language;
  user: User | null;
  services: RepairService[];
  onRefreshCustomerHistory: () => void;
}

export const RepairsLocationPage: React.FC<RepairsLocationPageProps> = ({
  lang,
  user,
  services,
  onRefreshCustomerHistory,
}) => {
  const copy = t(lang);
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

  const activeServices = useMemo(() => services.filter((s) => s.active), [services]);
  const selectedServiceInfo = useMemo(
    () => activeServices.find((s) => s.category === repCategory) || null,
    [activeServices, repCategory]
  );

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
        lang === 'bn' ? 'ফোনের ব্র্যান্ড ও মডেল লিখুন।' : 'Please enter your phone brand & model.'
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

  return (
    <div className="pb-20">
      {/* Section 1: Servicing Rates & Booking Form */}
      <section className="py-10 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="space-y-2 max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-bold text-[#0B1F3A] balance-text">
              {copy.repairSectionTitle}
            </h1>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              {copy.repairSectionSubtitle}
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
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
                        <span>·</span>
                        <span>{lang === 'bn' ? srv.turnaroundBn : srv.turnaroundEn}</span>
                      </div>
                      <h2 className="text-base font-semibold text-[#0B1F3A]">
                        {lang === 'bn' ? srv.titleBn : srv.titleEn}
                      </h2>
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

            {/* Repair Booking Form */}
            <div className="lg:col-span-5 bg-[#0B1F3A] text-white rounded-xl p-6 sm:p-7 space-y-5 shadow-lg">
              <div className="space-y-1">
                <h2 className="text-xl font-bold">{copy.bookRepairTitle}</h2>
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
                  <p className="text-sm font-mono-num font-bold text-[#EAB308]">{repTicketCode}</p>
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
                      {repCopied ? (
                        <Check className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                      <span>{repCopied ? copy.copiedText : copy.copyText}</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Store Location & Verified Satellite Google Map */}
      <section id="location" className="py-12 bg-[#F8FAFC]">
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
                className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2.5 border border-slate-300 bg-white text-[#0B1F3A] text-xs font-bold rounded-lg hover:bg-slate-50 whitespace-nowrap"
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

            <div className="lg:col-span-8 rounded-xl overflow-hidden border border-slate-200 bg-slate-900 min-h-[340px] h-80 lg:h-96">
              <iframe
                title={lang === 'bn' ? SHOP_INFO.nameBn : SHOP_INFO.nameEn}
                src={SHOP_INFO.getMapEmbedUrl(lang)}
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                className="w-full h-full border-0"
                allowFullScreen
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
