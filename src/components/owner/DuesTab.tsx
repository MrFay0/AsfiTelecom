import React, { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Search, Trash2, CheckCircle2, Banknote, MessageCircle, Copy, Check } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { DUE_STATUS_LABELS, PAYMENT_METHOD_LABELS, t } from '../../i18n/translations';
import {
  buildCustomerWhatsAppUrl,
  copyTextToClipboard,
  formatDueReceiptText,
} from '../../utils/whatsapp';
import {
  clampPositiveNumber,
  clampString,
  formatBDT,
  PHONE_REGEX,
  todayIsoDate,
  type CustomerDue,
  type DueStatus,
  type Language,
} from '../../types';

interface DuesTabProps {
  lang: Language;
  dues: CustomerDue[];
  onChanged: () => void;
}

export const DuesTab: React.FC<DuesTabProps> = ({ lang, dues, onChanged }) => {
  const copy = t(lang);
  const [filterStatus, setFilterStatus] = useState<'all' | DueStatus>('all');
  const [search, setSearch] = useState('');

  // Add New Due Form
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [description, setDescription] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [paidAmount, setPaidAmount] = useState('0');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Collect Payment Modal
  const [collectingDue, setCollectingDue] = useState<CustomerDue | null>(null);
  const [collectAmount, setCollectAmount] = useState('');
  const [collectMethod, setCollectMethod] = useState<'cash' | 'bkash' | 'nagad'>('cash');
  const [collecting, setCollecting] = useState(false);
  const [collectError, setCollectError] = useState('');
  const [lastCollectedReceipt, setLastCollectedReceipt] = useState<{
    phone: string;
    text: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    }
  };

  const filteredDues = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dues
      .filter((d) => filterStatus === 'all' || d.status === filterStatus)
      .filter(
        (d) =>
          !q ||
          d.customerName.toLowerCase().includes(q) ||
          d.phone.toLowerCase().includes(q) ||
          d.description.toLowerCase().includes(q)
      );
  }, [dues, filterStatus, search]);

  const totalOutstanding = useMemo(
    () => dues.reduce((sum, d) => sum + (d.dueAmount || 0), 0),
    [dues]
  );

  const handleAddDue = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanName = clampString(customerName, 100);
    const cleanPhone = clampString(phone, 20);
    const cleanDesc = clampString(description, 200);
    const numTotal = clampPositiveNumber(Number(totalAmount) || 0);
    const numPaid = clampPositiveNumber(Number(paidAmount) || 0, numTotal);
    const numDue = Math.max(0, numTotal - numPaid);

    if (!cleanName || !cleanDesc) {
      setErrorMsg(lang === 'bn' ? 'নাম ও বিবরণ লিখুন।' : 'Customer name and description are required.');
      return;
    }
    if (!PHONE_REGEX.test(cleanPhone)) {
      setErrorMsg(lang === 'bn' ? 'সঠিক মোবাইল নম্বর লিখুন।' : 'Please enter a valid mobile number.');
      return;
    }
    if (numTotal <= 0) {
      setErrorMsg(lang === 'bn' ? 'সঠিক টাকার পরিমাণ লিখুন।' : 'Total amount must be greater than zero.');
      return;
    }

    const status: DueStatus = numDue === 0 ? 'settled' : numPaid > 0 ? 'partial' : 'unpaid';

    setSaving(true);
    try {
      await addDoc(collection(db, 'dues'), {
        customerName: cleanName,
        phone: cleanPhone,
        description: cleanDesc,
        totalAmount: numTotal,
        paidAmount: numPaid,
        dueAmount: numDue,
        status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCustomerName('');
      setPhone('');
      setDescription('');
      setTotalAmount('');
      setPaidAmount('0');
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'dues');
    } finally {
      setSaving(false);
    }
  };

  const handleCollectPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectingDue) return;
    setCollectError('');

    const pay = clampPositiveNumber(Number(collectAmount) || 0);
    if (pay <= 0 || pay > collectingDue.dueAmount) {
      setCollectError(
        lang === 'bn'
          ? `১ টাকা থেকে ${formatBDT(collectingDue.dueAmount)} এর মধ্যে পরিমাণ লিখুন।`
          : `Enter an amount between ৳1 and ${formatBDT(collectingDue.dueAmount)}.`
      );
      return;
    }

    const newPaid = clampPositiveNumber(collectingDue.paidAmount + pay, collectingDue.totalAmount);
    const newDue = Math.max(0, collectingDue.totalAmount - newPaid);
    const newStatus: DueStatus = newDue === 0 ? 'settled' : 'partial';

    setCollecting(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'dues', collectingDue.id), {
        paidAmount: newPaid,
        dueAmount: newDue,
        status: newStatus,
        updatedAt: serverTimestamp(),
      });

      const txRef = doc(collection(db, 'transactions'));
      batch.set(txRef, {
        type: 'due_collection',
        category: 'due_collection',
        title: clampString(
          `${lang === 'bn' ? 'বাকি আদায়' : 'Due Collection'}: ${collectingDue.customerName}`,
          140
        ),
        amount: pay,
        paymentMethod: collectMethod,
        customerName: collectingDue.customerName,
        phone: collectingDue.phone,
        dueId: collectingDue.id,
        notes: collectingDue.description.slice(0, 300),
        occurredAt: todayIsoDate(),
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      const updatedSnapshot: CustomerDue = {
        ...collectingDue,
        paidAmount: newPaid,
        dueAmount: newDue,
        status: newStatus,
      };
      setLastCollectedReceipt({
        phone: collectingDue.phone,
        text: formatDueReceiptText(lang, updatedSnapshot, pay),
      });
      setCollectingDue(null);
      setCollectAmount('');
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `dues/${collectingDue.id}`);
    } finally {
      setCollecting(false);
    }
  };

  const handleDeleteDue = async (dueId: string) => {
    try {
      await deleteDoc(doc(db, 'dues', dueId));
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `dues/${dueId}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Add Customer Due Form */}
      <form
        onSubmit={handleAddDue}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-3">
          <h2 className="text-lg font-bold text-[#0B1F3A]">{copy.addDueTitle}</h2>
          <div className="text-sm">
            <span className="text-slate-500 mr-2">{copy.kpiTotalDue}:</span>
            <span className="font-bold font-mono-num text-amber-700">
              {formatBDT(totalOutstanding)}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <input
            type="text"
            required
            maxLength={100}
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
            placeholder={copy.customerName}
            className="px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
          />
          <input
            type="tel"
            required
            maxLength={20}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="017XXXXXXXX"
            className="px-3.5 py-2.5 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
          />
          <input
            type="text"
            required
            maxLength={200}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={lang === 'bn' ? 'পণ্য বা সার্ভিসিং বিবরণ' : 'Item / repair description'}
            className="px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
          />
          <input
            type="number"
            required
            min={1}
            max={10000000}
            value={totalAmount}
            onChange={(e) => setTotalAmount(e.target.value)}
            placeholder={lang === 'bn' ? 'মোট বিল (৳)' : 'Total Bill (৳)'}
            className="px-3.5 py-2.5 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
          />
          <input
            type="number"
            min={0}
            max={10000000}
            value={paidAmount}
            onChange={(e) => setPaidAmount(e.target.value)}
            placeholder={lang === 'bn' ? 'আগে জমা (৳)' : 'Initial Paid (৳)'}
            className="px-3.5 py-2.5 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
          />
        </div>

        {errorMsg && (
          <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {errorMsg}
          </p>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 bg-[#0B1F3A] text-white text-sm font-semibold rounded-lg hover:bg-[#132B4D] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {saving ? (lang === 'bn' ? 'সেভ হচ্ছে...' : 'Saving...') : copy.addDueTitle}
          </button>
        </div>
      </form>

      {lastCollectedReceipt && (
        <div className="animate-modal-in bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              {lang === 'bn'
                ? 'বাকি টাকা জমা হয়েছে। ক্রেতাকে হোয়াটসঅ্যাপ রসিদ পাঠান:'
                : 'Due payment collected. Share receipt with customer:'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={buildCustomerWhatsAppUrl(
                lastCollectedReceipt.phone,
                lastCollectedReceipt.text
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white text-xs font-bold rounded-lg hover:bg-emerald-700"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>{copy.shareWhatsappReceipt}</span>
            </a>
            <button
              type="button"
              onClick={() => void handleCopy('last-due', lastCollectedReceipt.text)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-emerald-300 text-emerald-800 text-xs font-semibold rounded-lg hover:bg-emerald-100/50 cursor-pointer"
            >
              {copiedId === 'last-due' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedId === 'last-due' ? copy.copiedText : copy.copyText}</span>
            </button>
          </div>
        </div>
      )}

      {/* Due Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-lg w-fit">
            {(['all', 'unpaid', 'partial', 'settled'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setFilterStatus(status)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  filterStatus === status
                    ? 'bg-white text-[#0B1F3A] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {status === 'all'
                  ? lang === 'bn'
                    ? 'সকল'
                    : 'All'
                  : lang === 'bn'
                  ? DUE_STATUS_LABELS[status].bn
                  : DUE_STATUS_LABELS[status].en}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={lang === 'bn' ? 'নাম বা নম্বর খুঁজুন...' : 'Search name or phone...'}
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />
          </div>
        </div>

        {filteredDues.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">
            {lang === 'bn' ? 'কোনো বাকি হিসাব পাওয়া যায়নি।' : 'No customer due records found.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">{copy.customerName}</th>
                  <th className="py-3 px-4">{lang === 'bn' ? 'বিবরণ' : 'Description'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'bn' ? 'মোট বিল' : 'Total'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'bn' ? 'জমা' : 'Paid'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'bn' ? 'বাকি' : 'Due'}</th>
                  <th className="py-3 px-4">{lang === 'bn' ? 'অবস্থা' : 'Status'}</th>
                  <th className="py-3 px-4 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredDues.map((due) => (
                  <tr key={due.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{due.customerName}</div>
                      <div className="text-xs font-mono-num text-slate-500">{due.phone}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{due.description}</td>
                    <td className="py-3 px-4 text-right font-mono-num text-slate-700">
                      {formatBDT(due.totalAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-emerald-700">
                      {formatBDT(due.paidAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-bold text-amber-700">
                      {formatBDT(due.dueAmount)}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold">
                      <span
                        className={
                          due.status === 'settled'
                            ? 'text-emerald-700'
                            : due.status === 'partial'
                            ? 'text-amber-700'
                            : 'text-red-600'
                        }
                      >
                        {lang === 'bn'
                          ? DUE_STATUS_LABELS[due.status].bn
                          : DUE_STATUS_LABELS[due.status].en}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {due.dueAmount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setCollectingDue(due);
                              setCollectAmount(String(due.dueAmount));
                              setCollectError('');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#EAB308] text-[#0B1F3A] text-xs font-bold rounded-lg hover:bg-[#CA8A04] transition-colors cursor-pointer"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            <span>{copy.collectDueBtn}</span>
                          </button>
                        )}
                        <a
                          href={buildCustomerWhatsAppUrl(
                            due.phone,
                            formatDueReceiptText(lang, due)
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={copy.shareWhatsappReceipt}
                          className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded cursor-pointer"
                        >
                          <MessageCircle className="w-4 h-4" />
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleCopy(due.id, formatDueReceiptText(lang, due))}
                          title={copy.copyText}
                          className="p-1.5 text-slate-400 hover:text-[#0B1F3A] rounded cursor-pointer"
                        >
                          {copiedId === due.id ? (
                            <Check className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteDue(due.id)}
                          aria-label="Delete due record"
                          className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Collect Payment Modal */}
      {collectingDue && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCollectPayment}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="space-y-1">
              <h3 className="text-lg font-bold text-[#0B1F3A]">{copy.collectModalTitle}</h3>
              <p className="text-sm text-slate-600">
                {collectingDue.customerName} ·{' '}
                <span className="font-mono-num">{collectingDue.phone}</span>
              </p>
              <p className="text-xs text-slate-500">
                {lang === 'bn' ? 'বর্তমান বাকি:' : 'Remaining due:'}{' '}
                <span className="font-bold font-mono-num text-amber-700">
                  {formatBDT(collectingDue.dueAmount)}
                </span>
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {copy.paymentToCollect}
              </label>
              <input
                type="number"
                required
                min={1}
                max={collectingDue.dueAmount}
                value={collectAmount}
                onChange={(e) => setCollectAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono-num font-bold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {copy.paymentMethod}
              </label>
              <select
                value={collectMethod}
                onChange={(e) => setCollectMethod(e.target.value as 'cash' | 'bkash' | 'nagad')}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
              >
                {(['cash', 'bkash', 'nagad'] as const).map((m) => (
                  <option key={m} value={m}>
                    {lang === 'bn' ? PAYMENT_METHOD_LABELS[m].bn : PAYMENT_METHOD_LABELS[m].en}
                  </option>
                ))}
              </select>
            </div>

            {collectError && (
              <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {collectError}
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setCollectingDue(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                {copy.cancel}
              </button>
              <button
                type="submit"
                disabled={collecting}
                className="inline-flex items-center gap-1.5 px-5 py-2 bg-emerald-600 text-white text-sm font-bold rounded-lg hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{collecting ? '...' : copy.confirmCollection}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
