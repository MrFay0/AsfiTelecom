import React, { useMemo, useState } from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { Trash2, Receipt } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { EXPENSE_CATEGORIES, PAYMENT_METHOD_LABELS, t } from '../../i18n/translations';
import {
  clampPositiveNumber,
  clampString,
  DATE_REGEX,
  formatBDT,
  todayIsoDate,
  type Language,
  type Transaction,
} from '../../types';

interface ExpensesTabProps {
  lang: Language;
  transactions: Transaction[];
  onChanged: () => void;
  onDeleteTransaction: (txId: string) => void;
}

export const ExpensesTab: React.FC<ExpensesTabProps> = ({
  lang,
  transactions,
  onChanged,
  onDeleteTransaction,
}) => {
  const copy = t(lang);
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0].key);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'cash' | 'bkash' | 'nagad'>('cash');
  const [occurredAt, setOccurredAt] = useState(todayIsoDate());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const expenses = useMemo(
    () => transactions.filter((tx) => tx.type === 'expense'),
    [transactions]
  );

  const totalExpense = useMemo(
    () => expenses.reduce((sum, tx) => sum + tx.amount, 0),
    [expenses]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanTitle = clampString(title, 140);
    const numAmount = clampPositiveNumber(Number(amount) || 0);

    if (!cleanTitle) {
      setErrorMsg(lang === 'bn' ? 'খরচের বিবরণ লিখুন।' : 'Please enter an expense description.');
      return;
    }
    if (numAmount <= 0) {
      setErrorMsg(lang === 'bn' ? 'সঠিক টাকার পরিমাণ লিখুন।' : 'Amount must be greater than zero.');
      return;
    }
    if (!DATE_REGEX.test(occurredAt)) {
      setErrorMsg(lang === 'bn' ? 'সঠিক তারিখ বাছাই করুন।' : 'Please select a valid date.');
      return;
    }

    setSaving(true);
    try {
      await addDoc(collection(db, 'transactions'), {
        type: 'expense',
        category: clampString(category, 60),
        title: cleanTitle,
        amount: numAmount,
        paymentMethod: method,
        customerName: '',
        phone: '',
        dueId: '',
        notes: clampString(notes, 300),
        occurredAt,
        createdAt: serverTimestamp(),
      });
      setTitle('');
      setAmount('');
      setNotes('');
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'transactions');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Receipt className="w-5 h-5 text-[#0B1F3A]" />
            <h2 className="text-lg font-bold text-[#0B1F3A]">{copy.addExpenseTitle}</h2>
          </div>
          <div className="text-sm">
            <span className="text-slate-500 mr-2">{copy.kpiTotalExpenses}:</span>
            <span className="font-bold font-mono-num text-red-600">
              {formatBDT(totalExpense)}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {copy.expenseCategory}
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {lang === 'bn' ? c.bn : c.en}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {copy.expenseTitle}
            </label>
            <input
              type="text"
              required
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                lang === 'bn'
                  ? 'যেমন: ডিসপ্লে ও চার্জিং পোর্ট পার্টস ক্রয়'
                  : 'e.g. Bought replacement screens & charging ICs'
              }
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {copy.unitPrice}
            </label>
            <input
              type="number"
              required
              min={1}
              max={10000000}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="w-full px-3.5 py-2.5 text-sm font-mono-num font-semibold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {copy.paymentMethod}
            </label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as 'cash' | 'bkash' | 'nagad')}
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            >
              {(['cash', 'bkash', 'nagad'] as const).map((m) => (
                <option key={m} value={m}>
                  {lang === 'bn' ? PAYMENT_METHOD_LABELS[m].bn : PAYMENT_METHOD_LABELS[m].en}
                </option>
              ))}
            </select>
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

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {lang === 'bn' ? 'নোট (ঐচ্ছিক)' : 'Notes (Optional)'}
            </label>
            <input
              type="text"
              maxLength={300}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />
          </div>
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
            className="px-6 py-2.5 bg-[#0B1F3A] text-white text-sm font-bold rounded-lg hover:bg-[#132B4D] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {saving ? (lang === 'bn' ? 'সেভ হচ্ছে...' : 'Saving...') : copy.saveExpenseBtn}
          </button>
        </div>
      </form>

      {/* Expenses Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-base font-bold text-[#0B1F3A]">
            {lang === 'bn' ? 'খরচের খাতা' : 'Expense History'}
          </h3>
          <span className="text-xs font-mono-num text-slate-500">
            {expenses.length} {lang === 'bn' ? 'টি এন্ট্রি' : 'entries'}
          </span>
        </div>

        {expenses.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">
            {lang === 'bn' ? 'কোনো খরচ যোগ করা হয়নি।' : 'No expense entries recorded yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">{copy.date}</th>
                  <th className="py-3 px-4">{copy.expenseCategory}</th>
                  <th className="py-3 px-4">{copy.expenseTitle}</th>
                  <th className="py-3 px-4">{copy.paymentMethod}</th>
                  <th className="py-3 px-4 text-right">{copy.unitPrice}</th>
                  <th className="py-3 px-4 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {expenses.map((tx) => {
                  const catMeta = EXPENSE_CATEGORIES.find((c) => c.key === tx.category);
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                        {tx.occurredAt}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-700">
                        {catMeta ? (lang === 'bn' ? catMeta.bn : catMeta.en) : tx.category}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-900">{tx.title}</td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {lang === 'bn'
                          ? PAYMENT_METHOD_LABELS[tx.paymentMethod].bn
                          : PAYMENT_METHOD_LABELS[tx.paymentMethod].en}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-bold text-red-600 whitespace-nowrap">
                        -{formatBDT(tx.amount)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteTransaction(tx.id)}
                          aria-label="Delete expense"
                          className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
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
  );
};
