import React, { useMemo, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp } from 'firebase/firestore';
import { Calculator, Trash2, CheckCircle2 } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { t } from '../../i18n/translations';
import {
  clampPositiveNumber,
  clampString,
  DATE_REGEX,
  formatBDT,
  todayIsoDate,
  type CashClosing,
  type Language,
  type Transaction,
} from '../../types';

interface CashClosingTabProps {
  lang: Language;
  userEmail: string;
  isBootstrappedOwner: boolean;
  transactions: Transaction[];
  cashClosings: CashClosing[];
  onChanged: () => void;
}

export const CashClosingTab: React.FC<CashClosingTabProps> = ({
  lang,
  userEmail,
  isBootstrappedOwner,
  transactions,
  cashClosings,
  onChanged,
}) => {
  const copy = t(lang);
  const [closingDate, setClosingDate] = useState(todayIsoDate());
  const [openingCash, setOpeningCash] = useState('0');
  const [countedCash, setCountedCash] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const daySummary = useMemo(() => {
    const dayTx = transactions.filter((tx) => tx.occurredAt === closingDate);
    const cashInflows = dayTx
      .filter((tx) => tx.type !== 'expense' && tx.paymentMethod === 'cash')
      .reduce((sum, tx) => sum + tx.amount, 0);
    const cashExpenses = dayTx
      .filter((tx) => tx.type === 'expense' && tx.paymentMethod === 'cash')
      .reduce((sum, tx) => sum + tx.amount, 0);
    const bkashTotal = dayTx
      .filter((tx) => tx.type !== 'expense' && tx.paymentMethod === 'bkash')
      .reduce((sum, tx) => sum + tx.amount, 0);
    const nagadTotal = dayTx
      .filter((tx) => tx.type !== 'expense' && tx.paymentMethod === 'nagad')
      .reduce((sum, tx) => sum + tx.amount, 0);
    return { cashInflows, cashExpenses, bkashTotal, nagadTotal };
  }, [transactions, closingDate]);

  const numOpening = clampPositiveNumber(Number(openingCash) || 0);
  const numCounted = clampPositiveNumber(Number(countedCash) || 0);
  const expectedCash = Math.round((numOpening + daySummary.cashInflows - daySummary.cashExpenses) * 100) / 100;
  const variance = Math.round((numCounted - expectedCash) * 100) / 100;

  const handleSaveClosing = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!DATE_REGEX.test(closingDate)) {
      setErrorMsg(lang === 'bn' ? 'সঠিক তারিখ নির্বাচন করুন।' : 'Please select a valid closing date.');
      return;
    }
    if (countedCash.trim() === '') {
      setErrorMsg(
        lang === 'bn' ? 'হাতে গণনাকৃত নগদ টাকার পরিমাণ লিখুন।' : 'Please enter counted physical cash.'
      );
      return;
    }

    setSaving(true);
    try {
      await addDoc(collection(db, 'cashClosings'), {
        closingDate,
        openingCash: numOpening,
        cashInflows: clampPositiveNumber(daySummary.cashInflows),
        cashExpenses: clampPositiveNumber(daySummary.cashExpenses),
        expectedCash,
        countedCash: numCounted,
        variance,
        bkashTotal: clampPositiveNumber(daySummary.bkashTotal),
        nagadTotal: clampPositiveNumber(daySummary.nagadTotal),
        notes: clampString(notes, 300),
        closedByEmail: clampString(userEmail, 160),
        createdAt: serverTimestamp(),
      });
      setCountedCash('');
      setNotes('');
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'cashClosings');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClosing = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'cashClosings', id));
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `cashClosings/${id}`);
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSaveClosing}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Calculator className="w-5 h-5 text-[#0B1F3A]" />
            <h2 className="text-lg font-bold text-[#0B1F3A]">{copy.tabClosing}</h2>
          </div>
          <input
            type="date"
            required
            value={closingDate}
            onChange={(e) => setClosingDate(e.target.value)}
            className="px-3 py-1.5 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
          />
        </div>

        {/* Live Drawer Calculation Summary */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-0.5">
            <p className="text-xs text-slate-500">
              {lang === 'bn' ? 'নগদ আয় (+)' : 'Cash Inflows (+)'}
            </p>
            <p className="text-base font-bold font-mono-num text-emerald-700">
              {formatBDT(daySummary.cashInflows)}
            </p>
          </div>
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-0.5">
            <p className="text-xs text-slate-500">
              {lang === 'bn' ? 'নগদ খরচ (-)' : 'Cash Expenses (-)'}
            </p>
            <p className="text-base font-bold font-mono-num text-red-600">
              {formatBDT(daySummary.cashExpenses)}
            </p>
          </div>
          <div className="p-3.5 rounded-lg bg-[#0B1F3A] text-white space-y-0.5">
            <p className="text-xs text-slate-300">
              {lang === 'bn' ? 'প্রত্যাশিত ক্যাশ' : 'Expected Cash'}
            </p>
            <p className="text-base font-bold font-mono-num text-[#EAB308]">
              {formatBDT(expectedCash)}
            </p>
          </div>
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-0.5">
            <p className="text-xs text-slate-500">bKash</p>
            <p className="text-base font-bold font-mono-num text-[#0B1F3A]">
              {formatBDT(daySummary.bkashTotal)}
            </p>
          </div>
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-0.5">
            <p className="text-xs text-slate-500">Nagad</p>
            <p className="text-base font-bold font-mono-num text-[#0B1F3A]">
              {formatBDT(daySummary.nagadTotal)}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'সকালের ক্যাশ (Opening ৳)' : 'Opening Cash (৳)'}
            </label>
            <input
              type="number"
              min={0}
              max={10000000}
              value={openingCash}
              onChange={(e) => setOpeningCash(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'বাস্তব গণনাকৃত ক্যাশ (৳) *' : 'Counted Cash in Drawer (৳) *'}
            </label>
            <input
              type="number"
              required
              min={0}
              max={10000000}
              value={countedCash}
              onChange={(e) => setCountedCash(e.target.value)}
              placeholder={String(Math.max(0, Math.round(expectedCash)))}
              className="w-full px-3.5 py-2.5 text-sm font-mono-num font-bold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'পার্থক্য (Variance)' : 'Reconciliation Variance'}
            </label>
            <div
              className={`px-3.5 py-2.5 text-sm font-mono-num font-bold rounded-lg border ${
                countedCash === ''
                  ? 'bg-slate-50 border-slate-200 text-slate-500'
                  : variance === 0
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : variance > 0
                  ? 'bg-sky-50 border-sky-200 text-sky-700'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {countedCash === ''
                ? '—'
                : variance === 0
                ? lang === 'bn'
                  ? '৳0 (সঠিক হিসাব)'
                  : '৳0 (Exact Match)'
                : `${variance > 0 ? '+' : '-'}${formatBDT(Math.abs(variance))} (${
                    variance > 0
                      ? lang === 'bn'
                        ? 'বেশি'
                        : 'Over'
                      : lang === 'bn'
                      ? 'কম'
                      : 'Short'
                  })`}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <input
            type="text"
            maxLength={300}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={
              lang === 'bn' ? 'ক্লোজিং নোট বা পার্থক্যের কারণ (ঐচ্ছিক)' : 'Closing remarks (optional)'
            }
            className="flex-1 min-w-[220px] px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
          />

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-6 py-2.5 bg-[#EAB308] text-[#0B1F3A] text-sm font-bold rounded-lg hover:bg-[#CA8A04] disabled:opacity-60 transition-colors cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {saving
                ? lang === 'bn'
                  ? 'সেভ হচ্ছে...'
                  : 'Saving...'
                : lang === 'bn'
                ? 'দিনের ক্যাশ ক্লোজ করুন'
                : 'Submit Daily Closing'}
            </span>
          </button>
        </div>

        {errorMsg && (
          <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {errorMsg}
          </p>
        )}
      </form>

      {/* Historical Cash Closings */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-base font-bold text-[#0B1F3A]">
            {lang === 'bn' ? 'পূর্ববর্তী ক্যাশ ক্লোজিং ইতিহাস' : 'Cash Closing Audit Log'}
          </h3>
          <span className="text-xs font-mono-num text-slate-500">
            {cashClosings.length} {lang === 'bn' ? 'টি রেকর্ড' : 'records'}
          </span>
        </div>

        {cashClosings.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">
            {lang === 'bn'
              ? 'এখনো কোনো দৈনিক ক্যাশ ক্লোজিং সংরক্ষণ করা হয়নি।'
              : 'No daily cash closings recorded yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">{copy.date}</th>
                  <th className="py-3 px-4 text-right">{lang === 'bn' ? 'প্রত্যাশিত' : 'Expected'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'bn' ? 'গণনাকৃত' : 'Counted'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'bn' ? 'পার্থক্য' : 'Variance'}</th>
                  <th className="py-3 px-4 text-right">bKash / Nagad</th>
                  <th className="py-3 px-4">{lang === 'bn' ? 'ক্লোজ করেছেন' : 'Closed By'}</th>
                  {isBootstrappedOwner && <th className="py-3 px-4 text-right"></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {cashClosings.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono-num text-xs text-slate-700 whitespace-nowrap">
                      {row.closingDate}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-slate-700">
                      {formatBDT(row.expectedCash)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-bold text-[#0B1F3A]">
                      {formatBDT(row.countedCash)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono-num font-bold ${
                        row.variance === 0
                          ? 'text-emerald-700'
                          : row.variance > 0
                          ? 'text-sky-700'
                          : 'text-red-600'
                      }`}
                    >
                      {row.variance === 0
                        ? '৳0'
                        : `${row.variance > 0 ? '+' : '-'}${formatBDT(Math.abs(row.variance))}`}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-600">
                      {formatBDT(row.bkashTotal)} / {formatBDT(row.nagadTotal)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <div className="truncate max-w-[160px]">{row.closedByEmail}</div>
                      {row.notes && <div className="text-slate-400 truncate max-w-[160px]">{row.notes}</div>}
                    </td>
                    {isBootstrappedOwner && (
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => void handleDeleteClosing(row.id)}
                          aria-label="Delete cash closing"
                          className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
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
