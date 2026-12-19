import React, { useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  increment,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { Plus, Trash2, CheckCircle2, Pencil, X, ShieldCheck, MessageCircle, Copy, Check } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import {
  CATEGORY_LABELS,
  ORDER_STATUS_LABELS,
  REPAIR_STATUS_LABELS,
  SERVICE_CATEGORY_LABELS,
  WARRANTY_PRESETS,
  t,
} from '../../i18n/translations';
import {
  buildCustomerWhatsAppUrl,
  copyTextToClipboard,
  formatRepairReceiptText,
} from '../../utils/whatsapp';
import {
  encodePriceCode,
  generateProductSku,
  getEffectivePriceCode,
  getEffectiveProductSku,
} from '../../utils/barcodeCipher';
import {
  clampPositiveNumber,
  clampString,
  computeExpiryDate,
  formatBDT,
  getWarrantyDaysLeft,
  todayIsoDate,
  type Language,
  type Order,
  type OrderStatus,
  type Product,
  type ProductCategory,
  type RepairService,
  type RepairStatus,
  type RepairTicket,
  type SaleProfitLogItem,
  type ServiceCategory,
} from '../../types';

interface CatalogOrdersTabProps {
  lang: Language;
  products: Product[];
  services: RepairService[];
  orders: Order[];
  repairs: RepairTicket[];
  isBootstrappedOwner: boolean;
  userEmail: string;
  productCostsMap: Record<string, number>;
  onChanged: () => void;
}

export const CatalogOrdersTab: React.FC<CatalogOrdersTabProps> = ({
  lang,
  products,
  services,
  orders,
  repairs,
  isBootstrappedOwner,
  userEmail,
  productCostsMap,
  onChanged,
}) => {
  const copy = t(lang);
  const [subTab, setSubTab] = useState<'orders' | 'repairs' | 'products' | 'services'>('orders');

  // New Product form
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [pNameEn, setPNameEn] = useState('');
  const [pNameBn, setPNameBn] = useState('');
  const [pBrand, setPBrand] = useState('');
  const [pCat, setPCat] = useState<ProductCategory>('accessories');
  const [pPrice, setPPrice] = useState('');
  const [pComparePrice, setPComparePrice] = useState('');
  const [pCost, setPCost] = useState('');
  const [pStock, setPStock] = useState('10');
  const [pImgKey, setPImgKey] = useState('key:accessories');
  const [pDesc, setPDesc] = useState('');

  // Edit Product modal
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editNameEn, setEditNameEn] = useState('');
  const [editNameBn, setEditNameBn] = useState('');
  const [editBrand, setEditBrand] = useState('');
  const [editCat, setEditCat] = useState<ProductCategory>('accessories');
  const [editPrice, setEditPrice] = useState('');
  const [editComparePrice, setEditComparePrice] = useState('');
  const [editCost, setEditCost] = useState('');
  const [editStock, setEditStock] = useState('');
  const [editImgKey, setEditImgKey] = useState('key:accessories');

  // New Service form
  const [showAddService, setShowAddService] = useState(false);
  const [sTitleEn, setSTitleEn] = useState('');
  const [sTitleBn, setSTitleBn] = useState('');
  const [sCat, setSCat] = useState<ServiceCategory>('display');
  const [sPrice, setSPrice] = useState('');
  const [sTurnaround, setSTurnaround] = useState('1 Hour');
  const [warrantyFilter, setWarrantyFilter] = useState<'all' | 'active_warranty'>('all');

  const firestoreProducts = products.filter((p) => !p.isPreviewOnly);
  const firestoreServices = services.filter((s) => !s.isPreviewOnly);

  const filteredRepairs =
    warrantyFilter === 'active_warranty'
      ? repairs.filter((r) => {
          const daysLeft = getWarrantyDaysLeft(r.warrantyExpiresAt);
          return (r.warrantyDays || 0) > 0 && daysLeft !== null && daysLeft >= 0;
        })
      : repairs;

  const openEditProduct = (prod: Product) => {
    setEditingProduct(prod);
    setEditNameEn(prod.nameEn);
    setEditNameBn(prod.nameBn);
    setEditBrand(prod.brand || '');
    setEditCat(prod.category);
    setEditPrice(String(prod.price));
    setEditComparePrice(prod.compareAtPrice ? String(prod.compareAtPrice) : '');
    setEditCost(isBootstrappedOwner ? String(productCostsMap[prod.id] ?? 0) : '');
    setEditStock(String(prod.stock));
    setEditImgKey(prod.imageUrl || 'key:accessories');
  };

  const handleSaveEditProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    try {
      const nextSell = clampPositiveNumber(Number(editPrice) || 0);
      const batch = writeBatch(db);
      batch.update(doc(db, 'products', editingProduct.id), {
        nameEn: clampString(editNameEn || editNameBn, 120),
        nameBn: clampString(editNameBn || editNameEn, 120),
        brand: clampString(editBrand, 60),
        category: editCat,
        price: nextSell,
        compareAtPrice: clampPositiveNumber(Number(editComparePrice) || 0),
        costPrice: 0,
        stock: Math.round(clampPositiveNumber(Number(editStock) || 0)),
        imageUrl: clampString(editImgKey, 45000),
        sku: getEffectiveProductSku(editingProduct),
        priceCode: encodePriceCode(nextSell),
        updatedAt: serverTimestamp(),
      });
      if (isBootstrappedOwner) {
        batch.set(doc(db, 'productCosts', editingProduct.id), {
          productId: editingProduct.id,
          costPrice: clampPositiveNumber(Number(editCost) || 0),
          lastUpdatedByEmail: clampString(userEmail || 'owner@asfitelecom', 160),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setEditingProduct(null);
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `products/${editingProduct.id}`);
    }
  };

  const handleAdvanceOrder = async (order: Order, nextStatus: OrderStatus, recordSale: boolean) => {
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', order.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });

      if (recordSale) {
        const txRef = doc(collection(db, 'transactions'));
        const occurredAt = todayIsoDate();
        batch.set(txRef, {
          type: 'sale',
          category: 'online_order',
          title: clampString(`${order.orderCode}: ${order.itemsSummary}`, 140),
          amount: clampPositiveNumber(order.totalAmount),
          paymentMethod: 'cash',
          customerName: order.customerName,
          phone: order.phone,
          dueId: '',
          notes: `Online ${order.deliveryType}`,
          occurredAt,
          createdAt: serverTimestamp(),
        });

        if (order.items.length > 0) {
          const profitRef = doc(collection(db, 'saleProfitLogs'));
          let totalCost = 0;
          const profitItems: SaleProfitLogItem[] = order.items.slice(0, 40).map((item) => {
            const matchedProd = firestoreProducts.find((p) => p.id === item.productId);
            const unitCost = isBootstrappedOwner
              ? clampPositiveNumber(productCostsMap[item.productId] ?? 0)
              : -1;
            if (isBootstrappedOwner && unitCost >= 0) {
              totalCost += unitCost * Math.max(0, item.qty);
            }
            return {
              productId: item.productId,
              sku: matchedProd ? clampString(getEffectiveProductSku(matchedProd), 32) : 'ONLINE',
              name: clampString(item.name, 140),
              qty: Math.max(1, Math.min(10000, Math.round(item.qty))),
              unitSellPrice: clampPositiveNumber(item.price),
              unitCostSnapshot: unitCost,
            };
          });
          batch.set(profitRef, {
            transactionId: txRef.id,
            occurredAt,
            items: profitItems,
            totalSellAmount: clampPositiveNumber(order.totalAmount),
            recordedByRole: isBootstrappedOwner ? 'owner' : 'staff',
            recordedByEmail: clampString(userEmail || 'staff@asfitelecom', 160),
            hasCostSnapshot: isBootstrappedOwner,
            totalCostAmount: isBootstrappedOwner ? clampPositiveNumber(totalCost) : 0,
            createdAt: serverTimestamp(),
          });
        }

        for (const item of order.items) {
          const matchedProd = firestoreProducts.find((p) => p.id === item.productId);
          if (matchedProd && matchedProd.stock >= item.qty) {
            batch.update(doc(db, 'products', matchedProd.id), {
              stock: increment(-item.qty),
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      await batch.commit();
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `orders/${order.id}`);
    }
  };

  const handleUpdateRepair = async (
    ticket: RepairTicket,
    nextStatus: RepairStatus,
    finalCostValue: number,
    warrantyDaysValue: number,
    recordIncome: boolean
  ) => {
    const safeDays = Math.max(0, Math.min(365, Math.round(warrantyDaysValue || 0)));
    const expiresAt =
      safeDays > 0
        ? ticket.warrantyDays === safeDays && ticket.warrantyExpiresAt
          ? ticket.warrantyExpiresAt
          : computeExpiryDate(todayIsoDate(), safeDays)
        : '';

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'repairs', ticket.id), {
        status: nextStatus,
        finalCost: clampPositiveNumber(finalCostValue),
        warrantyDays: safeDays,
        warrantyExpiresAt: expiresAt,
        updatedAt: serverTimestamp(),
      });

      if (recordIncome && finalCostValue > 0) {
        const txRef = doc(collection(db, 'transactions'));
        batch.set(txRef, {
          type: 'repair_income',
          category: ticket.issueCategory,
          title: clampString(`${ticket.ticketCode}: ${ticket.deviceModel}`, 140),
          amount: clampPositiveNumber(finalCostValue),
          paymentMethod: 'cash',
          customerName: ticket.customerName,
          phone: ticket.phone,
          dueId: '',
          notes: ticket.issueNotes.slice(0, 300),
          occurredAt: todayIsoDate(),
          createdAt: serverTimestamp(),
        });
      }

      await batch.commit();
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `repairs/${ticket.id}`);
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pNameEn.trim() && !pNameBn.trim()) return;
    try {
      const sellVal = clampPositiveNumber(Number(pPrice) || 0);
      const batch = writeBatch(db);
      const prodRef = doc(collection(db, 'products'));
      batch.set(prodRef, {
        nameEn: clampString(pNameEn || pNameBn, 120),
        nameBn: clampString(pNameBn || pNameEn, 120),
        brand: clampString(pBrand, 60),
        category: pCat,
        descriptionEn: clampString(pDesc || 'Genuine mobile accessory at Asfi Telecom.', 400),
        descriptionBn: clampString(pDesc || 'আসফি টেলিকমের মানসম্মত মোবাইল এক্সেসরিজ।', 400),
        price: sellVal,
        compareAtPrice: clampPositiveNumber(Number(pComparePrice) || 0),
        costPrice: 0,
        stock: Math.round(clampPositiveNumber(Number(pStock) || 0)),
        imageUrl: pImgKey,
        sku: generateProductSku(firestoreProducts.map((p) => getEffectiveProductSku(p))),
        priceCode: encodePriceCode(sellVal),
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (isBootstrappedOwner) {
        batch.set(doc(db, 'productCosts', prodRef.id), {
          productId: prodRef.id,
          costPrice: clampPositiveNumber(Number(pCost) || 0),
          lastUpdatedByEmail: clampString(userEmail || 'owner@asfitelecom', 160),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setPNameEn('');
      setPNameBn('');
      setPBrand('');
      setPPrice('');
      setPComparePrice('');
      setPCost('');
      setPDesc('');
      setShowAddProduct(false);
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'products');
    }
  };

  const handleAdjustStock = async (prod: Product, delta: number) => {
    const nextStock = Math.max(0, prod.stock + delta);
    try {
      await updateDoc(doc(db, 'products', prod.id), {
        stock: nextStock,
        updatedAt: serverTimestamp(),
      });
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `products/${prod.id}`);
    }
  };

  const handleDeleteProduct = async (prodId: string) => {
    try {
      await deleteDoc(doc(db, 'products', prodId));
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `products/${prodId}`);
    }
  };

  const handleCreateService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sTitleEn.trim() && !sTitleBn.trim()) return;
    try {
      await addDoc(collection(db, 'services'), {
        titleEn: clampString(sTitleEn || sTitleBn, 120),
        titleBn: clampString(sTitleBn || sTitleEn, 120),
        category: sCat,
        descriptionEn: 'Professional mobile servicing at Asfi Telecom.',
        descriptionBn: 'আসফি টেলিকমে দক্ষ মোবাইল সার্ভিসিং সেবা।',
        estimatedPrice: clampPositiveNumber(Number(sPrice) || 0),
        turnaroundEn: clampString(sTurnaround, 60),
        turnaroundBn: clampString(sTurnaround, 60),
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSTitleEn('');
      setSTitleBn('');
      setSPrice('');
      setShowAddService(false);
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'services');
    }
  };

  const handleDeleteService = async (srvId: string) => {
    try {
      await deleteDoc(doc(db, 'services', srvId));
      onChanged();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `services/${srvId}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 p-1 bg-slate-200/70 rounded-lg w-fit">
        {([
          { id: 'orders', label: `${copy.onlineOrdersQueue} (${orders.length})` },
          { id: 'repairs', label: `${copy.repairQueue} (${repairs.length})` },
          { id: 'products', label: `${lang === 'bn' ? 'পণ্য ইনভেন্টরি' : 'Products'} (${firestoreProducts.length})` },
          { id: 'services', label: `${lang === 'bn' ? 'সার্ভিসিং তালিকা' : 'Services'} (${firestoreServices.length})` },
        ] as const).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`btn-tactile px-3.5 py-2 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === tab.id
                ? 'bg-white text-[#0B1F3A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Subtab 1: Online Orders */}
      {subTab === 'orders' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {orders.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">
              {lang === 'bn' ? 'কোনো অনলাইন অর্ডার নেই।' : 'No online orders received yet.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-200">
              {orders.map((order) => (
                <div
                  key={order.id}
                  className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono-num font-bold text-[#0B1F3A]">
                        {order.orderCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold">
                        {lang === 'bn'
                          ? ORDER_STATUS_LABELS[order.status].bn
                          : ORDER_STATUS_LABELS[order.status].en}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{order.deliveryType === 'pickup' ? 'Pickup' : 'COD'}</span>
                      {order.couponCode && (order.discountAmount || 0) > 0 && (
                        <span className="px-2 py-0.5 bg-emerald-50 text-emerald-700 font-mono-num font-bold rounded">
                          {order.couponCode} (-{formatBDT(order.discountAmount || 0)})
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-slate-900">
                      {order.customerName} ({order.phone})
                    </p>
                    <p className="text-sm text-slate-700">{order.itemsSummary}</p>
                    <p className="text-xs text-slate-500">{order.address}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <span className="text-base font-bold font-mono-num text-[#0B1F3A] mr-2">
                      {formatBDT(order.totalAmount)}
                    </span>
                    {order.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => void handleAdvanceOrder(order, 'confirmed', false)}
                        className="btn-tactile px-3 py-1.5 text-xs font-semibold bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132B4D] cursor-pointer"
                      >
                        {lang === 'bn' ? 'নিশ্চিত করুন' : 'Confirm'}
                      </button>
                    )}
                    {(order.status === 'pending' || order.status === 'confirmed') && (
                      <button
                        type="button"
                        onClick={() => void handleAdvanceOrder(order, 'completed', true)}
                        className="btn-tactile inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>
                          {lang === 'bn' ? 'সম্পন্ন ও আয়ে যোগ' : 'Complete & Record Sale'}
                        </span>
                      </button>
                    )}
                    {order.status !== 'completed' && order.status !== 'cancelled' && (
                      <button
                        type="button"
                        onClick={() => void handleAdvanceOrder(order, 'cancelled', false)}
                        className="btn-tactile px-3 py-1.5 text-xs font-semibold text-red-600 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                      >
                        {copy.cancel}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Subtab 2: Repair Tickets */}
      {subTab === 'repairs' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 p-1 bg-white border border-slate-200 rounded-lg">
              <button
                type="button"
                onClick={() => setWarrantyFilter('all')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  warrantyFilter === 'all'
                    ? 'bg-[#0B1F3A] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {lang === 'bn' ? `সকল টিকেট (${repairs.length})` : `All Tickets (${repairs.length})`}
              </button>
              <button
                type="button"
                onClick={() => setWarrantyFilter('active_warranty')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  warrantyFilter === 'active_warranty'
                    ? 'bg-[#0B1F3A] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {copy.warrantyActive}
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {filteredRepairs.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">
                {lang === 'bn' ? 'কোনো সার্ভিসিং টিকেট নেই।' : 'No repair bookings matched.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-200">
                {filteredRepairs.map((ticket) => (
                  <RepairTicketRow
                    key={ticket.id}
                    lang={lang}
                    ticket={ticket}
                    onUpdate={handleUpdateRepair}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Subtab 3: Products Inventory */}
      {subTab === 'products' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowAddProduct((v) => !v)}
              className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg hover:bg-[#132B4D] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{copy.addProductBtn}</span>
            </button>
          </div>

          {showAddProduct && (
            <form
              onSubmit={handleCreateProduct}
              className="animate-modal-in bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={pNameEn}
                  onChange={(e) => setPNameEn(e.target.value)}
                  placeholder="Product Name (English)"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  maxLength={120}
                  value={pNameBn}
                  onChange={(e) => setPNameBn(e.target.value)}
                  placeholder="পণ্যের নাম (বাংলা)"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <select
                  value={pCat}
                  onChange={(e) => setPCat(e.target.value as ProductCategory)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  {(Object.keys(CATEGORY_LABELS) as ProductCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {lang === 'bn' ? CATEGORY_LABELS[cat].bn : CATEGORY_LABELS[cat].en}
                    </option>
                  ))}
                </select>
              </div>
              <div className={`grid grid-cols-1 gap-3 ${isBootstrappedOwner ? 'md:grid-cols-4' : 'md:grid-cols-3'}`}>
                <input
                  type="number"
                  required
                  min={0}
                  value={pPrice}
                  onChange={(e) => setPPrice(e.target.value)}
                  placeholder="Sell Price (৳)"
                  className="px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                />
                {isBootstrappedOwner && (
                  <input
                    type="number"
                    min={0}
                    value={pCost}
                    onChange={(e) => setPCost(e.target.value)}
                    placeholder="Cost Price (৳ Owner)"
                    className="px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                )}
                <input
                  type="number"
                  min={0}
                  value={pStock}
                  onChange={(e) => setPStock(e.target.value)}
                  placeholder="Initial Stock"
                  className="px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                />
                <select
                  value={pImgKey}
                  onChange={(e) => setPImgKey(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="key:fast_charger">Image: Charger</option>
                  <option value="key:earphones">Image: Headphones</option>
                  <option value="key:memory_card">Image: Memory Card</option>
                  <option value="key:battery">Image: Battery</option>
                  <option value="key:sim_packs">Image: SIM / MB Card</option>
                  <option value="key:accessories">Image: Accessory</option>
                </select>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  type="text"
                  maxLength={60}
                  value={pBrand}
                  onChange={(e) => setPBrand(e.target.value)}
                  placeholder="Brand (e.g. SanDisk, Anker)"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="number"
                  min={0}
                  value={pComparePrice}
                  onChange={(e) => setPComparePrice(e.target.value)}
                  placeholder="Compare-At Price (৳, Optional)"
                  className="px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  maxLength={400}
                  value={pDesc}
                  onChange={(e) => setPDesc(e.target.value)}
                  placeholder="Short description"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddProduct(false)}
                  className="px-4 py-2 text-xs font-semibold border border-slate-300 rounded-lg cursor-pointer"
                >
                  {copy.cancel}
                </button>
                <button
                  type="submit"
                  className="btn-tactile px-4 py-2 text-xs font-bold bg-[#EAB308] text-[#0B1F3A] rounded-lg cursor-pointer"
                >
                  {copy.save}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">{lang === 'bn' ? 'পণ্য' : 'Product'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'bn' ? 'বিক্রয় মূল্য' : 'Price'}</th>
                  {isBootstrappedOwner && (
                    <>
                      <th className="py-3 px-4 text-right">{lang === 'bn' ? 'ক্রয় মূল্য' : 'Cost'}</th>
                      <th className="py-3 px-4 text-right">{lang === 'bn' ? 'লাভ' : 'Margin'}</th>
                    </>
                  )}
                  <th className="py-3 px-4 text-center">{lang === 'bn' ? 'স্টক' : 'Stock'}</th>
                  <th className="py-3 px-4 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {firestoreProducts.map((prod) => {
                  const ownerCost = productCostsMap[prod.id] ?? 0;
                  const margin = prod.price - ownerCost;
                  return (
                    <tr key={prod.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">
                          {lang === 'bn' ? prod.nameBn : prod.nameEn}
                        </div>
                        <div className="text-xs text-slate-500 font-mono-num">
                          {lang === 'bn'
                            ? CATEGORY_LABELS[prod.category].bn
                            : CATEGORY_LABELS[prod.category].en}{' '}
                          · {getEffectivePriceCode(prod)} · {getEffectiveProductSku(prod)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num font-semibold text-[#0B1F3A]">
                        {formatBDT(prod.price)}
                      </td>
                      {isBootstrappedOwner && (
                        <>
                          <td className="py-3 px-4 text-right font-mono-num text-slate-500">
                            {formatBDT(ownerCost)}
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono-num font-semibold ${
                              margin >= 0 ? 'text-emerald-700' : 'text-red-600'
                            }`}
                          >
                            {margin >= 0 ? '+' : ''}
                            {formatBDT(margin)}
                          </td>
                        </>
                      )}
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleAdjustStock(prod, -1)}
                            className="w-6 h-6 border border-slate-300 rounded text-xs hover:bg-slate-100 cursor-pointer"
                          >
                            -
                          </button>
                          <span
                            className={`font-mono-num font-bold w-8 text-center ${
                              prod.stock <= 5 ? 'text-amber-700' : 'text-slate-900'
                            }`}
                          >
                            {prod.stock}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleAdjustStock(prod, 1)}
                            className="w-6 h-6 border border-slate-300 rounded text-xs hover:bg-slate-100 cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditProduct(prod)}
                          aria-label="Edit product"
                          className="p-1.5 text-slate-500 hover:text-[#0B1F3A] cursor-pointer mr-1"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteProduct(prod.id)}
                          aria-label="Delete product"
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
        </div>
      )}

      {/* Subtab 4: Services */}
      {subTab === 'services' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowAddService((v) => !v)}
              className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2 bg-[#0B1F3A] text-white text-xs font-bold rounded-lg hover:bg-[#132B4D] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{copy.addServiceBtn}</span>
            </button>
          </div>

          {showAddService && (
            <form
              onSubmit={handleCreateService}
              className="animate-modal-in bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={sTitleEn}
                  onChange={(e) => setSTitleEn(e.target.value)}
                  placeholder="Service Title (English)"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  maxLength={120}
                  value={sTitleBn}
                  onChange={(e) => setSTitleBn(e.target.value)}
                  placeholder="সার্ভিসের নাম (বাংলা)"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <select
                  value={sCat}
                  onChange={(e) => setSCat(e.target.value as ServiceCategory)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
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
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input
                  type="number"
                  required
                  min={0}
                  value={sPrice}
                  onChange={(e) => setSPrice(e.target.value)}
                  placeholder="Estimated Price (৳)"
                  className="px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  maxLength={60}
                  value={sTurnaround}
                  onChange={(e) => setSTurnaround(e.target.value)}
                  placeholder="Turnaround (e.g. 1 Hour)"
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddService(false)}
                  className="px-4 py-2 text-xs font-semibold border border-slate-300 rounded-lg cursor-pointer"
                >
                  {copy.cancel}
                </button>
                <button
                  type="submit"
                  className="btn-tactile px-4 py-2 text-xs font-bold bg-[#EAB308] text-[#0B1F3A] rounded-lg cursor-pointer"
                >
                  {copy.save}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {firestoreServices.map((srv) => (
              <div key={srv.id} className="p-4 flex items-center justify-between gap-4 hover:bg-slate-50">
                <div>
                  <p className="font-semibold text-slate-900">
                    {lang === 'bn' ? srv.titleBn : srv.titleEn}
                  </p>
                  <p className="text-xs text-slate-500">
                    {lang === 'bn' ? srv.turnaroundBn : srv.turnaroundEn} ·{' '}
                    <span className="font-mono-num font-semibold text-[#0B1F3A]">
                      {formatBDT(srv.estimatedPrice)}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteService(srv.id)}
                  aria-label="Delete service"
                  className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Edit Product Modal */}
      {editingProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveEditProduct}
            className="animate-modal-in bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-bold text-[#0B1F3A]">
                {lang === 'bn' ? 'পণ্য তথ্য হালনাগাদ' : 'Edit Product'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Product Name (English)
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={editNameEn}
                  onChange={(e) => setEditNameEn(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  পণ্যের নাম (বাংলা)
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={editNameBn}
                  onChange={(e) => setEditNameBn(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'ব্র্যান্ড' : 'Brand'}
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={editBrand}
                    onChange={(e) => setEditBrand(e.target.value)}
                    placeholder="e.g. SanDisk"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'পূর্বের মূল্য (৳)' : 'Compare-At Price (৳)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={editComparePrice}
                    onChange={(e) => setEditComparePrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className={`grid gap-3 ${isBootstrappedOwner ? 'grid-cols-2' : 'grid-cols-1'}`}>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'বিক্রয় মূল্য (৳)' : 'Sell Price (৳)'}
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={editPrice}
                    onChange={(e) => setEditPrice(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                {isBootstrappedOwner && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {lang === 'bn' ? 'ক্রয় মূল্য (৳ মালিক)' : 'Cost Price (৳ Owner)'}
                    </label>
                    <input
                      type="number"
                      required
                      min={0}
                      value={editCost}
                      onChange={(e) => setEditCost(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'স্টক' : 'Stock'}
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={editStock}
                    onChange={(e) => setEditStock(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'bn' ? 'ছবি' : 'Image'}
                  </label>
                  <select
                    value={editImgKey}
                    onChange={(e) => setEditImgKey(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="key:fast_charger">Charger</option>
                    <option value="key:earphones">Headphones</option>
                    <option value="key:memory_card">Memory Card</option>
                    <option value="key:battery">Battery</option>
                    <option value="key:sim_packs">SIM / MB Card</option>
                    <option value="key:accessories">Accessory</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="px-4 py-2 text-xs font-semibold border border-slate-300 rounded-lg cursor-pointer"
              >
                {copy.cancel}
              </button>
              <button
                type="submit"
                className="btn-tactile px-5 py-2 text-xs font-bold bg-[#EAB308] text-[#0B1F3A] rounded-lg cursor-pointer"
              >
                {copy.save}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

const RepairTicketRow: React.FC<{
  lang: Language;
  ticket: RepairTicket;
  onUpdate: (
    ticket: RepairTicket,
    nextStatus: RepairStatus,
    finalCost: number,
    warrantyDays: number,
    recordIncome: boolean
  ) => Promise<void>;
}> = ({ lang, ticket, onUpdate }) => {
  const copy = t(lang);
  const [costInput, setCostInput] = useState(
    String(ticket.finalCost > 0 ? ticket.finalCost : ticket.estimatedCost)
  );
  const [warrantyDays, setWarrantyDays] = useState<number>(ticket.warrantyDays ?? 0);
  const [copied, setCopied] = useState(false);

  const daysLeft = getWarrantyDaysLeft(ticket.warrantyExpiresAt);
  const isExpired = daysLeft !== null && daysLeft < 0;

  const receiptPreview: RepairTicket = {
    ...ticket,
    finalCost: clampPositiveNumber(Number(costInput) || 0),
    warrantyDays,
    warrantyExpiresAt:
      warrantyDays > 0
        ? ticket.warrantyDays === warrantyDays && ticket.warrantyExpiresAt
          ? ticket.warrantyExpiresAt
          : computeExpiryDate(todayIsoDate(), warrantyDays)
        : '',
  };
  const receiptText = formatRepairReceiptText(lang, receiptPreview);

  return (
    <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="font-mono-num font-bold text-[#0B1F3A]">{ticket.ticketCode}</span>
          <span aria-hidden="true">·</span>
          <span className="font-semibold">
            {lang === 'bn'
              ? REPAIR_STATUS_LABELS[ticket.status].bn
              : REPAIR_STATUS_LABELS[ticket.status].en}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-num">{ticket.preferredDate}</span>
          {(ticket.warrantyDays || 0) > 0 && ticket.warrantyExpiresAt && (
            <>
              <span aria-hidden="true">·</span>
              <span className={`font-semibold ${isExpired ? 'text-slate-500' : 'text-emerald-700'}`}>
                <ShieldCheck className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />
                {isExpired
                  ? `${copy.warrantyExpired} (${ticket.warrantyExpiresAt})`
                  : lang === 'bn'
                  ? `${ticket.warrantyDays} দিন (${daysLeft} দিন বাকি · ${ticket.warrantyExpiresAt})`
                  : `${ticket.warrantyDays}d (${daysLeft}d left · exp ${ticket.warrantyExpiresAt})`}
              </span>
            </>
          )}
        </div>
        <p className="text-sm font-semibold text-slate-900">
          {ticket.deviceModel} — {ticket.customerName} ({ticket.phone})
        </p>
        {ticket.issueNotes && <p className="text-xs text-slate-600">{ticket.issueNotes}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <input
          type="number"
          min={0}
          value={costInput}
          onChange={(e) => setCostInput(e.target.value)}
          aria-label="Repair cost"
          className="w-24 px-2.5 py-1.5 text-xs font-mono-num font-semibold border border-slate-300 rounded-lg"
        />
        <select
          value={warrantyDays}
          onChange={(e) => setWarrantyDays(Number(e.target.value))}
          disabled={ticket.status === 'completed' || ticket.status === 'cancelled'}
          aria-label={copy.warrantyLabel}
          className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
        >
          {WARRANTY_PRESETS.map((days) => (
            <option key={days} value={days}>
              {days === 0
                ? copy.noWarranty
                : lang === 'bn'
                ? `${days} দিন ওয়ারেন্টি`
                : `${days}d Warranty`}
            </option>
          ))}
        </select>

        {ticket.status === 'pending' && (
          <button
            type="button"
            onClick={() =>
              void onUpdate(ticket, 'in_progress', Number(costInput) || 0, warrantyDays, false)
            }
            className="btn-tactile px-3 py-1.5 text-xs font-semibold bg-[#0B1F3A] text-white rounded-lg hover:bg-[#132B4D] cursor-pointer"
          >
            {lang === 'bn' ? 'কাজ শুরু' : 'Start Repair'}
          </button>
        )}
        {(ticket.status === 'in_progress' || ticket.status === 'diagnosing') && (
          <button
            type="button"
            onClick={() =>
              void onUpdate(ticket, 'ready', Number(costInput) || 0, warrantyDays, false)
            }
            className="btn-tactile px-3 py-1.5 text-xs font-semibold bg-[#EAB308] text-[#0B1F3A] rounded-lg hover:bg-[#CA8A04] cursor-pointer"
          >
            {lang === 'bn' ? 'প্রস্তুত' : 'Mark Ready'}
          </button>
        )}
        {ticket.status !== 'completed' && ticket.status !== 'cancelled' && (
          <button
            type="button"
            onClick={() =>
              void onUpdate(ticket, 'completed', Number(costInput) || 0, warrantyDays, true)
            }
            className="btn-tactile px-3 py-1.5 text-xs font-bold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 cursor-pointer"
          >
            {lang === 'bn' ? 'সম্পন্ন ও আয়ে যোগ' : 'Complete & Record'}
          </button>
        )}

        <a
          href={buildCustomerWhatsAppUrl(ticket.phone, receiptText)}
          target="_blank"
          rel="noopener noreferrer"
          title={copy.shareWhatsappReceipt}
          className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-lg cursor-pointer"
        >
          <MessageCircle className="w-4 h-4" />
        </a>
        <button
          type="button"
          onClick={() => {
            void copyTextToClipboard(receiptText).then((ok) => {
              if (ok) {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1800);
              }
            });
          }}
          title={copy.copyText}
          className="p-1.5 text-slate-400 hover:text-[#0B1F3A] rounded-lg cursor-pointer"
        >
          {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
};
