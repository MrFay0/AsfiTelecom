import React, { useMemo, useState } from 'react';
import { collection, deleteDoc, doc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { Smartphone, Trash2, CheckCircle2 } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { OPERATOR_LABELS, PACK_TYPE_LABELS, t } from '../../i18n/translations';
import {
  clampPositiveNumber,
  clampString,
  DATE_REGEX,
  formatBDT,
  PHONE_REGEX,
  todayIsoDate,
  type Language,
  type Recharge,
  type RechargePackType,
  type TelecomOperator,
} from '../../types';

interface FlexiloadTabProps {
  lang: Language;
  recharges: Recharge[];
  onChanged: () => void;
}

export const FlexiloadTab: React.FC<FlexiloadTabProps> = ({ lang, recharges, onChanged }) => {
  const copy = t(lang);
  const [operator, setOperator] = useState<TelecomOperator>('gp');
  const [packType, setPackType] = useState<RechargePackType>('flexiload');
  const [phone, setPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [amount, setAmount] = useState('');
  const [commission, setCommission] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'due'>('paid');
  const [syncToLedger, setSyncToLedger] = useState(true);
  const [occurredAt, setOccurredAt] = useState(todayIsoDate());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [filterOp, setFilterOp] = useState<'all' | TelecomOperator>('all');

  const todayStr = todayIsoDate();

  const metrics = useMemo(() => {
    const todayVolume = recharges
      .filter((r) => r.occurredAt === todayStr)
      .reduce((sum, r) => sum + r.amount, 0);
    const totalCommission = recharges.reduce((sum, r) => sum + (r.commission || 0), 0);
    const unpaidDue = recharges
      .filter((r) => r.paymentStatus === 'due')
      .reduce((sum, r) => sum + r.amount, 0);
    return { todayVolume, totalCommission, unpaidDue };
  }, [recharges, todayStr]);

  const filteredRecharges = useMemo(
    () => recharges.filter((r) => filterOp === 'all' || r.operator === filterOp),
    [recharges, filterOp]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanPhone = clampString(phone, 20);
    const cleanCustomer = clampString(customerName, 100);
    const cleanNotes = clampString(notes, 250);
    const numAmount = clampPositiveNumber(Number(amount) || 0, 1000000);
    const numCommission = clampPositiveNumber(Number(commission) || 0, 100000);

    if (!PHONE_REGEX.test(cleanPhone)) {
      setErrorMsg(
        lang === 'bn' ? 'সঠিক মোবাইল নম্বর লিখুন।' : 'Please enter a valid customer mobile number.'
      );
      return;
    }
    if (numAmount <= 0) {
      setErrorMsg(
        lang === 'bn' ? 'রিচার্জের পরিমাণ ০ এর বেশি হতে হবে।' : 'Amount must be greater than zero.'
      );
      return;
    }
    if (!DATE_REGEX.test(occurredAt)) {
      setErrorMsg(lang === 'bn' ? 'সঠিক তারিখ নির্বাচন করুন।' : 'Please select a valid date.');
      return;
    }
    if (paymentStatus === 'due' && syncToLedger && !cleanCustomer) {
      setErrorMsg(
        lang === 'bn'
          ? 'বাকি খাতায় যোগ করতে ক্রেতার নাম লিখুন।'
          : 'Enter customer name to also create a Due (Baki) entry.'
      );
      return;
    }

    setSaving(true);
    try {
      const batch = writeBatch(db);
      const rechargeRef = doc(collection(db, 'recharges'));
      batch.set(rechargeRef, {
        operator,
        packType,
        phone: cleanPhone,
        customerName: cleanCustomer,
        amount: numAmount,
        commission: numCommission,
        paymentStatus,
        notes: cleanNotes,
        occurredAt,
        createdAt: serverTimestamp(),
      });

      const opLabel = OPERATOR_LABELS[operator][lang];
      const packLabel = PACK_TYPE_LABELS[packType][lang];

      if (syncToLedger && paymentStatus === 'paid') {
        const txRef = doc(collection(db, 'transactions'));
        batch.set(txRef, {
          type: 'other_income',
          category: `flexiload_${operator}`,
          title: clampString(`${opLabel} ${packLabel} (${cleanPhone})`, 140),
          amount: numAmount,
          paymentMethod: 'cash',
          customerName: cleanCustomer || (lang === 'bn' ? 'রিচার্জ ক্রেতা' : 'Recharge Customer'),
          phone: cleanPhone,
          dueId: '',
          notes: cleanNotes,
          occurredAt,
          createdAt: serverTimestamp(),
        });
      } else if (syncToLedger && paymentStatus === 'due' && cleanCustomer) {
        const dueRef = doc(collection(db, 'dues'));
        batch.set(dueRef, {
          customerName: cleanCustomer,
          phone: cleanPhone,
          description: clampString(`${opLabel} ${packLabel} (${cleanPhone})`, 200),
          totalAmount: numAmount,
          paidAmount: 0,
          dueAmount: numAmount,
          status: 'unpaid',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      setPhone('');
      setCustomerName('');
      setAmount('');
      setCommission('');
      setNotes('');
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'recharges');
    } finally {
      setSaving(false);
    }
  };

  const handleMarkPaid = async (item: Recharge) => {
    try {
      await updateDoc(doc(db, 'recharges', item.id), {
        paymentStatus: 'paid',
      });
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `recharges/${item.id}`);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'recharges', id));
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `recharges/${id}`);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="card-interactive bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs font-medium text-slate-500">
            {lang === 'bn' ? 'আজকের ফ্লেক্সিলোড ও অফার' : "Today's Recharge Volume"}
          </p>
          <p className="text-2xl font-bold font-mono-num text-[#0B1F3A]">
            {formatBDT(metrics.todayVolume)}
          </p>
        </div>
        <div className="card-interactive bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs font-medium text-slate-500">
            {lang === 'bn' ? 'মোট কমিশন আয়' : 'Total Commission Earned'}
          </p>
          <p className="text-2xl font-bold font-mono-num text-emerald-700">
            {formatBDT(metrics.totalCommission)}
          </p>
        </div>
        <div className="card-interactive bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <p className="text-xs font-medium text-slate-500">
            {lang === 'bn' ? 'বাকি রিচার্জ পাওনা' : 'Unpaid Recharge Dues'}
          </p>
          <p className="text-2xl font-bold font-mono-num text-amber-700">
            {formatBDT(metrics.unpaidDue)}
          </p>
        </div>
      </div>

      {/* Add Recharge Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
      >
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Smartphone className="w-5 h-5 text-[#0B1F3A]" />
          <h2 className="text-lg font-bold text-[#0B1F3A]">{copy.tabFlexiload}</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'অপারেটর' : 'Operator'}
            </label>
            <select
              value={operator}
              onChange={(e) => setOperator(e.target.value as TelecomOperator)}
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            >
              {(Object.keys(OPERATOR_LABELS) as TelecomOperator[]).map((op) => (
                <option key={op} value={op}>
                  {OPERATOR_LABELS[op][lang]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'প্যাক / অফার' : 'Pack Type'}
            </label>
            <select
              value={packType}
              onChange={(e) => setPackType(e.target.value as RechargePackType)}
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            >
              {(Object.keys(PACK_TYPE_LABELS) as RechargePackType[]).map((pk) => (
                <option key={pk} value={pk}>
                  {PACK_TYPE_LABELS[pk][lang]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {copy.phoneNumber} *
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

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {copy.date}
            </label>
            <input
              type="date"
              required
              value={occurredAt}
              onChange={(e) => setOccurredAt(e.target.value)}
              className="w-full px-3 py-2.5 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'রিচার্জ টাকা (৳) *' : 'Amount (৳) *'}
            </label>
            <input
              type="number"
              required
              min={1}
              max={1000000}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="w-full px-3.5 py-2.5 text-sm font-mono-num font-semibold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'কমিশন (৳)' : 'Commission (৳)'}
            </label>
            <input
              type="number"
              min={0}
              max={100000}
              step="0.01"
              value={commission}
              onChange={(e) => setCommission(e.target.value)}
              placeholder="0"
              className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'পেমেন্ট' : 'Payment'}
            </label>
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-lg">
              {(['paid', 'due'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setPaymentStatus(st)}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    paymentStatus === st
                      ? 'bg-[#0B1F3A] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st === 'paid'
                    ? lang === 'bn'
                      ? 'নগদ পরিশোধ'
                      : 'Paid'
                    : lang === 'bn'
                    ? 'বাকি (Baki)'
                    : 'Due'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {copy.customerName} {paymentStatus === 'due' && syncToLedger ? '*' : ''}
            </label>
            <input
              type="text"
              maxLength={100}
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder={lang === 'bn' ? 'ক্রেতার নাম (ঐচ্ছিক)' : 'Customer name'}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="flex flex-wrap items-center gap-4 flex-1">
            <input
              type="text"
              maxLength={250}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={lang === 'bn' ? 'অফার কোড বা নোট (ঐচ্ছিক)' : 'Offer details / note'}
              className="w-full sm:w-64 px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={syncToLedger}
                onChange={(e) => setSyncToLedger(e.target.checked)}
                className="rounded border-slate-300 text-[#0B1F3A] focus:ring-[#EAB308]"
              />
              <span>
                {paymentStatus === 'paid'
                  ? lang === 'bn'
                    ? 'দোকান ক্যাশ খাতায় আয় হিসেবে যোগ করুন'
                    : 'Also record in Shop Income Ledger'
                  : lang === 'bn'
                  ? 'ক্রেতার বাকি (Baki) খাতায় যোগ করুন'
                  : 'Also add to Customer Due (Baki) ledger'}
              </span>
            </label>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 bg-[#EAB308] text-[#0B1F3A] text-sm font-bold rounded-lg hover:bg-[#CA8A04] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {saving
              ? lang === 'bn'
                ? 'সেভ হচ্ছে...'
                : 'Saving...'
              : lang === 'bn'
              ? 'রিচার্জ সেভ করুন'
              : 'Save Recharge'}
          </button>
        </div>

        {errorMsg && (
          <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {errorMsg}
          </p>
        )}
      </form>

      {/* Recharge Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setFilterOp('all')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                filterOp === 'all' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600'
              }`}
            >
              {lang === 'bn' ? 'সকল' : 'All'}
            </button>
            {(Object.keys(OPERATOR_LABELS) as TelecomOperator[]).map((op) => (
              <button
                key={op}
                type="button"
                onClick={() => setFilterOp(op)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  filterOp === op ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600'
                }`}
              >
                {OPERATOR_LABELS[op][lang]}
              </button>
            ))}
          </div>
          <span className="text-xs font-mono-num text-slate-500">
            {filteredRecharges.length} {lang === 'bn' ? 'টি এন্ট্রি' : 'entries'}
          </span>
        </div>

        {filteredRecharges.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">
            {lang === 'bn' ? 'কোনো রিচার্জ তথ্য পাওয়া যায়নি।' : 'No Flexiload entries recorded yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">{copy.date}</th>
                  <th className="py-3 px-4">{lang === 'bn' ? 'অপারেটর ও প্যাক' : 'Operator & Pack'}</th>
                  <th className="py-3 px-4">{copy.phoneNumber}</th>
                  <th className="py-3 px-4 text-right">{lang === 'bn' ? 'টাকা' : 'Amount'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'bn' ? 'কমিশন' : 'Comm.'}</th>
                  <th className="py-3 px-4">{lang === 'bn' ? 'অবস্থা' : 'Status'}</th>
                  <th className="py-3 px-4 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredRecharges.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                      {item.occurredAt}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">
                        {OPERATOR_LABELS[item.operator][lang]} · {PACK_TYPE_LABELS[item.packType][lang]}
                      </div>
                      {item.notes && <div className="text-xs text-slate-500">{item.notes}</div>}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-mono-num text-slate-800">{item.phone}</div>
                      {item.customerName && (
                        <div className="text-xs text-slate-500">{item.customerName}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-bold text-[#0B1F3A]">
                      {formatBDT(item.amount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-emerald-700 font-semibold">
                      +{formatBDT(item.commission)}
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold">
                      <span
                        className={
                          item.paymentStatus === 'paid' ? 'text-emerald-700' : 'text-amber-700'
                        }
                      >
                        {item.paymentStatus === 'paid'
                          ? lang === 'bn'
                            ? 'পরিশোধিত'
                            : 'Paid'
                          : lang === 'bn'
                          ? 'বাকি'
                          : 'Due'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {item.paymentStatus === 'due' && (
                          <button
                            type="button"
                            onClick={() => void handleMarkPaid(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 text-white text-xs font-bold rounded hover:bg-emerald-700 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{lang === 'bn' ? 'পরিশোধ' : 'Mark Paid'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDelete(item.id)}
                          aria-label="Delete recharge"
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
    </div>
  );
};
