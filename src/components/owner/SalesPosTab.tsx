import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, increment, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  Barcode,
  Camera,
  Check,
  CloudOff,
  Copy,
  Eye,
  EyeOff,
  MessageCircle,
  Minus,
  Plus,
  PlusCircle,
  RefreshCw,
  ScanLine,
  Search,
  ShoppingBag,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { resolveProductImage } from '../../data/catalogAssets';
import { PAYMENT_METHOD_LABELS, TRANSACTION_TYPE_LABELS, t } from '../../i18n/translations';
import {
  buildCustomerWhatsAppUrl,
  copyTextToClipboard,
  formatSaleReceiptText,
} from '../../utils/whatsapp';
import {
  getEffectivePriceCode,
  getEffectiveProductSku,
  loadOfflineCatalogSnapshot,
  loadOfflineSalesQueue,
  saveOfflineCatalogSnapshot,
  saveOfflineSalesQueue,
} from '../../utils/barcodeCipher';
import {
  clampPositiveNumber,
  clampString,
  DATE_REGEX,
  formatBDT,
  PHONE_REGEX,
  todayIsoDate,
  type Language,
  type OfflineSaleLine,
  type OfflineSaleRecord,
  type PaymentMethod,
  type Product,
  type SaleProfitLogItem,
  type Transaction,
} from '../../types';
import { BarcodeCameraModal, playScannerBeep } from './BarcodeCameraModal';

interface PosCartItem {
  product: Product;
  sku: string;
  priceCode: string;
  qty: number;
  unitPrice: number;
  priceInput: string;
}

interface SalesPosTabProps {
  lang: Language;
  products: Product[];
  transactions: Transaction[];
  isBootstrappedOwner: boolean;
  userEmail: string;
  productCostsMap: Record<string, number>;
  hideProfit: boolean;
  onToggleHideProfit: () => void;
  onChanged: () => void;
  onDeleteTransaction: (txId: string) => void;
}

export const SalesPosTab: React.FC<SalesPosTabProps> = ({
  lang,
  products,
  transactions,
  isBootstrappedOwner,
  userEmail,
  productCostsMap,
  hideProfit,
  onToggleHideProfit,
  onChanged,
  onDeleteTransaction,
}) => {
  const copy = t(lang);
  const counterFormRef = useRef<HTMLFormElement | null>(null);
  const [posMode, setPosMode] = useState<'counter' | 'manual'>('counter');

  // Online/Offline & Queue state
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [offlineQueue, setOfflineQueue] = useState<OfflineSaleRecord[]>(() =>
    loadOfflineSalesQueue()
  );
  const [syncingQueue, setSyncingQueue] = useState(false);

  // Barcode POS Cart state
  const [scanInput, setScanInput] = useState('');
  const [scannerArmed, setScannerArmed] = useState(true);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [posCart, setPosCart] = useState<PosCartItem[]>([]);
  const [ambiguousMatches, setAmbiguousMatches] = useState<Product[]>([]);
  const [scanBanner, setScanBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Manual Entry fallback state
  const [entryType, setEntryType] = useState<'sale' | 'repair_income' | 'other_income'>('sale');
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [qty, setQty] = useState(1);
  const [totalAmount, setTotalAmount] = useState('');

  // Shared Payment & Receipt state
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
    offlineQueued?: boolean;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const scanInputRef = useRef<HTMLInputElement | null>(null);

  // Persist offline catalog snapshot whenever live Firestore products arrive
  const liveFirestoreProducts = useMemo(
    () => products.filter((p) => !p.isPreviewOnly),
    [products]
  );

  useEffect(() => {
    if (liveFirestoreProducts.length > 0) {
      saveOfflineCatalogSnapshot(liveFirestoreProducts);
    }
  }, [liveFirestoreProducts]);

  // Effective POS product pool (online live products OR cached local snapshot if offline)
  const effectiveCatalog = useMemo(() => {
    const base =
      liveFirestoreProducts.length > 0 ? liveFirestoreProducts : loadOfflineCatalogSnapshot();

    // Deduct pending offline queued sales from displayed stock so cashier doesn't oversell offline
    const pendingByProd: Record<string, number> = {};
    for (const sale of offlineQueue) {
      if (sale.synced) continue;
      for (const line of sale.items) {
        pendingByProd[line.productId] = (pendingByProd[line.productId] || 0) + line.qty;
      }
    }
    return base.map((p) => ({
      ...p,
      sku: getEffectiveProductSku(p),
      priceCode: getEffectivePriceCode(p),
      stock: Math.max(0, p.stock - (pendingByProd[p.id] || 0)),
    }));
  }, [liveFirestoreProducts, offlineQueue]);

  useEffect(() => {
    saveOfflineSalesQueue(offlineQueue);
  }, [offlineQueue]);

  const handleSyncOfflineQueue = useCallback(async () => {
    const pending = offlineQueue.filter((q) => !q.synced);
    if (pending.length === 0 || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return;
    }

    setSyncingQueue(true);
    try {
      const syncedRefs = new Set<string>();
      for (const sale of pending) {
        const batch = writeBatch(db);
        let createdDueId = '';

        if (sale.dueAmount > 0) {
          const dueRef = doc(collection(db, 'dues'));
          createdDueId = dueRef.id;
          batch.set(dueRef, {
            customerName: sale.customerName,
            phone: sale.phone,
            description: clampString(sale.title, 200),
            totalAmount: sale.totalAmount,
            paidAmount: sale.paidAmount,
            dueAmount: sale.dueAmount,
            status: sale.paidAmount > 0 ? 'partial' : 'unpaid',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        let createdTxId = '';
        if (sale.paidAmount > 0) {
          const txRef = doc(collection(db, 'transactions'));
          createdTxId = txRef.id;
          batch.set(txRef, {
            type: 'sale',
            category: 'pos_barcode',
            title: clampString(sale.title, 140),
            amount: sale.paidAmount,
            paymentMethod: sale.paymentMethod,
            customerName: sale.customerName,
            phone: sale.phone,
            dueId: createdDueId,
            notes: clampString(
              sale.notes ? `${sale.notes} (${sale.offlineRef})` : `Synced ${sale.offlineRef}`,
              300
            ),
            occurredAt: sale.occurredAt,
            createdAt: serverTimestamp(),
          });
        }

        if (sale.items.length > 0) {
          const profitRef = doc(collection(db, 'saleProfitLogs'));
          let totalCost = 0;
          const profitItems: SaleProfitLogItem[] = sale.items.slice(0, 40).map((line) => {
            const unitCost = isBootstrappedOwner
              ? clampPositiveNumber(productCostsMap[line.productId] ?? 0)
              : -1;
            if (isBootstrappedOwner && unitCost >= 0) {
              totalCost += unitCost * Math.max(0, line.qty);
            }
            return {
              productId: line.productId,
              sku: clampString(line.sku, 32),
              name: clampString(line.name, 140),
              qty: Math.max(1, Math.min(10000, Math.round(line.qty))),
              unitSellPrice: clampPositiveNumber(line.unitPrice),
              unitCostSnapshot: unitCost,
            };
          });
          batch.set(profitRef, {
            transactionId: createdTxId,
            occurredAt: sale.occurredAt,
            items: profitItems,
            totalSellAmount: clampPositiveNumber(sale.totalAmount),
            recordedByRole: isBootstrappedOwner ? 'owner' : 'staff',
            recordedByEmail: clampString(
              sale.recordedByEmail || userEmail || 'staff@asfitelecom',
              160
            ),
            hasCostSnapshot: isBootstrappedOwner,
            totalCostAmount: isBootstrappedOwner ? clampPositiveNumber(totalCost) : 0,
            createdAt: serverTimestamp(),
          });
        }

        for (const line of sale.items) {
          if (line.productId) {
            batch.update(doc(db, 'products', line.productId), {
              stock: increment(-line.qty),
              updatedAt: serverTimestamp(),
            });
          }
        }

        await batch.commit();
        syncedRefs.add(sale.offlineRef);
      }

      setOfflineQueue((prev) => prev.filter((item) => !syncedRefs.has(item.offlineRef)));
      setScanBanner({
        type: 'ok',
        text:
          lang === 'bn'
            ? `${syncedRefs.size}টি অফলাইন বিক্রয় ক্লাউডে সিঙ্ক হয়েছে।`
            : `Synced ${syncedRefs.size} offline sale(s) to cloud inventory.`,
      });
      onChanged();
    } catch (error) {
      setErrorMsg(
        error instanceof Error
          ? error.message
          : lang === 'bn'
          ? 'অফলাইন বিক্রয় সিঙ্ক করা যায়নি।'
          : 'Could not sync offline sales yet.'
      );
    } finally {
      setSyncingQueue(false);
    }
  }, [offlineQueue, lang, onChanged, isBootstrappedOwner, productCostsMap, userEmail]);

  // Network listeners + automatic background queue sync on reconnect
  useEffect(() => {
    const goOnline = () => {
      setIsOnline(true);
      void handleSyncOfflineQueue();
    };
    const goOffline = () => setIsOnline(false);

    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, [handleSyncOfflineQueue]);

  const addProductToCart = useCallback(
    (prod: Product) => {
      const prodSku = getEffectiveProductSku(prod);
      const prodCode = getEffectivePriceCode(prod);

      const currentInCart = posCart.find((c) => c.product.id === prod.id)?.qty || 0;
      if (prod.stock <= currentInCart) {
        setScanBanner({
          type: 'err',
          text:
            lang === 'bn'
              ? `"${prod.nameBn}" এর স্টক শেষ (${prod.stock}টি বাকি)।`
              : `Insufficient stock for "${prod.nameEn}" (${prod.stock} available).`,
        });
        return;
      }

      setPosCart((prev) => {
        const existing = prev.find((item) => item.product.id === prod.id);
        if (existing) {
          return prev.map((item) =>
            item.product.id === prod.id ? { ...item, qty: item.qty + 1 } : item
          );
        }
        return [
          ...prev,
          {
            product: prod,
            sku: prodSku,
            priceCode: prodCode,
            qty: 1,
            unitPrice: prod.price,
            priceInput: prod.price > 0 ? String(prod.price) : '',
          },
        ];
      });
      setAmbiguousMatches([]);
      setScanBanner({
        type: 'ok',
        text:
          lang === 'bn'
            ? `যোগ হয়েছে: ${prod.nameBn} (${prodCode} · ${formatBDT(prod.price)})`
            : `Scanned: ${prod.nameEn} (${prodCode} · ${formatBDT(prod.price)})`,
      });
    },
    [posCart, lang]
  );

  const handleBarcodeLookup = useCallback(
    (rawInput: string) => {
      const queryUpper = rawInput.trim().toUpperCase();
      if (!queryUpper) return;
      setScanBanner(null);
      setAmbiguousMatches([]);

      // 1. Exact SKU or Document ID match
      const exactMatch = effectiveCatalog.find(
        (p) =>
          getEffectiveProductSku(p).toUpperCase() === queryUpper ||
          p.id.toUpperCase() === queryUpper
      );
      if (exactMatch) {
        playScannerBeep();
        addProductToCart(exactMatch);
        setScanInput('');
        return;
      }

      // 2. Exact 3-char Price Cipher match
      const cipherMatches = effectiveCatalog.filter(
        (p) => getEffectivePriceCode(p).toUpperCase() === queryUpper
      );
      if (cipherMatches.length === 1) {
        playScannerBeep();
        addProductToCart(cipherMatches[0]);
        setScanInput('');
        return;
      }
      if (cipherMatches.length > 1) {
        setAmbiguousMatches(cipherMatches);
        setScanBanner({
          type: 'ok',
          text:
            lang === 'bn'
              ? `${queryUpper} কোডে ${cipherMatches.length}টি পণ্য আছে — নিচে থেকে বাছুন:`
              : `${cipherMatches.length} products match cipher ${queryUpper} — pick one below:`,
        });
        return;
      }

      // 3. Name substring match
      const lower = rawInput.trim().toLowerCase();
      const textMatches = effectiveCatalog.filter(
        (p) =>
          p.nameEn.toLowerCase().includes(lower) ||
          p.nameBn.toLowerCase().includes(lower) ||
          getEffectiveProductSku(p).toLowerCase().includes(lower)
      );
      if (textMatches.length === 1) {
        playScannerBeep();
        addProductToCart(textMatches[0]);
        setScanInput('');
        return;
      }
      if (textMatches.length > 1) {
        setAmbiguousMatches(textMatches.slice(0, 6));
        return;
      }

      setScanBanner({
        type: 'err',
        text:
          lang === 'bn'
            ? `"${rawInput}" কোডের কোনো পণ্য পাওয়া যায়নি।`
            : `No product found matching "${rawInput}".`,
      });
    },
    [effectiveCatalog, addProductToCart, lang]
  );

  // Hardware USB/Bluetooth keyboard-wedge scanner listener
  useEffect(() => {
    if (posMode !== 'counter' || !scannerArmed || cameraOpen) return;

    let buffer = '';
    let lastKeyTime = 0;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isScanField = target === scanInputRef.current;
      const isFormInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      // Allow normal typing inside other fields unless it's the scan input box
      if (isFormInput && !isScanField) return;
      if (isScanField) return; // scanInput form onSubmit handles Enter directly

      const now = Date.now();
      if (now - lastKeyTime > 85) {
        buffer = '';
      }
      lastKeyTime = now;

      if (e.key === 'Enter') {
        if (buffer.length >= 3) {
          e.preventDefault();
          const scanned = buffer;
          buffer = '';
          handleBarcodeLookup(scanned);
        } else {
          buffer = '';
        }
        return;
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [posMode, scannerArmed, cameraOpen, handleBarcodeLookup]);

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    }
  };

  // Manual single-item selection handlers
  const selectedManualProduct = useMemo(
    () => effectiveCatalog.find((p) => p.id === selectedProductId) || null,
    [effectiveCatalog, selectedProductId]
  );

  const handleSelectProduct = (prodId: string) => {
    setSelectedProductId(prodId);
    const found = effectiveCatalog.find((p) => p.id === prodId);
    if (found) {
      setTitle(lang === 'bn' ? found.nameBn : found.nameEn);
      setTotalAmount(String(found.price * qty));
    }
  };

  const handleQtyChange = (newQty: number) => {
    const safeQty = Math.max(1, Math.min(100, Math.round(newQty || 1)));
    setQty(safeQty);
    if (selectedManualProduct) {
      setTotalAmount(String(selectedManualProduct.price * safeQty));
    }
  };

  const cartSubtotal = useMemo(
    () => posCart.reduce((sum, item) => sum + item.unitPrice * item.qty, 0),
    [posCart]
  );

  const ownerCartCostTotal = useMemo(() => {
    if (!isBootstrappedOwner) return 0;
    return posCart.reduce(
      (sum, item) => sum + clampPositiveNumber(productCostsMap[item.product.id] ?? 0) * item.qty,
      0
    );
  }, [isBootstrappedOwner, posCart, productCostsMap]);

  const ownerCartMargin = cartSubtotal - ownerCartCostTotal;
  const totalCartUnits = useMemo(() => posCart.reduce((s, c) => s + c.qty, 0), [posCart]);

  const numericTotal =
    posMode === 'counter'
      ? clampPositiveNumber(cartSubtotal)
      : clampPositiveNumber(Number(totalAmount) || 0);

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

  const pendingOfflineList = useMemo(
    () => offlineQueue.filter((q) => !q.synced),
    [offlineQueue]
  );

  const quickSearchSuggestions = useMemo(() => {
    const q = scanInput.trim().toLowerCase();
    if (!q || posMode !== 'counter') return [];
    return effectiveCatalog
      .filter(
        (p) =>
          p.nameEn.toLowerCase().includes(q) ||
          p.nameBn.toLowerCase().includes(q) ||
          getEffectiveProductSku(p).toLowerCase().includes(q) ||
          getEffectivePriceCode(p).toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [scanInput, effectiveCatalog, posMode]);

  const handleSubmitCounterSale = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (posCart.length === 0) {
      setErrorMsg(
        lang === 'bn'
          ? 'বারকোড স্ক্যান বা সার্চ করে কার্টে পণ্য যোগ করুন।'
          : 'Scan or select at least one product to complete checkout.'
      );
      return;
    }

    if (numericTotal <= 0) {
      setErrorMsg(
        lang === 'bn'
          ? 'বিক্রয়ের জন্য পণ্যের চূড়ান্ত বিক্রয় মূল্য লিখুন।'
          : 'Please enter a final selling price greater than zero.'
      );
      return;
    }

    const cleanCustomer = clampString(customerName, 100);
    const cleanPhone = clampString(phone, 20);
    const cleanNotes = clampString(notes, 300);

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

    const summaryTitle = clampString(
      posCart
        .map((c) => `${lang === 'bn' ? c.product.nameBn : c.product.nameEn} ×${c.qty}`)
        .join(', '),
      140
    );

    const lines: OfflineSaleLine[] = posCart.map((c) => ({
      productId: c.product.id,
      sku: c.sku,
      name: clampString(lang === 'bn' ? c.product.nameBn : c.product.nameEn, 100),
      qty: c.qty,
      unitPrice: c.unitPrice,
    }));

    const finalizeLocalSuccess = (isOfflineSaved: boolean) => {
      const receiptTx: Transaction = {
        id: 'last',
        type: 'sale',
        category: 'pos_barcode',
        title: summaryTitle,
        amount: numericPaid > 0 ? numericPaid : numericTotal,
        paymentMethod: remainingDue > 0 && numericPaid === 0 ? 'due' : method,
        customerName: cleanCustomer || (lang === 'bn' ? 'নগদ ক্রেতা' : 'Walk-in Customer'),
        phone: cleanPhone,
        dueId: '',
        notes: cleanNotes,
        occurredAt,
      };
      setLastSavedReceipt({
        phone: cleanPhone,
        text: formatSaleReceiptText(lang, receiptTx),
        offlineQueued: isOfflineSaved,
      });
      setPosCart([]);
      setPaidNow('');
      setCustomerName('');
      setPhone('');
      setNotes('');
      setScanBanner(null);
    };

    // Offline path: store immediately in local offline queue & show receipt
    if (!isOnline) {
      const record: OfflineSaleRecord = {
        offlineRef: `OFF-${Date.now().toString(36).toUpperCase()}`,
        occurredAt,
        recordedAtIso: new Date().toISOString(),
        items: lines,
        title: summaryTitle,
        totalAmount: numericTotal,
        paidAmount: numericPaid,
        dueAmount: remainingDue,
        paymentMethod: remainingDue > 0 && numericPaid === 0 ? 'due' : method,
        customerName: cleanCustomer || (lang === 'bn' ? 'নগদ ক্রেতা' : 'Walk-in Customer'),
        phone: cleanPhone,
        notes: cleanNotes,
        recordedByRole: isBootstrappedOwner ? 'owner' : 'staff',
        recordedByEmail: clampString(userEmail || 'staff@asfitelecom', 160),
        synced: false,
      };
      setOfflineQueue((prev) => [record, ...prev]);
      finalizeLocalSuccess(true);
      return;
    }

    setSaving(true);
    try {
      const batch = writeBatch(db);
      let createdDueId = '';
      let createdTxId = '';

      if (remainingDue > 0) {
        const dueRef = doc(collection(db, 'dues'));
        createdDueId = dueRef.id;
        batch.set(dueRef, {
          customerName: cleanCustomer,
          phone: cleanPhone,
          description: clampString(summaryTitle, 200),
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
        createdTxId = txRef.id;
        batch.set(txRef, {
          type: 'sale',
          category: 'pos_barcode',
          title: summaryTitle,
          amount: numericPaid,
          paymentMethod: method,
          customerName: cleanCustomer || (lang === 'bn' ? 'নগদ ক্রেতা' : 'Walk-in Customer'),
          phone: cleanPhone,
          dueId: createdDueId,
          notes: cleanNotes,
          occurredAt,
          createdAt: serverTimestamp(),
        });
      }

      // Atomic owner-only profit audit log (write-only for staff)
      const profitRef = doc(collection(db, 'saleProfitLogs'));
      let totalCost = 0;
      const profitItems: SaleProfitLogItem[] = posCart.slice(0, 40).map((item) => {
        const unitCost = isBootstrappedOwner
          ? clampPositiveNumber(productCostsMap[item.product.id] ?? 0)
          : -1;
        if (isBootstrappedOwner && unitCost >= 0) {
          totalCost += unitCost * Math.max(0, item.qty);
        }
        return {
          productId: item.product.id,
          sku: clampString(item.sku, 32),
          name: clampString(lang === 'bn' ? item.product.nameBn : item.product.nameEn, 140),
          qty: Math.max(1, Math.min(10000, Math.round(item.qty))),
          unitSellPrice: clampPositiveNumber(item.unitPrice),
          unitCostSnapshot: unitCost,
        };
      });
      batch.set(profitRef, {
        transactionId: createdTxId,
        occurredAt,
        items: profitItems,
        totalSellAmount: numericTotal,
        recordedByRole: isBootstrappedOwner ? 'owner' : 'staff',
        recordedByEmail: clampString(userEmail || 'staff@asfitelecom', 160),
        hasCostSnapshot: isBootstrappedOwner,
        totalCostAmount: isBootstrappedOwner ? clampPositiveNumber(totalCost) : 0,
        createdAt: serverTimestamp(),
      });

      for (const item of posCart) {
        if (!item.product.isPreviewOnly) {
          batch.update(doc(db, 'products', item.product.id), {
            stock: increment(-item.qty),
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();
      finalizeLocalSuccess(false);
      onChanged();
    } catch (error) {
      // If network unexpectedly dropped mid-checkout, fail-safe queue offline
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const record: OfflineSaleRecord = {
          offlineRef: `OFF-${Date.now().toString(36).toUpperCase()}`,
          occurredAt,
          recordedAtIso: new Date().toISOString(),
          items: lines,
          title: summaryTitle,
          totalAmount: numericTotal,
          paidAmount: numericPaid,
          dueAmount: remainingDue,
          paymentMethod: remainingDue > 0 && numericPaid === 0 ? 'due' : method,
          customerName: cleanCustomer || (lang === 'bn' ? 'নগদ ক্রেতা' : 'Walk-in Customer'),
          phone: cleanPhone,
          notes: cleanNotes,
          recordedByRole: isBootstrappedOwner ? 'owner' : 'staff',
          recordedByEmail: clampString(userEmail || 'staff@asfitelecom', 160),
          synced: false,
        };
        setOfflineQueue((prev) => [record, ...prev]);
        finalizeLocalSuccess(true);
      } else {
        handleFirestoreError(error, OperationType.WRITE, 'transactions/dues/products/saleProfitLogs');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanTitle = clampString(title, 140);
    const cleanCustomer = clampString(customerName, 100);
    const cleanPhone = clampString(phone, 20);
    const cleanNotes = clampString(notes, 300);

    if (!cleanTitle) {
      setErrorMsg(
        lang === 'bn' ? 'পণ্য বা সেবার বিবরণ লিখুন।' : 'Please enter an item or service title.'
      );
      return;
    }
    if (numericTotal <= 0) {
      setErrorMsg(
        lang === 'bn' ? 'সঠিক টাকার পরিমাণ লিখুন।' : 'Amount must be greater than zero.'
      );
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
    if (selectedManualProduct && selectedManualProduct.stock < qty) {
      setErrorMsg(
        lang === 'bn'
          ? `স্টকে পর্যাপ্ত পণ্য নেই (${selectedManualProduct.stock} টি বাকি)।`
          : `Insufficient stock (${selectedManualProduct.stock} available).`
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
            selectedManualProduct ? `${cleanTitle} ×${qty}` : cleanTitle,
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

      let createdTxId = '';
      if (numericPaid > 0) {
        const txRef = doc(collection(db, 'transactions'));
        createdTxId = txRef.id;
        const txMethod: PaymentMethod = method;
        batch.set(txRef, {
          type: entryType,
          category: selectedManualProduct ? selectedManualProduct.category : entryType,
          title: clampString(
            selectedManualProduct ? `${cleanTitle} ×${qty}` : cleanTitle,
            140
          ),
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

      if (entryType === 'sale') {
        const profitRef = doc(collection(db, 'saleProfitLogs'));
        const safeQty = Math.max(1, Math.min(10000, Math.round(qty)));
        const unitSell = clampPositiveNumber(numericTotal / safeQty);
        const unitCost = isBootstrappedOwner
          ? selectedManualProduct
            ? clampPositiveNumber(productCostsMap[selectedManualProduct.id] ?? 0)
            : 0
          : -1;
        batch.set(profitRef, {
          transactionId: createdTxId,
          occurredAt,
          items: [
            {
              productId: selectedManualProduct ? selectedManualProduct.id : 'custom',
              sku: selectedManualProduct ? clampString(getEffectiveProductSku(selectedManualProduct), 32) : 'CUSTOM',
              name: clampString(cleanTitle, 140),
              qty: safeQty,
              unitSellPrice: unitSell,
              unitCostSnapshot: unitCost,
            },
          ],
          totalSellAmount: numericTotal,
          recordedByRole: isBootstrappedOwner ? 'owner' : 'staff',
          recordedByEmail: clampString(userEmail || 'staff@asfitelecom', 160),
          hasCostSnapshot: isBootstrappedOwner,
          totalCostAmount:
            isBootstrappedOwner && unitCost >= 0 ? clampPositiveNumber(unitCost * safeQty) : 0,
          createdAt: serverTimestamp(),
        });
      }

      if (selectedManualProduct && entryType === 'sale') {
        const prodRef = doc(db, 'products', selectedManualProduct.id);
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
          category: selectedManualProduct ? selectedManualProduct.category : entryType,
          title: clampString(
            selectedManualProduct ? `${cleanTitle} ×${qty}` : cleanTitle,
            140
          ),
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
      {/* Offline Mode & Sync Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setPosMode('counter')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                posMode === 'counter'
                  ? 'bg-[#0B1F3A] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Barcode className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'বারকোড POS কাউন্টার' : 'Barcode Scanner POS'}</span>
            </button>
            <button
              type="button"
              onClick={() => setPosMode('manual')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                posMode === 'manual'
                  ? 'bg-[#0B1F3A] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'ম্যানুয়াল এন্ট্রি' : 'Custom / Repair Entry'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 font-semibold ${
              isOnline ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <CloudOff className="w-3.5 h-3.5" />}
            <span>
              {isOnline
                ? lang === 'bn'
                  ? 'অনলাইন সিঙ্ক সক্রিয়'
                  : 'Online Sync Ready'
                : lang === 'bn'
                ? 'অফলাইন মোড — লোকাল সেভ চালু'
                : 'Offline Mode — Saving Locally'}
            </span>
          </span>

          {pendingOfflineList.length > 0 && (
            <button
              type="button"
              disabled={!isOnline || syncingQueue}
              onClick={() => void handleSyncOfflineQueue()}
              className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#EAB308] text-[#0B1F3A] font-bold rounded-lg disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingQueue ? 'animate-spin' : ''}`} />
              <span>
                {lang === 'bn'
                  ? `${pendingOfflineList.length}টি অফলাইন বিল সিঙ্ক করুন`
                  : `Sync ${pendingOfflineList.length} Offline Sale(s)`}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* MODE 1: BARCODE SCANNER COUNTER POS */}
      {posMode === 'counter' && (
        <div className={`space-y-4 sm:space-y-5 ${posCart.length > 0 ? 'pb-16 lg:pb-0' : ''}`}>
          {/* Scanner Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-5 space-y-3 sm:space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <ScanLine className="w-5 h-5 text-[#0B1F3A] shrink-0" />
                <div className="min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-[#0B1F3A] truncate">
                    {lang === 'bn'
                      ? 'বারকোড স্ক্যানার কাউন্টার'
                      : 'Counter Barcode Scanner'}
                  </h2>
                  <p className="text-[11px] sm:text-xs text-slate-500 hidden sm:block">
                    {lang === 'bn'
                      ? 'USB/ব্লুটুথ স্ক্যানার দিয়ে স্ক্যান করুন, ক্যামেরা খুলুন অথবা SKU / ৩-অক্ষরের প্রাইস কোড (BC5) লিখুন।'
                      : 'Scan with USB/Bluetooth gun anytime, open camera, or type SKU / 3-char cipher (e.g. BC5).'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setScannerArmed((v) => !v)}
                  className={`hidden sm:inline-flex px-3 py-2 text-xs font-semibold rounded-lg border whitespace-nowrap shrink-0 cursor-pointer ${
                    scannerArmed
                      ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                      : 'bg-white text-slate-600 border-slate-300'
                  }`}
                >
                  {scannerArmed
                    ? lang === 'bn'
                      ? 'USB স্ক্যানার: চালু'
                      : 'USB Listener: Armed'
                    : lang === 'bn'
                    ? 'USB স্ক্যানার: বন্ধ'
                    : 'USB Listener: Paused'}
                </button>
                <button
                  type="button"
                  onClick={() => setCameraOpen(true)}
                  className="btn-tactile min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#EAB308] text-[#0B1F3A] text-xs font-bold rounded-lg hover:bg-[#CA8A04] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'ক্যামেরা স্ক্যান' : 'Scan'}</span>
                </button>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleBarcodeLookup(scanInput);
              }}
              className="flex gap-2"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  ref={scanInputRef}
                  type="text"
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  placeholder={
                    lang === 'bn'
                      ? 'SKU, কোড (BC5) বা নাম লিখুন...'
                      : 'Scan barcode or search SKU / Cipher / name...'
                  }
                  className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
                />
              </div>
              <button
                type="submit"
                className="min-h-[44px] px-4 sm:px-5 py-2 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg hover:bg-[#132B4D] whitespace-nowrap shrink-0 cursor-pointer"
              >
                {lang === 'bn' ? 'যোগ' : 'Add'}
              </button>
            </form>

            {/* Quick Typeahead Search Results */}
            {quickSearchSuggestions.length > 0 && ambiguousMatches.length === 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-1">
                {quickSearchSuggestions.map((prod) => (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => {
                      playScannerBeep();
                      addProductToCart(prod);
                      setScanInput('');
                    }}
                    className="flex items-center justify-between gap-2 p-2.5 text-left bg-slate-50 border border-slate-200 rounded-lg hover:border-[#0B1F3A] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {lang === 'bn' ? prod.nameBn : prod.nameEn}
                      </p>
                      <p className="text-[11px] font-mono-num text-slate-500">
                        {prod.priceCode} · {prod.sku} · Stock: {prod.stock}
                      </p>
                    </div>
                    <span className="text-xs font-mono-num font-bold text-[#0B1F3A] shrink-0">
                      {formatBDT(prod.price)}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Tie Disambiguation Picker (if user entered shared 3-char cipher) */}
            {ambiguousMatches.length > 0 && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-amber-900">
                  <span>
                    {lang === 'bn'
                      ? 'সঠিক পণ্যটি নির্বাচন করুন:'
                      : 'Multiple items matched — tap to add:'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAmbiguousMatches([])}
                    className="p-0.5 text-amber-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ambiguousMatches.map((prod) => (
                    <button
                      key={prod.id}
                      type="button"
                      onClick={() => {
                        playScannerBeep();
                        addProductToCart(prod);
                        setScanInput('');
                      }}
                      className="flex items-center justify-between gap-2 p-2.5 bg-white border border-amber-300 rounded-lg hover:bg-amber-100/50 text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {lang === 'bn' ? prod.nameBn : prod.nameEn}
                        </p>
                        <p className="text-[11px] font-mono-num text-slate-500">
                          {prod.sku} · Stock: {prod.stock}
                        </p>
                      </div>
                      <span className="text-xs font-mono-num font-bold text-[#0B1F3A]">
                        {formatBDT(prod.price)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {scanBanner && (
              <p
                className={`text-xs font-medium px-3 py-2 rounded-lg border ${
                  scanBanner.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {scanBanner.text}
              </p>
            )}
          </div>

          {/* Active Multi-Item Counter Cart + Payment Form */}
          <form
            ref={counterFormRef}
            onSubmit={handleSubmitCounterSale}
            className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4 sm:space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-[#0B1F3A] inline-flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-[#EAB308]" />
                <span>
                  {lang === 'bn'
                    ? `বর্তমান বিল (${totalCartUnits} টি)`
                    : `Counter Bill (${totalCartUnits} items)`}
                </span>
              </h3>
              <div className="flex items-center gap-3">
                {isBootstrappedOwner && (
                  <button
                    type="button"
                    onClick={onToggleHideProfit}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                    title={hideProfit ? 'Show cost & margin' : 'Hide cost & margin'}
                  >
                    {hideProfit ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>{hideProfit ? (lang === 'bn' ? 'লাভ' : 'Margin') : (lang === 'bn' ? 'লুকান' : 'Hide')}</span>
                  </button>
                )}
                {posCart.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPosCart([])}
                    className="text-xs font-semibold text-red-600 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {lang === 'bn' ? 'খালি করুন' : 'Clear Bill'}
                  </button>
                )}
              </div>
            </div>

            {posCart.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500">
                {lang === 'bn'
                  ? 'স্টিকার স্ক্যান করলে পণ্যগুলো এখানে যোগ হবে।'
                  : 'Scanned items will appear here ready for fast counter checkout.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                {posCart.map((line) => {
                  const thumb = resolveProductImage(line.product.imageUrl);
                  const ownerUnitCost = isBootstrappedOwner
                    ? clampPositiveNumber(productCostsMap[line.product.id] ?? 0)
                    : 0;
                  const unitMargin = line.unitPrice - ownerUnitCost;
                  const belowCost = isBootstrappedOwner && ownerUnitCost > 0 && line.unitPrice < ownerUnitCost;

                  return (
                    <div
                      key={line.product.id}
                      className="p-3 sm:p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 lg:gap-3 hover:bg-slate-50"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-10 h-10 rounded-lg border border-slate-200 bg-slate-100 overflow-hidden shrink-0">
                          {thumb && (
                            <img
                              src={thumb}
                              alt={line.product.nameEn}
                              className="w-full h-full object-cover"
                            />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {lang === 'bn' ? line.product.nameBn : line.product.nameEn}
                          </p>
                          <p className="text-xs font-mono-num text-slate-500 flex flex-wrap items-center gap-x-1.5">
                            <span className="font-bold text-[#0B1F3A]">{line.priceCode}</span>
                            <span>·</span>
                            <span>{line.sku}</span>
                            {isBootstrappedOwner && !hideProfit && ownerUnitCost > 0 && (
                              <>
                                <span>·</span>
                                <span className={belowCost ? 'text-red-600 font-semibold' : 'text-emerald-700 font-semibold'}>
                                  {belowCost
                                    ? lang === 'bn'
                                      ? `ক্রয়ের নিচে (${formatBDT(unitMargin)})`
                                      : `Below cost (${formatBDT(unitMargin)})`
                                    : `${lang === 'bn' ? 'লাভ' : 'Margin'}: +${formatBDT(unitMargin)}`}
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2 sm:gap-3 shrink-0">
                        {/* Editable Final Unit Selling Price */}
                        <div className="flex items-center gap-1.5">
                          <label
                            htmlFor={`pos-price-${line.product.id}`}
                            className="text-[11px] font-semibold text-slate-600 whitespace-nowrap"
                          >
                            {lang === 'bn' ? 'বিক্রয় ৳' : 'Sell ৳'}
                          </label>
                          <input
                            id={`pos-price-${line.product.id}`}
                            type="number"
                            min={0}
                            max={10000000}
                            step="any"
                            value={line.priceInput}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const parsed = clampPositiveNumber(Number(raw) || 0);
                              setPosCart((prev) =>
                                prev.map((item) =>
                                  item.product.id === line.product.id
                                    ? { ...item, priceInput: raw, unitPrice: parsed }
                                    : item
                                )
                              );
                            }}
                            onBlur={() => {
                              setPosCart((prev) =>
                                prev.map((item) =>
                                  item.product.id === line.product.id
                                    ? {
                                        ...item,
                                        priceInput: String(item.unitPrice),
                                      }
                                    : item
                                )
                              );
                            }}
                            placeholder="0"
                            className={`w-24 min-h-[44px] sm:min-h-[36px] px-2.5 py-1 text-right text-sm sm:text-xs font-mono-num font-bold text-[#0B1F3A] bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308] ${
                              belowCost && !hideProfit ? 'border-red-400 bg-red-50/40' : 'border-slate-300'
                            }`}
                          />
                        </div>

                        <div className="flex items-center border border-slate-300 rounded-lg overflow-hidden">
                          <button
                            type="button"
                            onClick={() =>
                              setPosCart((prev) =>
                                prev
                                  .map((item) =>
                                    item.product.id === line.product.id
                                      ? { ...item, qty: item.qty - 1 }
                                      : item
                                  )
                                  .filter((item) => item.qty > 0)
                              )
                            }
                            className="min-w-[40px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                          </button>
                          <span className="w-8 text-center text-xs font-mono-num font-bold">
                            {line.qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => addProductToCart(line.product)}
                            className="min-w-[40px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                            aria-label="Increase quantity"
                          >
                            <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                          </button>
                        </div>

                        <span className="w-20 text-right text-sm font-mono-num font-bold text-[#0B1F3A]">
                          {formatBDT(line.unitPrice * line.qty)}
                        </span>

                        <button
                          type="button"
                          onClick={() =>
                            setPosCart((prev) =>
                              prev.filter((item) => item.product.id !== line.product.id)
                            )
                          }
                          aria-label="Remove item"
                          className="min-w-[40px] min-h-[44px] sm:min-w-0 sm:min-h-0 p-1.5 flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}

                <div className="px-4 py-3 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-semibold text-slate-600">
                      {lang === 'bn' ? 'সর্বমোট বিল' : 'Total Payable'}
                    </span>
                    {isBootstrappedOwner && !hideProfit && (
                      <span
                        className={`text-xs font-mono-num font-bold ${
                          ownerCartMargin >= 0 ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        ({lang === 'bn' ? 'আনুমানিক লাভ' : 'Est. Profit'}:{' '}
                        {ownerCartMargin >= 0 ? '+' : ''}
                        {formatBDT(ownerCartMargin)})
                      </span>
                    )}
                  </div>
                  <span className="text-lg font-mono-num font-bold text-[#0B1F3A]">
                    {formatBDT(numericTotal)}
                  </span>
                </div>
              </div>
            )}

            {/* Payment Controls (Shared structure) */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-2 border-t border-slate-100">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {lang === 'bn' ? 'পেমেন্ট অবস্থা' : 'Payment Status'}
                </label>
                <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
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
                          ? 'নগদ'
                          : 'Full'
                        : mode === 'partial'
                        ? lang === 'bn'
                          ? 'আংশিক'
                          : 'Partial'
                        : lang === 'bn'
                        ? 'বাকি'
                        : 'Due'}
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
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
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
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {copy.date}
                </label>
                <input
                  type="date"
                  required
                  value={occurredAt}
                  onChange={(e) => setOccurredAt(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                />
              </div>

              {remainingDue > 0 && (
                <div className="flex flex-col justify-end">
                  <div className="px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg flex items-center justify-between">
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
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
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
                  className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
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
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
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
                    {lastSavedReceipt.offlineQueued
                      ? lang === 'bn'
                        ? 'অফলাইনে সেভ হয়েছে:'
                        : 'Saved offline:'
                      : lang === 'bn'
                      ? 'বিক্রয় সেভ হয়েছে:'
                      : 'Sale saved:'}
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
                disabled={saving || posCart.length === 0}
                className="btn-tactile px-6 py-2.5 bg-[#EAB308] text-[#0B1F3A] text-sm font-bold rounded-lg hover:bg-[#CA8A04] disabled:opacity-50 cursor-pointer"
              >
                {saving
                  ? lang === 'bn'
                    ? 'সেভ হচ্ছে...'
                    : 'Saving...'
                  : !isOnline
                  ? lang === 'bn'
                    ? `অফলাইনে বিক্রয় সেভ (${formatBDT(numericTotal)})`
                    : `Save Offline Sale (${formatBDT(numericTotal)})`
                  : lang === 'bn'
                  ? `বিক্রয় সম্পন্ন করুন (${formatBDT(numericTotal)})`
                  : `Complete Sale (${formatBDT(numericTotal)})`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODE 2: CLASSIC MANUAL ENTRY */}
      {posMode === 'manual' && (
        <form
          onSubmit={handleSubmitManual}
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
                {effectiveCatalog.map((p) => (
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
            <span />
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 bg-[#EAB308] text-[#0B1F3A] text-sm font-bold rounded-lg hover:bg-[#CA8A04] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {saving ? (lang === 'bn' ? 'সেভ হচ্ছে...' : 'Saving...') : copy.saveSaleBtn}
            </button>
          </div>
        </form>
      )}

      {/* Pending Offline Sales Table (if any) */}
      {pendingOfflineList.length > 0 && (
        <div className="bg-amber-50/70 border border-amber-200 rounded-xl overflow-hidden">
          <div className="px-6 py-3.5 border-b border-amber-200 flex items-center justify-between">
            <h3 className="text-sm font-bold text-amber-900">
              {lang === 'bn'
                ? 'সিঙ্ক অপেক্ষমাণ অফলাইন বিক্রয়'
                : 'Queued Offline Sales (Awaiting Cloud Sync)'}
            </h3>
            <span className="text-xs font-mono-num font-bold text-amber-800">
              {pendingOfflineList.length} pending
            </span>
          </div>
          <div className="divide-y divide-amber-200/70">
            {pendingOfflineList.map((item) => (
              <div
                key={item.offlineRef}
                className="px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
              >
                <div>
                  <p className="font-semibold text-slate-900">{item.title}</p>
                  <p className="text-xs font-mono-num text-slate-600">
                    {item.offlineRef} · {item.occurredAt} · {item.customerName}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono-num font-bold text-[#0B1F3A]">
                    {formatBDT(item.totalAmount)}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setOfflineQueue((prev) =>
                        prev.filter((row) => row.offlineRef !== item.offlineRef)
                      )
                    }
                    className="p-1 text-slate-500 hover:text-red-600 cursor-pointer"
                    title="Discard queued item"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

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

      {/* Mobile Sticky Counter Checkout Bar (sits right above bottom nav) */}
      {posMode === 'counter' && posCart.length > 0 && (
        <div className="fixed bottom-16 left-0 right-0 z-30 lg:hidden bg-white border-t border-slate-200 px-3 py-2 flex items-center justify-between gap-3 shadow-[0_-4px_12px_rgba(11,31,58,0.08)]">
          <div className="min-w-0">
            <p className="text-[11px] text-slate-500 leading-tight">
              {totalCartUnits} {lang === 'bn' ? 'টি পণ্য' : 'items'}
            </p>
            <p className="text-base font-bold font-mono-num text-[#0B1F3A] leading-tight">
              {formatBDT(numericTotal)}
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => counterFormRef.current?.requestSubmit()}
            className="btn-tactile min-h-[44px] px-4 py-2 bg-[#EAB308] text-[#0B1F3A] text-xs font-bold rounded-lg hover:bg-[#CA8A04] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {saving
              ? lang === 'bn'
                ? 'সেভ হচ্ছে...'
                : 'Saving...'
              : !isOnline
              ? lang === 'bn'
                ? 'অফলাইন সেভ'
                : 'Save Offline'
              : lang === 'bn'
              ? 'বিক্রয় সম্পন্ন'
              : 'Complete Sale'}
          </button>
        </div>
      )}

      {/* Camera Barcode Modal */}
      <BarcodeCameraModal
        open={cameraOpen}
        lang={lang}
        onClose={() => setCameraOpen(false)}
        onDetected={(scannedCode) => handleBarcodeLookup(scannedCode)}
      />
    </div>
  );
};
