import React, { useMemo, useState } from 'react';
import { collection, doc, increment, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Trash2, PlusCircle, MessageCircle, Copy, Check } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { PAYMENT_METHOD_LABELS, TRANSACTION_TYPE_LABELS, t } from '../../i18n/translations';
import {
  buildCustomerWhatsAppUrl,
  copyTextToClipboard,
  formatSaleReceiptText,
} from '../../utils/whatsapp';
import {
  clampPositiveNumber,
  clampString,
  DATE_REGEX,
  formatBDT,
  PHONE_REGEX,
  todayIsoDate,
  type Language,
  type PaymentMethod,
  type Product,
  type Transaction,
} from '../../types';

interface SalesPosTabProps {
  lang: Language;
  products: Product[];
  transactions: Transaction[];
  onChanged: () => void;
  onDeleteTransaction: (txId: string) => void;
}

export const SalesPosTab: React.FC<SalesPosTabProps> = ({
  lang,
  products,
  transactions,
  onChanged,
  onDeleteTransaction,
}) => {
  const copy = t(lang);
  const [entryType, setEntryType] = useState<'sale' | 'repair_income' | 'other_income'>('sale');
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [qty, setQty] = useState(1);
  const [totalAmount, setTotalAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState<'full' | 'partial' | 'due'>('full');
  const [method, setMethod] = useState<'cash' | 'bkash' | 'nagad'>('cash');
  const [paidNow, setPaidNow] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [occurredAt, setOccurredAt] = useState(todayIsoDate());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [lastSavedReceipt, setLastSavedReceipt] = useState<{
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

  const firestoreProducts = useMemo(
    () => products.filter((p) => !p.isPreviewOnly),
    [products]
  );

  const selectedProduct = useMemo(
    () => firestoreProducts.find((p) => p.id === selectedProductId) || null,
    [firestoreProducts, selectedProductId]
  );

  const handleSelectProduct = (prodId: string) => {
    setSelectedProductId(prodId);
    const found = firestoreProducts.find((p) => p.id === prodId);
    if (found) {
      setTitle(lang === 'bn' ? found.nameBn : found.nameEn);
      setTotalAmount(String(found.price * qty));
    }
  };

  const handleQtyChange = (newQty: number) => {
    const safeQty = Math.max(1, Math.min(100, Math.round(newQty || 1)));
    setQty(safeQty);
    if (selectedProduct) {
      setTotalAmount(String(selectedProduct.price * safeQty));
    }
  };

  const numericTotal = clampPositiveNumber(Number(totalAmount) || 0);
  const numericPaid =
    paymentMode === 'full'
      ? numericTotal
      : paymentMode === 'due'
      ? 0
      : clampPositiveNumber(Number(paidNow) || 0, numericTotal);
  const remainingDue = Math.max(0, numericTotal - numericPaid);

  const incomeList = useMemo(
    () => transactions.filter((tx) => tx.type !== 'expense'),
    [transactions]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanTitle = clampString(title, 140);
    const cleanCustomer = clampString(customerName, 100);
    const cleanPhone = clampString(phone, 20);
    const cleanNotes = clampString(notes, 300);

    if (!cleanTitle) {
      setErrorMsg(lang === 'bn' ? 'পণ্য বা সেবার বিবরণ লিখুন।' : 'Please enter an item or service title.');
      return;
    }
    if (numericTotal <= 0) {
      setErrorMsg(lang === 'bn' ? 'সঠিক টাকার পরিমাণ লিখুন।' : 'Amount must be greater than zero.');
      return;
    }
    if (!DATE_REGEX.test(occurredAt)) {
      setErrorMsg(lang === 'bn' ? 'সঠিক তারিখ নির্বাচন করুন।' : 'Please select a valid date.');
      return;
    }
    if (remainingDue > 0) {
      if (!cleanCustomer) {
        setErrorMsg(
          lang === 'bn'
            ? 'বাকি হিসাব রাখার জন্য ক্রেতার নাম লিখুন।'
            : 'Customer name is required when recording a due (baki).'
        );
        return;
      }
      if (!PHONE_REGEX.test(cleanPhone)) {
        setErrorMsg(
          lang === 'bn'
            ? 'বাকি হিসাব রাখার জন্য সঠিক মোবাইল নম্বর দিন।'
            : 'Valid customer phone number is required for due (baki) entries.'
        );
        return;
      }
    }
    if (selectedProduct && selectedProduct.stock < qty) {
      setErrorMsg(
        lang === 'bn'
          ? `স্টকে পর্যাপ্ত পণ্য নেই (${selectedProduct.stock} টি বাকি)।`
          : `Insufficient stock (${selectedProduct.stock} available).`
      );
      return;
    }

    setSaving(true);
    try {
      const batch = writeBatch(db);
      let createdDueId = '';

      if (remainingDue > 0) {
        const dueRef = doc(collection(db, 'dues'));
        createdDueId = dueRef.id;
        batch.set(dueRef, {
          customerName: cleanCustomer,
          phone: cleanPhone,
          description: clampString(
            selectedProduct ? `${cleanTitle} ×${qty}` : cleanTitle,
            200
          ),
          totalAmount: numericTotal,
          paidAmount: numericPaid,
          dueAmount: remainingDue,
          status: numericPaid > 0 ? 'partial' : 'unpaid',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (numericPaid > 0) {
        const txRef = doc(collection(db, 'transactions'));
        const txMethod: PaymentMethod = method;
        batch.set(txRef, {
          type: entryType,
          category: selectedProduct ? selectedProduct.category : entryType,
          title: clampString(selectedProduct ? `${cleanTitle} ×${qty}` : cleanTitle, 140),
          amount: numericPaid,
          paymentMethod: txMethod,
          customerName: cleanCustomer || (lang === 'bn' ? 'নগদ ক্রেতা' : 'Walk-in Customer'),
          phone: cleanPhone,
          dueId: createdDueId,
          notes: cleanNotes,
          occurredAt,
          createdAt: serverTimestamp(),
        });
      }

      if (selectedProduct && entryType === 'sale') {
        const prodRef = doc(db, 'products', selectedProduct.id);
        batch.update(prodRef, {
          stock: increment(-qty),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();

      if (numericPaid > 0) {
        const previewTx: Transaction = {
          id: 'last',
          type: entryType,
          category: selectedProduct ? selectedProduct.category : entryType,
          title: clampString(selectedProduct ? `${cleanTitle} ×${qty}` : cleanTitle, 140),
          amount: numericPaid,
          paymentMethod: method,
          customerName: cleanCustomer || (lang === 'bn' ? 'নগদ ক্রেতা' : 'Walk-in Customer'),
          phone: cleanPhone,
          dueId: createdDueId,
          notes: cleanNotes,
          occurredAt,
        };
        setLastSavedReceipt({
          phone: cleanPhone,
          text: formatSaleReceiptText(lang, previewTx),
        });
      }

      setSelectedProductId('');
      setTitle('');
      setQty(1);
      setTotalAmount('');
      setPaidNow('');
      setCustomerName('');
      setPhone('');
      setNotes('');
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'transactions/dues');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2">
            <PlusCircle className="w-5 h-5 text-[#0B1F3A]" />
            <h2 className="text-lg font-bold text-[#0B1F3A]">{copy.recordSaleTitle}</h2>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {copy.saleEntryType}
            </label>
            <select
              value={entryType}
              onChange={(e) =>
                setEntryType(e.target.value as 'sale' | 'repair_income' | 'other_income')
              }
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            >
              <option value="sale">
                {lang === 'bn' ? TRANSACTION_TYPE_LABELS.sale.bn : TRANSACTION_TYPE_LABELS.sale.en}
              </option>
              <option value="repair_income">
                {lang === 'bn'
                  ? TRANSACTION_TYPE_LABELS.repair_income.bn
                  : TRANSACTION_TYPE_LABELS.repair_income.en}
              </option>
              <option value="other_income">
                {lang === 'bn'
                  ? TRANSACTION_TYPE_LABELS.other_income.bn
                  : TRANSACTION_TYPE_LABELS.other_income.en}
              </option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {copy.selectCatalogItem}
            </label>
            <select
              value={selectedProductId}
              onChange={(e) => handleSelectProduct(e.target.value)}
              disabled={entryType !== 'sale'}
              className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308] disabled:bg-slate-100"
            >
              <option value="">{copy.customItemOption}</option>
              {firestoreProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {(lang === 'bn' ? p.nameBn : p.nameEn)} ({formatBDT(p.price)} · {p.stock})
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
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {copy.itemTitle}
            </label>
            <input
              type="text"
              required
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                lang === 'bn'
                  ? 'যেমন: Vivo Y20 ডিসপ্লে / ৩৩W চার্জার'
                  : 'e.g. Vivo Y20 Display Swap / 33W Charger'
              }
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {copy.quantity}
            </label>
            <input
              type="number"
              min={1}
              max={100}
              value={qty}
              onChange={(e) => handleQtyChange(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {copy.unitPrice}
            </label>
            <input
              type="number"
              min={1}
              max={10000000}
              required
              value={totalAmount}
              onChange={(e) => setTotalAmount(e.target.value)}
              placeholder="0"
              className="w-full px-3.5 py-2.5 text-sm font-mono-num font-semibold border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />
          </div>
        </div>

        {/* Payment Mode Selector */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              {lang === 'bn' ? 'পেমেন্ট অবস্থা' : 'Payment Status'}
            </label>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
              {(['full', 'partial', 'due'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setPaymentMode(mode)}
                  className={`py-1.5 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    paymentMode === mode
                      ? 'bg-[#0B1F3A] text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mode === 'full'
                    ? lang === 'bn'
                      ? 'সম্পূর্ণ নগদ'
                      : 'Full Paid'
                    : mode === 'partial'
                    ? lang === 'bn'
                      ? 'আংশিক বাকি'
                      : 'Partial Due'
                    : lang === 'bn'
                    ? 'পুরো বাকি'
                    : 'Full Due'}
                </button>
              ))}
            </div>
          </div>

          {paymentMode !== 'due' && (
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
          )}

          {paymentMode === 'partial' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {copy.paidAmountNow}
              </label>
              <input
                type="number"
                min={0}
                max={numericTotal}
                required
                value={paidNow}
                onChange={(e) => setPaidNow(e.target.value)}
                placeholder="0"
                className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
              />
            </div>
          )}

          {remainingDue > 0 && (
            <div className="flex flex-col justify-end">
              <div className="px-3.5 py-2 bg-amber-50 border border-amber-200 rounded-lg flex items-center justify-between">
                <span className="text-xs font-medium text-amber-800">{copy.dueAmountAuto}</span>
                <span className="text-sm font-bold font-mono-num text-amber-900">
                  {formatBDT(remainingDue)}
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {copy.customerName} {remainingDue > 0 ? '*' : ''}
            </label>
            <input
              type="text"
              maxLength={100}
              required={remainingDue > 0}
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder={lang === 'bn' ? 'ক্রেতার নাম' : 'Customer name'}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {copy.phoneNumber} {remainingDue > 0 ? '*' : ''}
            </label>
            <input
              type="tel"
              maxLength={20}
              required={remainingDue > 0}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="017XXXXXXXX"
              className="w-full px-3.5 py-2.5 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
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
          <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            {errorMsg}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          {lastSavedReceipt ? (
            <div className="flex flex-wrap items-center gap-2 text-xs bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              <span className="font-semibold text-emerald-800">
                {lang === 'bn' ? 'বিক্রয় সেভ হয়েছে:' : 'Sale saved:'}
              </span>
              <a
                href={buildCustomerWhatsAppUrl(lastSavedReceipt.phone, lastSavedReceipt.text)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 text-white font-bold rounded hover:bg-emerald-700"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>{copy.shareWhatsappReceipt}</span>
              </a>
              <button
                type="button"
                onClick={() => void handleCopy('last-sale', lastSavedReceipt.text)}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-emerald-300 text-emerald-800 font-semibold rounded hover:bg-emerald-100/50 cursor-pointer"
              >
                {copiedId === 'last-sale' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedId === 'last-sale' ? copy.copiedText : copy.copyText}</span>
              </button>
            </div>
          ) : (
            <span />
          )}
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 bg-[#EAB308] text-[#0B1F3A] text-sm font-bold rounded-lg hover:bg-[#CA8A04] disabled:opacity-60 transition-colors cursor-pointer"
          >
            {saving ? (lang === 'bn' ? 'সেভ হচ্ছে...' : 'Saving...') : copy.saveSaleBtn}
          </button>
        </div>
      </form>

      {/* Sales & Income History Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-base font-bold text-[#0B1F3A]">
            {lang === 'bn' ? 'সাম্প্রতিক বিক্রয় ও আয়ের তালিকা' : 'Recent Sales & Income Entries'}
          </h3>
          <span className="text-xs font-mono-num text-slate-500">
            {incomeList.length} {lang === 'bn' ? 'টি এন্ট্রি' : 'entries'}
          </span>
        </div>

        {incomeList.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">
            {lang === 'bn'
              ? 'এখনো কোনো বিক্রয় এন্ট্রি যোগ করা হয়নি।'
              : 'No sales or income entries recorded yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">{copy.date}</th>
                  <th className="py-3 px-4">{copy.itemTitle}</th>
                  <th className="py-3 px-4">{copy.customerName}</th>
                  <th className="py-3 px-4">{copy.paymentMethod}</th>
                  <th className="py-3 px-4 text-right">{copy.unitPrice}</th>
                  <th className="py-3 px-4 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {incomeList.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono-num text-xs text-slate-600 whitespace-nowrap">
                      {tx.occurredAt}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">
                      <div>{tx.title}</div>
                      <div className="text-xs text-slate-500">
                        {lang === 'bn'
                          ? TRANSACTION_TYPE_LABELS[tx.type].bn
                          : TRANSACTION_TYPE_LABELS[tx.type].en}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      <div>{tx.customerName || '—'}</div>
                      {tx.phone && (
                        <div className="text-xs font-mono-num text-slate-500">{tx.phone}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-700">
                      {lang === 'bn'
                        ? PAYMENT_METHOD_LABELS[tx.paymentMethod].bn
                        : PAYMENT_METHOD_LABELS[tx.paymentMethod].en}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-bold text-emerald-700 whitespace-nowrap">
                      +{formatBDT(tx.amount)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <a
                          href={buildCustomerWhatsAppUrl(
                            tx.phone,
                            formatSaleReceiptText(lang, tx)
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
                          onClick={() => void handleCopy(tx.id, formatSaleReceiptText(lang, tx))}
                          title={copy.copyText}
                          className="p-1.5 text-slate-400 hover:text-[#0B1F3A] rounded cursor-pointer"
                        >
                          {copiedId === tx.id ? (
                            <Check className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTransaction(tx.id)}
                          aria-label="Delete transaction"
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
