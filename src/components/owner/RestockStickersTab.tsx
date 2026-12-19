import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  increment,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  Barcode,
  Calculator,
  Camera,
  CheckCircle2,
  Download,
  Edit3,
  History,
  ImagePlus,
  Minus,
  PackagePlus,
  Plus,
  Printer,
  RefreshCw,
  Save,
  ScanLine,
  Search,
  Trash2,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { resolveProductImage } from '../../data/catalogAssets';
import { CATEGORY_LABELS } from '../../i18n/translations';
import {
  clampPositiveNumber,
  clampString,
  formatBDT,
  generateShortCode,
  todayIsoDate,
  type Language,
  type Product,
  type ProductCategory,
  type RestockBatch,
  type RestockBatchItem,
} from '../../types';
import {
  compressImageFileToDataUrl,
  decodePriceCode,
  encodePriceCode,
  generateProductSku,
  getEffectivePriceCode,
  getEffectiveProductSku,
} from '../../utils/barcodeCipher';
import {
  generateStickerPdf,
  renderStickerToDataUrl,
  type StickerGridLayout,
  type StickerPrintItem,
} from '../../utils/stickerPdf';
import { BarcodeCameraModal, playScannerBeep } from './BarcodeCameraModal';

interface RestockDraftItem {
  tempId: string;
  mode: 'new' | 'existing';
  existingProductId?: string;
  nameEn: string;
  nameBn: string;
  brand: string;
  category: ProductCategory;
  details: string;
  costPrice: number;
  sellPrice: number;
  qty: number;
  sku: string;
  priceCode: string;
  imageUrl: string;
  photoKb?: number;
}

interface RestockStickersTabProps {
  lang: Language;
  userEmail: string;
  isBootstrappedOwner: boolean;
  productCostsMap: Record<string, number>;
  products: Product[];
  restockBatches: RestockBatch[];
  onChanged: () => void;
}

const DRAFT_STORAGE_KEY = 'asfi_restock_draft_v1';

export const RestockStickersTab: React.FC<RestockStickersTabProps> = ({
  lang,
  userEmail,
  isBootstrappedOwner,
  productCostsMap,
  products,
  restockBatches,
  onChanged,
}) => {
  const [subTab, setSubTab] = useState<'intake' | 'quickedit' | 'stickers' | 'history'>('intake');
  const [itemMode, setItemMode] = useState<'new' | 'existing'>('new');

  // New / Existing product intake form state
  const [existingId, setExistingId] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [nameBn, setNameBn] = useState('');
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState<ProductCategory>('accessories');
  const [details, setDetails] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [sellPrice, setSellPrice] = useState('');
  const [qty, setQty] = useState('10');
  const [sku, setSku] = useState(() => generateProductSku());
  const [imageUrl, setImageUrl] = useState('key:accessories');
  const [photoKb, setPhotoKb] = useState<number | null>(null);
  const [compressingPhoto, setCompressingPhoto] = useState(false);

  // Camera scan & Quick Edit state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [quickEdits, setQuickEdits] = useState<
    Record<string, { stock: string; price: string; cost: string }>
  >({});
  const [savingQuickId, setSavingQuickId] = useState<string | null>(null);
  const [savedQuickId, setSavedQuickId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const qtyInputRef = useRef<HTMLInputElement | null>(null);

  const [draftItems, setDraftItems] = useState<RestockDraftItem[]>(() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as RestockDraftItem[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [supplierNote, setSupplierNote] = useState('');
  const [occurredAt, setOccurredAt] = useState(todayIsoDate());
  const [logExpense, setLogExpense] = useState(isBootstrappedOwner);
  const [savingBatch, setSavingBatch] = useState(false);
  const [formMsg, setFormMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Sticker Studio state
  const [printList, setPrintList] = useState<StickerPrintItem[]>([]);
  const [layout, setLayout] = useState<StickerGridLayout>('a4_40');
  const [showSkuOnSticker, setShowSkuOnSticker] = useState(true);
  const [selectedPreviewIdx, setSelectedPreviewIdx] = useState(0);
  const [pickerProdId, setPickerProdId] = useState('');
  const [pdfNotice, setPdfNotice] = useState('');

  // Cipher Calculator widget state
  const [calcPrice, setCalcPrice] = useState('750');
  const [calcCode, setCalcCode] = useState('EB2');

  const firestoreProducts = useMemo(
    () => products.filter((p) => !p.isPreviewOnly),
    [products]
  );

  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draftItems));
    } catch {
      // ignore quota issues
    }
  }, [draftItems]);

  const allKnownSkus = useMemo(() => {
    const list = new Set<string>();
    for (const p of firestoreProducts) {
      list.add(getEffectiveProductSku(p));
    }
    for (const d of draftItems) {
      list.add(d.sku);
    }
    return list;
  }, [firestoreProducts, draftItems]);

  const liveSellNum = clampPositiveNumber(Number(sellPrice) || 0);
  const liveCostNum = clampPositiveNumber(Number(costPrice) || 0);
  const liveQtyNum = Math.max(1, Math.round(clampPositiveNumber(Number(qty) || 1, 10000)));
  const liveCipher = encodePriceCode(liveSellNum);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCompressingPhoto(true);
    setFormMsg(null);
    try {
      const { dataUrl, approxKb } = await compressImageFileToDataUrl(file);
      setImageUrl(dataUrl);
      setPhotoKb(approxKb);
    } catch (err) {
      setFormMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Photo compression failed.',
      });
    } finally {
      setCompressingPhoto(false);
    }
  };

  const handleSelectExisting = (prodId: string) => {
    setExistingId(prodId);
    const found = firestoreProducts.find((p) => p.id === prodId);
    if (!found) return;
    setNameEn(found.nameEn);
    setNameBn(found.nameBn);
    setBrand(found.brand || '');
    setCategory(found.category);
    setDetails(found.descriptionEn);
    if (isBootstrappedOwner) {
      const secretCost = productCostsMap[found.id] ?? 0;
      setCostPrice(secretCost > 0 ? String(secretCost) : '');
    } else {
      setCostPrice('');
    }
    setSellPrice(String(found.price));
    setSku(getEffectiveProductSku(found));
    setImageUrl(found.imageUrl || 'key:accessories');
    setPhotoKb(null);
  };

  const handleBarcodeMatch = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    const upper = clean.toUpperCase();

    if (subTab === 'quickedit') {
      setQuickQuery(clean);
      playScannerBeep();
      return;
    }

    const match =
      firestoreProducts.find(
        (p) => getEffectiveProductSku(p).toUpperCase() === upper || p.id.toUpperCase() === upper
      ) ||
      (() => {
        const cipherMatches = firestoreProducts.filter(
          (p) => getEffectivePriceCode(p).toUpperCase() === upper
        );
        return cipherMatches.length === 1 ? cipherMatches[0] : null;
      })() ||
      (() => {
        const lower = clean.toLowerCase();
        const textMatches = firestoreProducts.filter(
          (p) => p.nameEn.toLowerCase().includes(lower) || p.nameBn.toLowerCase().includes(lower)
        );
        return textMatches.length === 1 ? textMatches[0] : null;
      })();

    if (match) {
      playScannerBeep();
      setItemMode('existing');
      handleSelectExisting(match.id);
      setFormMsg({
        type: 'ok',
        text:
          lang === 'bn'
            ? `শনাক্ত হয়েছে: ${match.nameBn} — এখন নতুন সংখ্যা লিখে ব্যাচে যোগ করুন।`
            : `Matched: ${match.nameEn} — enter restock quantity and add to batch.`,
      });
      window.setTimeout(() => qtyInputRef.current?.focus(), 60);
    } else {
      setFormMsg({
        type: 'err',
        text:
          lang === 'bn'
            ? `"${clean}" কোডের কোনো পণ্য পাওয়া যায়নি। নতুন পণ্য হিসেবে যোগ করতে পারেন।`
            : `No existing product matched "${clean}". You can add it as a new product.`,
      });
    }
  };

  useEffect(() => {
    if ((subTab !== 'intake' && subTab !== 'quickedit') || cameraOpen) return;
    let buffer = '';
    let lastKeyTime = 0;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      const now = Date.now();
      if (now - lastKeyTime > 85) buffer = '';
      lastKeyTime = now;

      if (e.key === 'Enter') {
        if (buffer.length >= 3) {
          e.preventDefault();
          const code = buffer;
          buffer = '';
          handleBarcodeMatch(code);
        } else {
          buffer = '';
        }
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleQuickSaveRow = async (prod: Product) => {
    const draft = quickEdits[prod.id];
    const nextStock = Math.max(
      0,
      Math.round(clampPositiveNumber(Number(draft?.stock ?? prod.stock) || 0, 1000000))
    );
    const nextPrice = clampPositiveNumber(Number(draft?.price ?? prod.price) || 0);
    const nextCost = isBootstrappedOwner
      ? clampPositiveNumber(Number(draft?.cost ?? (productCostsMap[prod.id] ?? 0)) || 0)
      : 0;

    setSavingQuickId(prod.id);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'products', prod.id), {
        stock: nextStock,
        price: nextPrice,
        costPrice: 0,
        priceCode: encodePriceCode(nextPrice),
        updatedAt: serverTimestamp(),
      });
      if (isBootstrappedOwner) {
        batch.set(doc(db, 'productCosts', prod.id), {
          productId: prod.id,
          costPrice: nextCost,
          lastUpdatedByEmail: clampString(userEmail || 'owner@asfitelecom', 160),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setSavedQuickId(prod.id);
      setQuickEdits((prev) => {
        const copyMap = { ...prev };
        delete copyMap[prod.id];
        return copyMap;
      });
      window.setTimeout(() => setSavedQuickId((curr) => (curr === prod.id ? null : curr)), 1600);
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `products/${prod.id}`);
    } finally {
      setSavingQuickId(null);
    }
  };

  const filteredQuickProducts = useMemo(() => {
    const q = quickQuery.trim().toLowerCase();
    if (!q) return firestoreProducts;
    return firestoreProducts.filter(
      (p) =>
        p.nameEn.toLowerCase().includes(q) ||
        p.nameBn.toLowerCase().includes(q) ||
        getEffectiveProductSku(p).toLowerCase().includes(q) ||
        getEffectivePriceCode(p).toLowerCase().includes(q)
    );
  }, [firestoreProducts, quickQuery]);

  const handleAddToDraft = (e: React.FormEvent) => {
    e.preventDefault();
    setFormMsg(null);

    if (itemMode === 'existing' && !existingId) {
      setFormMsg({
        type: 'err',
        text: lang === 'bn' ? 'একটি বিদ্যমান পণ্য নির্বাচন করুন।' : 'Please select an existing product.',
      });
      return;
    }

    const cleanNameEn = clampString(nameEn || nameBn, 120);
    const cleanNameBn = clampString(nameBn || nameEn, 120);
    if (!cleanNameEn) {
      setFormMsg({
        type: 'err',
        text: lang === 'bn' ? 'পণ্যের নাম লিখুন।' : 'Please enter a product name.',
      });
      return;
    }
    if (liveSellNum <= 0) {
      setFormMsg({
        type: 'err',
        text: lang === 'bn' ? 'সঠিক বিক্রয় মূল্য লিখুন।' : 'Please enter a valid selling price.',
      });
      return;
    }

    const sanitizedSku =
      sku
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9\-]/g, '')
        .slice(0, 24) || generateProductSku(allKnownSkus);

    const newItem: RestockDraftItem = {
      tempId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      mode: itemMode,
      existingProductId: itemMode === 'existing' ? existingId : undefined,
      nameEn: cleanNameEn,
      nameBn: cleanNameBn,
      brand: clampString(brand, 60),
      category,
      details: clampString(
        details || 'Genuine accessory stocked at Asfi Telecom.',
        400
      ),
      costPrice: isBootstrappedOwner ? liveCostNum : 0,
      sellPrice: liveSellNum,
      qty: liveQtyNum,
      sku: sanitizedSku,
      priceCode: liveCipher,
      imageUrl: imageUrl || 'key:accessories',
      photoKb: photoKb ?? undefined,
    };

    setDraftItems((prev) => [...prev, newItem]);

    // Reset form smoothly for rapid shop restock entry
    setExistingId('');
    setNameEn('');
    setNameBn('');
    setBrand('');
    setDetails('');
    setCostPrice('');
    setSellPrice('');
    setQty('10');
    setSku(generateProductSku([...allKnownSkus, sanitizedSku]));
    setImageUrl('key:accessories');
    setPhotoKb(null);
    setFormMsg({
      type: 'ok',
      text:
        lang === 'bn'
          ? `"${cleanNameBn}" ব্যাচে যোগ হয়েছে (${liveCipher} · ${formatBDT(liveSellNum)})।`
          : `Added "${cleanNameEn}" to batch (${liveCipher} · ${formatBDT(liveSellNum)}).`,
    });
  };

  const draftTotals = useMemo(() => {
    let units = 0;
    let totalCost = 0;
    let totalRetail = 0;
    for (const row of draftItems) {
      units += row.qty;
      totalCost += row.qty * row.costPrice;
      totalRetail += row.qty * row.sellPrice;
    }
    return { units, totalCost, totalRetail };
  }, [draftItems]);

  const handleSaveRestockBatch = async () => {
    if (draftItems.length === 0) return;
    setSavingBatch(true);
    setFormMsg(null);

    try {
      const batch = writeBatch(db);
      const batchItems: RestockBatchItem[] = [];
      const stickersForPdf: StickerPrintItem[] = [];

      for (const item of draftItems) {
        if (item.mode === 'existing' && item.existingProductId) {
          const prodRef = doc(db, 'products', item.existingProductId);
          batch.update(prodRef, {
            stock: increment(item.qty),
            costPrice: 0,
            price: item.sellPrice,
            sku: item.sku,
            priceCode: item.priceCode,
            ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
            updatedAt: serverTimestamp(),
          });
          if (isBootstrappedOwner) {
            batch.set(doc(db, 'productCosts', item.existingProductId), {
              productId: item.existingProductId,
              costPrice: clampPositiveNumber(item.costPrice),
              lastUpdatedByEmail: clampString(userEmail || 'owner@asfitelecom', 160),
              updatedAt: serverTimestamp(),
            });
          }
          const labelName = lang === 'bn' ? item.nameBn : item.nameEn;
          batchItems.push({
            productId: item.existingProductId,
            sku: item.sku,
            name: clampString(labelName, 140),
            qtyAdded: item.qty,
            costPrice: 0,
            sellPrice: item.sellPrice,
            priceCode: item.priceCode,
          });
          stickersForPdf.push({
            id: item.existingProductId,
            name: labelName,
            sku: item.sku,
            price: item.sellPrice,
            priceCode: item.priceCode,
            copies: item.qty,
          });
        } else {
          const prodRef = doc(collection(db, 'products'));
          batch.set(prodRef, {
            nameEn: item.nameEn,
            nameBn: item.nameBn,
            category: item.category,
            descriptionEn: item.details,
            descriptionBn: item.details,
            price: item.sellPrice,
            costPrice: 0,
            stock: item.qty,
            imageUrl: item.imageUrl || 'key:accessories',
            sku: item.sku,
            priceCode: item.priceCode,
            brand: item.brand,
            active: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          if (isBootstrappedOwner) {
            batch.set(doc(db, 'productCosts', prodRef.id), {
              productId: prodRef.id,
              costPrice: clampPositiveNumber(item.costPrice),
              lastUpdatedByEmail: clampString(userEmail || 'owner@asfitelecom', 160),
              updatedAt: serverTimestamp(),
            });
          }
          const labelName = lang === 'bn' ? item.nameBn : item.nameEn;
          batchItems.push({
            productId: prodRef.id,
            sku: item.sku,
            name: clampString(labelName, 140),
            qtyAdded: item.qty,
            costPrice: 0,
            sellPrice: item.sellPrice,
            priceCode: item.priceCode,
          });
          stickersForPdf.push({
            id: prodRef.id,
            name: labelName,
            sku: item.sku,
            price: item.sellPrice,
            priceCode: item.priceCode,
            copies: item.qty,
          });
        }
      }

      const batchCode = generateShortCode('RST');
      const batchRef = doc(collection(db, 'restockBatches'));
      batch.set(batchRef, {
        batchCode,
        supplierNote: clampString(supplierNote || 'Shop Restock Intake', 200),
        itemCount: batchItems.length,
        totalUnits: draftTotals.units,
        totalCostAmount: 0,
        items: batchItems.slice(0, 50),
        recordedByEmail: clampString(userEmail || 'owner@asfitelecom', 160),
        occurredAt,
        createdAt: serverTimestamp(),
      });

      if (isBootstrappedOwner && logExpense && draftTotals.totalCost > 0) {
        const txRef = doc(collection(db, 'transactions'));
        batch.set(txRef, {
          type: 'expense',
          category: 'restock',
          title: clampString(
            `${batchCode}: ${supplierNote || `${batchItems.length} items (${draftTotals.units} pcs)`}`,
            140
          ),
          amount: clampPositiveNumber(draftTotals.totalCost),
          paymentMethod: 'cash',
          customerName: clampString(supplierNote, 100),
          phone: '',
          dueId: '',
          notes: `Restock batch ${batchCode}`,
          occurredAt,
          createdAt: serverTimestamp(),
        });
      }

      await batch.commit();

      setPrintList(stickersForPdf);
      setSelectedPreviewIdx(0);
      setDraftItems([]);
      setSupplierNote('');
      setSubTab('stickers');
      setPdfNotice(
        lang === 'bn'
          ? `ব্যাচ ${batchCode} ইনভেন্টরিতে সেভ হয়েছে! এখন নিচ থেকে PDF ডাউনলোড করুন।`
          : `Batch ${batchCode} saved to inventory! Your barcode stickers are ready to download below.`
      );
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'products/restockBatches');
    } finally {
      setSavingBatch(false);
    }
  };

  const handleLoadAllProductsToPrint = () => {
    const items: StickerPrintItem[] = firestoreProducts
      .filter((p) => p.stock > 0)
      .map((p) => ({
        id: p.id,
        name: lang === 'bn' ? p.nameBn : p.nameEn,
        sku: getEffectiveProductSku(p),
        price: p.price,
        priceCode: getEffectivePriceCode(p),
        copies: Math.min(24, Math.max(1, p.stock)),
      }));
    setPrintList(items);
    setSelectedPreviewIdx(0);
  };

  const handleAddSingleProductToPrint = () => {
    if (!pickerProdId) return;
    const found = firestoreProducts.find((p) => p.id === pickerProdId);
    if (!found) return;
    const skuCode = getEffectiveProductSku(found);
    setPrintList((prev) => {
      const existing = prev.find((i) => i.id === found.id);
      if (existing) {
        return prev.map((i) => (i.id === found.id ? { ...i, copies: i.copies + 1 } : i));
      }
      return [
        ...prev,
        {
          id: found.id,
          name: lang === 'bn' ? found.nameBn : found.nameEn,
          sku: skuCode,
          price: found.price,
          priceCode: getEffectivePriceCode(found),
          copies: Math.max(1, Math.min(24, found.stock || 1)),
        },
      ];
    });
    setPickerProdId('');
  };

  const totalStickersCount = useMemo(
    () => printList.reduce((sum, item) => sum + Math.max(0, item.copies), 0),
    [printList]
  );

  const activePreviewItem = printList[selectedPreviewIdx] || printList[0] || {
    id: 'sample',
    name: lang === 'bn' ? '৩৩ ওয়াট ফাস্ট চার্জার' : '33W Fast Charger & Cable',
    sku: 'AT-330750',
    price: 750,
    priceCode: 'BC5',
    copies: 1,
  };

  const previewStickerImg = useMemo(
    () =>
      renderStickerToDataUrl({
        name: activePreviewItem.name,
        sku: activePreviewItem.sku,
        price: activePreviewItem.price,
        priceCode: activePreviewItem.priceCode,
        showSku: showSkuOnSticker,
        layout,
      }),
    [activePreviewItem, showSkuOnSticker, layout]
  );

  const handleDownloadPdf = () => {
    const { totalStickers, totalPages } = generateStickerPdf({
      items: printList,
      layout,
      showSku: showSkuOnSticker,
      shopName: 'Asfi Telecom',
    });
    if (totalStickers > 0) {
      setPdfNotice(
        lang === 'bn'
          ? `${totalStickers}টি বারকোড স্টিকার (${totalPages} পৃষ্ঠা A4) PDF ডাউনলোড সম্পন্ন হয়েছে।`
          : `Downloaded ${totalStickers} cuttable barcode stickers across ${totalPages} A4 page(s).`
      );
    }
  };

  const handleReprintBatch = (batch: RestockBatch) => {
    const loaded: StickerPrintItem[] = batch.items.map((it) => ({
      id: it.productId,
      name: it.name,
      sku: it.sku,
      price: it.sellPrice,
      priceCode: it.priceCode,
      copies: it.qtyAdded,
    }));
    setPrintList(loaded);
    setSelectedPreviewIdx(0);
    setSubTab('stickers');
    setPdfNotice(
      lang === 'bn'
        ? `${batch.batchCode} ব্যাচের স্টিকার তালিকা লোড হয়েছে।`
        : `Loaded stickers from batch ${batch.batchCode}.`
    );
  };

  const decodedCalc = useMemo(() => decodePriceCode(calcCode), [calcCode]);
  const encodedCalc = useMemo(
    () => encodePriceCode(clampPositiveNumber(Number(calcPrice) || 0)),
    [calcPrice]
  );

  const previewThumbnail = resolveProductImage(imageUrl);

  return (
    <div className="space-y-6">
      {/* Workspace Header & Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#0B1F3A]">
            {lang === 'bn'
              ? 'পণ্য ক্রয়, রিস্টক ও বারকোড স্টিকার'
              : 'Shop Restock & Barcode Sticker Studio'}
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            {lang === 'bn'
              ? 'দোকানে নতুন মালামাল যোগ করুন, ৩-অক্ষরের প্রাইস কোডসহ A4 বারকোড PDF ডাউনলোড করুন।'
              : 'Add new shop purchases with photos & margins, then export cuttable A4 barcode sticker PDFs.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('intake')}
            className={`btn-tactile inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'intake'
                ? 'bg-white text-[#0B1F3A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <PackagePlus className="w-3.5 h-3.5" />
            <span>
              {lang === 'bn' ? `রিস্টক (${draftItems.length})` : `Restock (${draftItems.length})`}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('quickedit')}
            className={`btn-tactile inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'quickedit'
                ? 'bg-white text-[#0B1F3A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'দ্রুত এডিট' : 'Quick Edit'}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('stickers')}
            className={`btn-tactile inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'stickers'
                ? 'bg-white text-[#0B1F3A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Barcode className="w-3.5 h-3.5" />
            <span>
              {lang === 'bn'
                ? `স্টিকার (${totalStickersCount})`
                : `Stickers (${totalStickersCount})`}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`btn-tactile inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'history'
                ? 'bg-white text-[#0B1F3A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>
              {lang === 'bn'
                ? `ইতিহাস (${restockBatches.length})`
                : `History (${restockBatches.length})`}
            </span>
          </button>
        </div>
      </div>

      {/* SUBTAB 1: RESTOCK INTAKE */}
      {subTab === 'intake' && (
        <div className="space-y-6">
          <form
            onSubmit={handleAddToDraft}
            className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setItemMode('new');
                      setExistingId('');
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                      itemMode === 'new'
                        ? 'bg-[#0B1F3A] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {lang === 'bn' ? 'নতুন পণ্য' : 'New Product'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setItemMode('existing')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                      itemMode === 'existing'
                        ? 'bg-[#0B1F3A] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {lang === 'bn' ? 'পুরনো স্টক' : 'Restock Existing'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setCameraOpen(true)}
                  className="btn-tactile min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#EAB308] text-[#0B1F3A] text-xs font-bold rounded-lg hover:bg-[#CA8A04] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ScanLine className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'স্ক্যান করে রিস্টক' : 'Scan to Restock'}</span>
                </button>
              </div>

              <div className="flex items-center gap-2 text-xs text-slate-600 font-mono-num">
                <span>{lang === 'bn' ? '৩-অক্ষর কোড:' : 'Price Cipher:'}</span>
                <span className="px-2 py-1 bg-[#0B1F3A] text-[#EAB308] font-bold rounded">
                  {liveCipher}
                </span>
              </div>
            </div>

            {itemMode === 'existing' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'bn' ? 'তালিকা থেকে পণ্য বাছুন' : 'Choose Existing Catalog Product'}
                </label>
                <select
                  value={existingId}
                  onChange={(e) => handleSelectExisting(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">
                    {lang === 'bn' ? '-- পণ্য নির্বাচন করুন --' : '-- Select product to restock --'}
                  </option>
                  {firestoreProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {(lang === 'bn' ? p.nameBn : p.nameEn)} · {getEffectiveProductSku(p)} ·{' '}
                      {formatBDT(p.price)} (Stock: {p.stock})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Photo Upload + Preview */}
              <div className="lg:col-span-4 space-y-3">
                <label className="block text-xs font-semibold text-slate-700">
                  {lang === 'bn' ? 'পণ্যের ছবি (অটো কম্প্রেসড)' : 'Product Photo (Auto-Compressed)'}
                </label>
                <div className="flex items-center gap-4">
                  <div className="w-24 h-24 rounded-xl border border-slate-200 bg-slate-50 overflow-hidden shrink-0 flex items-center justify-center">
                    {previewThumbnail ? (
                      <img
                        src={previewThumbnail}
                        alt="Product preview"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ImagePlus className="w-6 h-6 text-slate-400" />
                    )}
                  </div>

                  <div className="flex-1 space-y-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                    <input
                      ref={cameraInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={compressingPhoto}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 cursor-pointer"
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'গ্যালারি' : 'Upload Photo'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={compressingPhoto}
                        onClick={() => cameraInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132B4D] cursor-pointer"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'ক্যামেরা' : 'Take Photo'}</span>
                      </button>
                    </div>
                    <select
                      value={imageUrl.startsWith('key:') ? imageUrl : 'custom'}
                      onChange={(e) => {
                        if (e.target.value !== 'custom') {
                          setImageUrl(e.target.value);
                          setPhotoKb(null);
                        }
                      }}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {imageUrl.startsWith('data:image/') && (
                        <option value="custom">
                          {lang === 'bn'
                            ? `আপলোড করা ছবি (${photoKb || '<35'} KB)`
                            : `Compressed Photo (${photoKb || '<35'} KB)`}
                        </option>
                      )}
                      <option value="key:fast_charger">Default: Charger</option>
                      <option value="key:earphones">Default: Headphones</option>
                      <option value="key:memory_card">Default: Memory Card</option>
                      <option value="key:battery">Default: Battery</option>
                      <option value="key:sim_packs">Default: SIM Pack</option>
                      <option value="key:accessories">Default: Accessory</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Names, Category, Brand & Details */}
              <div className="lg:col-span-8 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'bn' ? 'পণ্যের নাম (English) *' : 'Product Name (English) *'}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={nameEn}
                      onChange={(e) => setNameEn(e.target.value)}
                      placeholder="e.g. Baseus 20W Type-C Adapter"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'bn' ? 'পণ্যের নাম (বাংলা)' : 'Product Name (Bengali Optional)'}
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={nameBn}
                      onChange={(e) => setNameBn(e.target.value)}
                      placeholder="যেমন: বেসাস ২০W এডাপ্টার"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'bn' ? 'ক্যাটাগরি' : 'Category'}
                    </label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value as ProductCategory)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                    >
                      {(Object.keys(CATEGORY_LABELS) as ProductCategory[]).map((cat) => (
                        <option key={cat} value={cat}>
                          {lang === 'bn' ? CATEGORY_LABELS[cat].bn : CATEGORY_LABELS[cat].en}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'bn' ? 'ব্র্যান্ড' : 'Brand'}
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={brand}
                      onChange={(e) => setBrand(e.target.value)}
                      placeholder="e.g. Anker, Remax"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'bn' ? 'SKU বারকোড কোড' : 'Barcode SKU'}
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        maxLength={24}
                        value={sku}
                        onChange={(e) => setSku(e.target.value.toUpperCase())}
                        className="flex-1 min-w-0 px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => setSku(generateProductSku(allKnownSkus))}
                        title="Generate fresh SKU"
                        className="px-2.5 border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-slate-600" />
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'বিস্তারিত বিবরণ' : 'Product Details / Specs'}
                  </label>
                  <input
                    type="text"
                    maxLength={400}
                    value={details}
                    onChange={(e) => setDetails(e.target.value)}
                    placeholder={
                      lang === 'bn'
                        ? 'ওয়ারেন্টি, কালার, মডেল বা পণ্যের বিবরণ লিখুন...'
                        : 'Warranty, compatible models, wattage, color, or specs...'
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            </div>

            {/* Pricing & Quantity Strip */}
            <div
              className={`grid grid-cols-1 gap-3 pt-2 border-t border-slate-100 ${
                isBootstrappedOwner ? 'sm:grid-cols-4' : 'sm:grid-cols-3'
              }`}
            >
              {isBootstrappedOwner && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'ক্রয় মূল্য (৳ মালিক)' : 'Cost Price (৳ Owner)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={10000000}
                    required
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    placeholder="450"
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'bn' ? 'বিক্রয় মূল্য (৳ Sell) *' : 'Selling Price (৳) *'}
                </label>
                <input
                  type="number"
                  min={1}
                  max={10000000}
                  required
                  value={sellPrice}
                  onChange={(e) => setSellPrice(e.target.value)}
                  placeholder="750"
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 text-sm font-mono-num font-bold border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'bn' ? 'ক্রয়ের পরিমাণ (স্টক) *' : 'Stock Qty Bought (pcs) *'}
                </label>
                <input
                  ref={qtyInputRef}
                  type="number"
                  min={1}
                  max={10000}
                  required
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 text-sm font-mono-num font-bold border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex flex-col justify-end">
                <button
                  type="submit"
                  className="btn-tactile w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 py-2.5 px-4 bg-[#EAB308] text-[#0B1F3A] text-sm font-bold rounded-lg hover:bg-[#CA8A04] whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'ব্যাচে যোগ করুন' : 'Add to Batch'}</span>
                </button>
              </div>
            </div>

            {liveSellNum > 0 && (
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2">
                {isBootstrappedOwner && (
                  <>
                    <span>
                      {lang === 'bn' ? 'প্রতি পিসে লাভ:' : 'Unit Margin:'}{' '}
                      <strong
                        className={`font-mono-num ${
                          liveSellNum - liveCostNum >= 0 ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {liveSellNum - liveCostNum >= 0 ? '+' : ''}
                        {formatBDT(liveSellNum - liveCostNum)}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span>
                  {lang === 'bn' ? 'স্টিকার কোড:' : 'Sticker Cipher:'}{' '}
                  <strong className="font-mono-num text-[#0B1F3A]">{liveCipher}</strong>
                  {liveSellNum % 10 !== 0 && (
                    <span className="text-slate-500 ml-1">
                      (rounded down to ৳{Math.floor(liveSellNum / 10) * 10} for 3-char tag)
                    </span>
                  )}
                </span>
                {isBootstrappedOwner && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {lang === 'bn' ? 'মোট ক্রয় খরচ:' : 'Line Cost:'}{' '}
                      <strong className="font-mono-num text-[#0B1F3A]">
                        {formatBDT(liveCostNum * liveQtyNum)}
                      </strong>
                    </span>
                  </>
                )}
              </div>
            )}

            {formMsg && (
              <p
                className={`text-xs font-medium px-3 py-2 rounded-lg border ${
                  formMsg.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {formMsg.text}
              </p>
            )}
          </form>

          {/* Draft Restock Queue Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-[#0B1F3A]">
                  {lang === 'bn' ? 'বর্তমান রিস্টক তালিকা' : 'Active Restock Batch Queue'}
                </h3>
                <p className="text-xs text-slate-500">
                  {draftItems.length}{' '}
                  {lang === 'bn' ? 'আইটেম · মোট' : 'items ·'}{' '}
                  <span className="font-mono-num font-semibold">{draftTotals.units} pcs</span>
                  {isBootstrappedOwner && (
                    <>
                      {' · '}
                      {lang === 'bn' ? 'ক্রয় মূল্য:' : 'Total Cost:'}{' '}
                      <span className="font-mono-num font-semibold text-[#0B1F3A]">
                        {formatBDT(draftTotals.totalCost)}
                      </span>
                    </>
                  )}
                </p>
              </div>
              {draftItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDraftItems([])}
                  className="text-xs font-semibold text-red-600 hover:underline cursor-pointer"
                >
                  {lang === 'bn' ? 'তালিকা খালি করুন' : 'Clear Batch'}
                </button>
              )}
            </div>

            {draftItems.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">
                {lang === 'bn'
                  ? 'উপরের ফর্ম থেকে দোকানের কেনা পণ্য যোগ করুন। সব পণ্য যোগ হয়ে গেলে একসাথে সেভ করে বারকোড স্টিকার PDF ডাউনলোড করতে পারবেন।'
                  : 'Add items bought for your shop above. Once added, save the entire batch at once and jump straight to downloading your cuttable barcode sticker PDF.'}
              </p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                        <th className="py-3 px-4">{lang === 'bn' ? 'পণ্য' : 'Product'}</th>
                        <th className="py-3 px-4">SKU / Code</th>
                        {isBootstrappedOwner && (
                          <th className="py-3 px-4 text-right">{lang === 'bn' ? 'ক্রয়' : 'Cost'}</th>
                        )}
                        <th className="py-3 px-4 text-right">{lang === 'bn' ? 'বিক্রয়' : 'Sell'}</th>
                        <th className="py-3 px-4 text-center">{lang === 'bn' ? 'সংখ্যা' : 'Qty'}</th>
                        {isBootstrappedOwner && (
                          <th className="py-3 px-4 text-right">{lang === 'bn' ? 'মোট খরচ' : 'Line Cost'}</th>
                        )}
                        <th className="py-3 px-4 text-right"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {draftItems.map((row) => {
                        const thumb = resolveProductImage(row.imageUrl);
                        return (
                          <tr key={row.tempId} className="hover:bg-slate-50">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-lg border border-slate-200 bg-slate-100 overflow-hidden shrink-0">
                                  {thumb && (
                                    <img
                                      src={thumb}
                                      alt={row.nameEn}
                                      className="w-full h-full object-cover"
                                    />
                                  )}
                                </div>
                                <div>
                                  <p className="font-semibold text-slate-900">
                                    {lang === 'bn' ? row.nameBn : row.nameEn}
                                  </p>
                                  <p className="text-xs text-slate-500">
                                    {row.mode === 'new'
                                      ? lang === 'bn'
                                        ? 'নতুন পণ্য'
                                        : 'New item'
                                      : lang === 'bn'
                                      ? 'স্টক আপডেট'
                                      : 'Restock'}
                                    {' · '}
                                    {lang === 'bn'
                                      ? CATEGORY_LABELS[row.category].bn
                                      : CATEGORY_LABELS[row.category].en}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-4 font-mono-num text-xs">
                              <span className="font-bold text-[#0B1F3A]">{row.priceCode}</span>
                              <span className="text-slate-400 mx-1">·</span>
                              <span className="text-slate-600">{row.sku}</span>
                            </td>
                            {isBootstrappedOwner && (
                              <td className="py-3 px-4 text-right font-mono-num text-slate-600">
                                {formatBDT(row.costPrice)}
                              </td>
                            )}
                            <td className="py-3 px-4 text-right font-mono-num font-bold text-[#0B1F3A]">
                              {formatBDT(row.sellPrice)}
                            </td>
                            <td className="py-3 px-4 text-center">
                              <input
                                type="number"
                                min={1}
                                max={10000}
                                value={row.qty}
                                onChange={(e) => {
                                  const nextQty = Math.max(1, Math.round(Number(e.target.value) || 1));
                                  setDraftItems((prev) =>
                                    prev.map((d) =>
                                      d.tempId === row.tempId ? { ...d, qty: nextQty } : d
                                    )
                                  );
                                }}
                                className="w-16 text-center px-2 py-1 text-xs font-mono-num font-bold border border-slate-300 rounded"
                              />
                            </td>
                            {isBootstrappedOwner && (
                              <td className="py-3 px-4 text-right font-mono-num font-semibold text-slate-900">
                                {formatBDT(row.costPrice * row.qty)}
                              </td>
                            )}
                            <td className="py-3 px-4 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftItems((prev) =>
                                    prev.filter((d) => d.tempId !== row.tempId)
                                  )
                                }
                                aria-label="Remove item"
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

                {/* Batch Commit Controls */}
                <div className="p-4 sm:p-5 bg-slate-50 border-t border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-3 flex-1">
                    <input
                      type="text"
                      maxLength={200}
                      value={supplierNote}
                      onChange={(e) => setSupplierNote(e.target.value)}
                      placeholder={
                        lang === 'bn'
                          ? 'পাইকারি বাজার / সাপ্লায়ার নোট (ঐচ্ছিক)'
                          : 'Supplier / wholesale market note (optional)'
                      }
                      className="flex-1 min-w-[200px] px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                    />
                    <input
                      type="date"
                      value={occurredAt}
                      onChange={(e) => setOccurredAt(e.target.value)}
                      className="px-3 py-2 text-xs font-mono-num bg-white border border-slate-300 rounded-lg"
                    />
                    {isBootstrappedOwner && (
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={logExpense}
                          onChange={(e) => setLogExpense(e.target.checked)}
                          className="rounded border-slate-300"
                        />
                        <span>
                          {lang === 'bn'
                            ? `ক্রয় খরচ (${formatBDT(draftTotals.totalCost)}) খরচের খাতায় যোগ করুন`
                            : `Record ${formatBDT(draftTotals.totalCost)} in Shop Expenses`}
                        </span>
                      </label>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={savingBatch}
                    onClick={() => void handleSaveRestockBatch()}
                    className="btn-tactile min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg hover:bg-[#132B4D] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4 text-[#EAB308]" />
                    <span>
                      {savingBatch
                        ? lang === 'bn'
                          ? 'সেভ হচ্ছে...'
                          : 'Saving Batch...'
                        : lang === 'bn'
                        ? 'ইনভেন্টরি সেভ ও স্টিকার তৈরি'
                        : 'Save Batch & Generate Stickers'}
                    </span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: QUICK EDIT STOCK & PRICE TABLE */}
      {subTab === 'quickedit' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-3.5 sm:p-4 border-b border-slate-200 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder={
                  lang === 'bn'
                    ? 'নাম, SKU বা কোড (BC5) দিয়ে খুঁজুন...'
                    : 'Search name, SKU, or cipher (e.g. BC5)...'
                }
                className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#EAB308]"
              />
            </div>
            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="btn-tactile min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#EAB308] text-[#0B1F3A] text-xs font-bold rounded-lg hover:bg-[#CA8A04] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              <span>{lang === 'bn' ? 'স্ক্যান' : 'Scan'}</span>
            </button>
          </div>

          {filteredQuickProducts.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">
              {lang === 'bn' ? 'কোনো পণ্য পাওয়া যায়নি।' : 'No matching products found.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredQuickProducts.map((prod) => {
                const ownerCostVal = productCostsMap[prod.id] ?? 0;
                const rowEdit = quickEdits[prod.id] || {
                  stock: String(prod.stock),
                  price: String(prod.price),
                  cost: String(ownerCostVal),
                };
                const isDirty = Boolean(quickEdits[prod.id]);
                const isSavingRow = savingQuickId === prod.id;
                const isSavedRow = savedQuickId === prod.id;

                const updateField = (field: 'stock' | 'price' | 'cost', value: string) => {
                  setQuickEdits((prev) => ({
                    ...prev,
                    [prod.id]: {
                      stock: prev[prod.id]?.stock ?? String(prod.stock),
                      price: prev[prod.id]?.price ?? String(prod.price),
                      cost: prev[prod.id]?.cost ?? String(ownerCostVal),
                      [field]: value,
                    },
                  }));
                };

                const adjustStockDelta = (delta: number) => {
                  const currentNum = Number(rowEdit.stock) || 0;
                  updateField('stock', String(Math.max(0, Math.round(currentNum + delta))));
                };

                return (
                  <div
                    key={prod.id}
                    className="p-3 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {lang === 'bn' ? prod.nameBn : prod.nameEn}
                      </p>
                      <p className="text-xs font-mono-num text-slate-500">
                        <span className="font-bold text-[#0B1F3A]">
                          {getEffectivePriceCode(prod)}
                        </span>{' '}
                        · {getEffectiveProductSku(prod)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 sm:gap-3 shrink-0">
                      {/* Stock Stepper + Input */}
                      <div className="flex items-center border border-slate-300 rounded-lg overflow-hidden bg-white">
                        <button
                          type="button"
                          onClick={() => adjustStockDelta(-1)}
                          aria-label="Decrease stock"
                          className="min-w-[38px] min-h-[42px] sm:min-h-[34px] flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={1000000}
                          value={rowEdit.stock}
                          onChange={(e) => updateField('stock', e.target.value)}
                          aria-label="Stock"
                          className="w-14 min-h-[42px] sm:min-h-[34px] text-center text-xs font-mono-num font-bold text-[#0B1F3A] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => adjustStockDelta(1)}
                          aria-label="Increase stock"
                          className="min-w-[38px] min-h-[42px] sm:min-h-[34px] flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Default Sell Price */}
                      <div className="flex items-center gap-1">
                        <span className="text-[11px] font-semibold text-slate-500">
                          {lang === 'bn' ? 'বিক্রয় ৳' : 'Sell ৳'}
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={10000000}
                          value={rowEdit.price}
                          onChange={(e) => updateField('price', e.target.value)}
                          aria-label="Default sell price"
                          className="w-20 min-h-[42px] sm:min-h-[34px] px-2 text-right text-xs font-mono-num font-bold border border-slate-300 rounded-lg bg-white"
                        />
                      </div>

                      {/* Owner-Only Cost Price */}
                      {isBootstrappedOwner && (
                        <div className="flex items-center gap-1">
                          <span className="text-[11px] font-semibold text-slate-500">
                            {lang === 'bn' ? 'ক্রয় ৳' : 'Cost ৳'}
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={10000000}
                            value={rowEdit.cost}
                            onChange={(e) => updateField('cost', e.target.value)}
                            aria-label="Owner cost price"
                            className="w-20 min-h-[42px] sm:min-h-[34px] px-2 text-right text-xs font-mono-num border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={!isDirty || isSavingRow}
                        onClick={() => void handleQuickSaveRow(prod)}
                        className={`btn-tactile min-h-[42px] sm:min-h-[34px] inline-flex items-center gap-1 px-3 text-xs font-bold rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          isSavedRow
                            ? 'bg-emerald-600 text-white'
                            : isDirty
                            ? 'bg-[#0B1F3A] text-white hover:bg-[#132B4D]'
                            : 'bg-slate-100 text-slate-400 cursor-default'
                        }`}
                      >
                        {isSavedRow ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{lang === 'bn' ? 'সেভ' : 'Saved'}</span>
                          </>
                        ) : (
                          <>
                            <Save className="w-3.5 h-3.5" />
                            <span>{isSavingRow ? '...' : lang === 'bn' ? 'সেভ' : 'Save'}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: STICKER PDF STUDIO & CIPHER CALCULATOR */}
      {subTab === 'stickers' && (
        <div className="space-y-6">
          {pdfNotice && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3 text-xs font-semibold flex items-center justify-between gap-2">
              <span>{pdfNotice}</span>
              <button
                type="button"
                onClick={() => setPdfNotice('')}
                className="text-emerald-700 hover:underline cursor-pointer"
              >
                OK
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Print Queue & Layout Settings */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <h3 className="text-base font-bold text-[#0B1F3A]">
                  {lang === 'bn' ? 'প্রিন্ট করার স্টিকার তালিকা' : 'Barcode Stickers to Print'}
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleLoadAllProductsToPrint}
                    className="px-3 py-1.5 text-xs font-semibold border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    {lang === 'bn' ? 'সব স্টক পণ্য আনুন' : 'Load All In-Stock'}
                  </button>
                  {printList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPrintList([])}
                      className="px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                    >
                      {lang === 'bn' ? 'মুছুন' : 'Clear'}
                    </button>
                  )}
                </div>
              </div>

              {/* Add individual product picker */}
              <div className="flex gap-2">
                <select
                  value={pickerProdId}
                  onChange={(e) => setPickerProdId(e.target.value)}
                  className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">
                    {lang === 'bn' ? '+ তালিকা থেকে আরও পণ্য যোগ করুন' : '+ Add product to sticker sheet'}
                  </option>
                  {firestoreProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {(lang === 'bn' ? p.nameBn : p.nameEn)} ({getEffectivePriceCode(p)} · {formatBDT(p.price)})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAddSingleProductToPrint}
                  disabled={!pickerProdId}
                  className="px-3.5 py-2 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {printList.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  {lang === 'bn'
                    ? 'কোনো স্টিকার সিলেক্ট করা হয়নি। রিস্টক ব্যাচ সেভ করুন অথবা "সব স্টক পণ্য আনুন" চাপুন।'
                    : 'No items queued yet. Save a restock batch or add products above to generate your PDF.'}
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden max-h-96 overflow-y-auto">
                  {printList.map((item, idx) => (
                    <div
                      key={item.id}
                      onClick={() => setSelectedPreviewIdx(idx)}
                      className={`p-3 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                        selectedPreviewIdx === idx ? 'bg-amber-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">{item.name}</p>
                        <p className="text-xs font-mono-num text-slate-500">
                          <span className="font-bold text-[#0B1F3A]">
                            {item.priceCode || encodePriceCode(item.price)}
                          </span>{' '}
                          · {item.sku} · {formatBDT(item.price)}
                        </p>
                      </div>

                      <div
                        className="flex items-center gap-2 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <label className="text-[11px] text-slate-500">
                          {lang === 'bn' ? 'সংখ্যা' : 'Qty'}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={300}
                          value={item.copies}
                          onChange={(e) => {
                            const val = Math.max(0, Math.min(300, Math.round(Number(e.target.value) || 0)));
                            setPrintList((prev) =>
                              prev.map((row) => (row.id === item.id ? { ...row, copies: val } : row))
                            );
                          }}
                          className="w-16 text-center px-2 py-1 text-xs font-mono-num font-bold border border-slate-300 rounded"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setPrintList((prev) => prev.filter((row) => row.id !== item.id))
                          }
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Sheet Options & Export CTA */}
              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setLayout('a4_40')}
                      className={`px-2.5 py-1 font-semibold rounded cursor-pointer ${
                        layout === 'a4_40'
                          ? 'bg-[#0B1F3A] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      A4 · 40 / page (4×10)
                    </button>
                    <button
                      type="button"
                      onClick={() => setLayout('a4_30')}
                      className={`px-2.5 py-1 font-semibold rounded cursor-pointer ${
                        layout === 'a4_30'
                          ? 'bg-[#0B1F3A] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      A4 · 30 / page (3×10)
                    </button>
                    <button
                      type="button"
                      onClick={() => setLayout('a4_24')}
                      className={`px-2.5 py-1 font-semibold rounded cursor-pointer ${
                        layout === 'a4_24'
                          ? 'bg-[#0B1F3A] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      A4 · 24 / page (3×8)
                    </button>
                  </div>

                  <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showSkuOnSticker}
                      onChange={(e) => setShowSkuOnSticker(e.target.checked)}
                    />
                    <span>{lang === 'bn' ? 'SKU দেখান' : 'Show SKU ID'}</span>
                  </label>
                </div>

                <button
                  type="button"
                  disabled={totalStickersCount === 0}
                  onClick={handleDownloadPdf}
                  className="btn-tactile inline-flex items-center gap-2 px-5 py-2.5 bg-[#EAB308] text-[#0B1F3A] text-xs font-bold rounded-lg hover:bg-[#CA8A04] disabled:opacity-40 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    {lang === 'bn'
                      ? `PDF ডাউনলোড (${totalStickersCount} স্টিকার)`
                      : `Download Sticker PDF (${totalStickersCount} pcs)`}
                  </span>
                </button>
              </div>
            </div>

            {/* Right: Live WYSIWYG Sticker Card Preview + 3-Char Cipher Calculator */}
            <div className="lg:col-span-5 space-y-5">
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[#0B1F3A] inline-flex items-center gap-1.5">
                    <Printer className="w-4 h-4 text-[#EAB308]" />
                    <span>{lang === 'bn' ? 'স্টিকার প্রিভিউ' : 'Live Cuttable Sticker Preview'}</span>
                  </h3>
                  <span className="text-[11px] text-slate-500">
                    {layout === 'a4_40'
                      ? '48 × 26 mm'
                      : layout === 'a4_24'
                      ? '63 × 34 mm'
                      : '63 × 27 mm'}
                  </span>
                </div>

                <div className="p-4 bg-slate-100 rounded-lg border border-dashed border-slate-300 flex items-center justify-center">
                  {previewStickerImg && (
                    <img
                      src={previewStickerImg}
                      alt="Sticker preview"
                      className="w-full max-w-[320px] rounded shadow-sm bg-white"
                    />
                  )}
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  {lang === 'bn'
                    ? 'প্রতিটি স্টিকারের উপরে পণ্যের নাম, মাঝে স্ক্যানযোগ্য বারকোড এবং নিচে ৩-অক্ষরের প্রাইস কোড (+ SKU) থাকবে — কোনো টাকা মূল্য লেখা থাকবে না।'
                    : 'Every sticker displays Product Name at top, scannable Code128 barcode in the middle, and 3-char cipher (+ optional SKU) at bottom — no price printed on sticker.'}
                </p>
              </div>

              {/* Interactive 3-Char Cipher Calculator */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-[#0B1F3A] inline-flex items-center gap-1.5">
                  <Calculator className="w-4 h-4 text-[#0B1F3A]" />
                  <span>
                    {lang === 'bn' ? '৩-অক্ষরের প্রাইস কোড ক্যালকুলেটর' : '3-Char Price Cipher Calculator'}
                  </span>
                </h3>
                <p className="text-[11px] text-slate-500">
                  A=0–499, B=500–999, C=1000–1499, D=1500–1999 · A–E (+0..400) · 0–9 (+0..90)
                </p>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-600">
                      {lang === 'bn' ? 'দাম লিখুন (৳)' : 'Price (৳) → Code'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={calcPrice}
                      onChange={(e) => setCalcPrice(e.target.value)}
                      className="w-full px-3 py-1.5 text-sm font-mono-num border border-slate-300 rounded-lg"
                    />
                    <p className="text-xs font-mono-num font-bold text-[#0B1F3A]">
                      → {encodedCalc}
                    </p>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-600">
                      {lang === 'bn' ? 'কোড লিখুন (যেমন BC5)' : 'Code → Price (৳)'}
                    </label>
                    <input
                      type="text"
                      maxLength={5}
                      value={calcCode}
                      onChange={(e) => setCalcCode(e.target.value.toUpperCase())}
                      className="w-full px-3 py-1.5 text-sm font-mono-num uppercase border border-slate-300 rounded-lg"
                    />
                    <p className="text-xs font-mono-num font-bold text-emerald-700">
                      {decodedCalc.valid ? `→ ${formatBDT(decodedCalc.amount)}` : 'Invalid code'}
                    </p>
                  </div>
                </div>
                {decodedCalc.valid && (
                  <p className="text-[11px] font-mono-num text-slate-500">
                    {decodedCalc.breakdown}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: RESTOCK HISTORY */}
      {subTab === 'history' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {restockBatches.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">
              {lang === 'bn'
                ? 'এখনো কোনো রিস্টক ব্যাচ রেকর্ড করা হয়নি।'
                : 'No restock batches saved yet.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-200">
              {restockBatches.map((batch) => (
                <div
                  key={batch.id}
                  className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono-num font-bold text-[#0B1F3A]">
                        {batch.batchCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">{batch.occurredAt}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {batch.itemCount} items ({batch.totalUnits} pcs)
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900">{batch.supplierNote}</p>
                    <p className="text-xs text-slate-500 truncate max-w-xl">
                      {batch.items.map((it) => `${it.name} ×${it.qtyAdded} (${it.priceCode})`).join(', ')}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {isBootstrappedOwner && batch.totalCostAmount > 0 && (
                      <span className="text-sm font-bold font-mono-num text-[#0B1F3A]">
                        {formatBDT(batch.totalCostAmount)}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleReprintBatch(batch)}
                      className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-[#EAB308] text-[#0B1F3A] rounded-lg hover:bg-[#CA8A04] cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'স্টিকার প্রিন্ট' : 'Reprint Stickers'}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Camera Barcode Scanner for Scan-to-Restock & Quick Edit Search */}
      <BarcodeCameraModal
        open={cameraOpen}
        lang={lang}
        onClose={() => setCameraOpen(false)}
        onDetected={(code) => handleBarcodeMatch(code)}
      />
    </div>
  );
};
