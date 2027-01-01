import type { Timestamp } from 'firebase/firestore';

export type Language = 'bn' | 'en';
export type AppView = 'storefront' | 'owner' | 'agent-console';
export type MarketplacePage = 'home' | 'shop' | 'offers' | 'repairs' | 'profile';
export type OwnerTab =
  | 'overview'
  | 'sales'
  | 'dues'
  | 'expenses'
  | 'flexiload'
  | 'closing'
  | 'catalog'
  | 'restock'
  | 'offers'
  | 'staff';

export type ProductCategory =
  | 'chargers'
  | 'batteries'
  | 'headphones'
  | 'memory_cards'
  | 'sim_cards'
  | 'accessories';

export type ServiceCategory =
  | 'display'
  | 'battery'
  | 'charging'
  | 'motherboard'
  | 'software'
  | 'audio';

export type OrderStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled';
export type RepairStatus =
  | 'pending'
  | 'diagnosing'
  | 'in_progress'
  | 'ready'
  | 'completed'
  | 'cancelled';

export type TransactionType =
  | 'sale'
  | 'repair_income'
  | 'due_collection'
  | 'other_income'
  | 'expense';

export type PaymentMethod = 'cash' | 'bkash' | 'nagad' | 'due';
export type DueStatus = 'unpaid' | 'partial' | 'settled';
export type TelecomOperator = 'gp' | 'robi' | 'banglalink' | 'airtel' | 'teletalk';
export type RechargePackType = 'flexiload' | 'minute' | 'mb' | 'drive';

export interface Product {
  id: string;
  nameEn: string;
  nameBn: string;
  category: ProductCategory;
  descriptionEn: string;
  descriptionBn: string;
  price: number;
  costPrice: number;
  stock: number;
  imageUrl: string;
  sku?: string;
  priceCode?: string;
  brand?: string;
  compareAtPrice?: number;
  active: boolean;
  isPreviewOnly?: boolean;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface RepairService {
  id: string;
  titleEn: string;
  titleBn: string;
  category: ServiceCategory;
  descriptionEn: string;
  descriptionBn: string;
  estimatedPrice: number;
  turnaroundEn: string;
  turnaroundBn: string;
  active: boolean;
  isPreviewOnly?: boolean;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface OrderItem {
  productId: string;
  name: string;
  qty: number;
  price: number;
}

export interface Order {
  id: string;
  orderCode: string;
  customerUid: string;
  customerName: string;
  phone: string;
  address: string;
  deliveryType: 'pickup' | 'cod';
  itemsSummary: string;
  itemCount: number;
  items: OrderItem[];
  totalAmount: number;
  couponCode?: string;
  discountAmount?: number;
  notes: string;
  status: OrderStatus;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface RepairTicket {
  id: string;
  ticketCode: string;
  customerUid: string;
  customerName: string;
  phone: string;
  deviceModel: string;
  issueCategory: ServiceCategory;
  issueNotes: string;
  preferredDate: string;
  estimatedCost: number;
  finalCost: number;
  warrantyDays?: number;
  warrantyExpiresAt?: string;
  status: RepairStatus;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface Transaction {
  id: string;
  type: TransactionType;
  category: string;
  title: string;
  amount: number;
  paymentMethod: PaymentMethod;
  customerName: string;
  phone: string;
  dueId: string;
  notes: string;
  occurredAt: string;
  createdAt?: Timestamp | Date;
}

export interface CustomerDue {
  id: string;
  customerName: string;
  phone: string;
  description: string;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  status: DueStatus;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface Recharge {
  id: string;
  operator: TelecomOperator;
  packType: RechargePackType;
  phone: string;
  customerName: string;
  amount: number;
  commission: number;
  paymentStatus: 'paid' | 'due';
  notes: string;
  occurredAt: string;
  createdAt?: Timestamp | Date;
}

export interface CashClosing {
  id: string;
  closingDate: string;
  openingCash: number;
  cashInflows: number;
  cashExpenses: number;
  expectedCash: number;
  countedCash: number;
  variance: number;
  bkashTotal: number;
  nagadTotal: number;
  notes: string;
  closedByEmail: string;
  createdAt?: Timestamp | Date;
}

export interface StaffInvite {
  id: string;
  email: string;
  displayName: string;
  role: 'staff' | 'admin';
  active: boolean;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface Deal {
  id: string;
  titleEn: string;
  titleBn: string;
  productId: string;
  dealPrice: number;
  originalPrice: number;
  discountPercent: number;
  endsAt: string;
  badgeTextEn: string;
  badgeTextBn: string;
  active: boolean;
  isPreviewOnly?: boolean;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface PromoBanner {
  id: string;
  titleEn: string;
  titleBn: string;
  subtitleEn: string;
  subtitleBn: string;
  ctaLabelEn: string;
  ctaLabelBn: string;
  targetPage: 'shop' | 'offers' | 'repairs';
  accentTheme: 'navy_gold' | 'deal_orange' | 'emerald';
  sortOrder: number;
  active: boolean;
  isPreviewOnly?: boolean;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface Coupon {
  id: string;
  code: string;
  discountType: 'percent' | 'flat';
  discountValue: number;
  minOrderAmount: number;
  maxDiscount: number;
  expiresAt: string;
  descriptionEn: string;
  descriptionBn: string;
  active: boolean;
  isPreviewOnly?: boolean;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface ProductReview {
  id: string;
  productId: string;
  customerUid: string;
  customerName: string;
  rating: number;
  comment: string;
  createdAt?: Timestamp | Date;
}

export interface SavedAddress {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  area: string;
  addressLine: string;
  isDefault: boolean;
}

export interface CustomerProfile {
  uid: string;
  displayName: string;
  defaultPhone: string;
  wishlistIds: string[];
  addresses: SavedAddress[];
  updatedAt?: Timestamp | Date;
}

export interface CartEntry {
  product: Product;
  qty: number;
}

export interface RestockBatchItem {
  productId: string;
  sku: string;
  name: string;
  qtyAdded: number;
  costPrice: number;
  sellPrice: number;
  priceCode: string;
}

export interface RestockBatch {
  id: string;
  batchCode: string;
  supplierNote: string;
  itemCount: number;
  totalUnits: number;
  totalCostAmount: number;
  items: RestockBatchItem[];
  recordedByEmail: string;
  occurredAt: string;
  createdAt?: Timestamp | Date;
}

export interface OfflineSaleLine {
  productId: string;
  sku: string;
  name: string;
  qty: number;
  unitPrice: number;
}

export interface ProductCost {
  id: string;
  productId: string;
  costPrice: number;
  lastUpdatedByEmail: string;
  updatedAt?: Timestamp | Date;
}

export interface SaleProfitLogItem {
  productId: string;
  sku: string;
  name: string;
  qty: number;
  unitSellPrice: number;
  unitCostSnapshot: number;
}

export interface SaleProfitLog {
  id: string;
  transactionId: string;
  occurredAt: string;
  items: SaleProfitLogItem[];
  totalSellAmount: number;
  recordedByRole: 'owner' | 'staff';
  recordedByEmail: string;
  hasCostSnapshot: boolean;
  totalCostAmount: number;
  createdAt?: Timestamp | Date;
}

export interface OfflineSaleRecord {
  offlineRef: string;
  occurredAt: string;
  recordedAtIso: string;
  items: OfflineSaleLine[];
  title: string;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  paymentMethod: PaymentMethod;
  customerName: string;
  phone: string;
  notes: string;
  recordedByRole?: 'owner' | 'staff';
  recordedByEmail?: string;
  synced: boolean;
}

export type AgentProviderId = 'gemini' | 'groq' | 'openrouter' | 'mistral';
export type AgentPriority = 'high' | 'medium' | 'low';
export type AgentLogStatus = 'success' | 'skipped' | 'error' | 'info';
export type AgentLogMode = 'instruction' | 'audit' | 'manual' | 'setup' | 'chat';

export interface AgentLog {
  id: string;
  timestamp: string;
  status: AgentLogStatus;
  mode: AgentLogMode;
  provider: string;
  model: string;
  fileChanged: string;
  summary: string;
  reasoning: string;
  instructionId?: string;
  attempts?: string[];
  source?: 'firestore' | 'static';
  createdAt?: Timestamp | Date;
}

export interface AgentInstruction {
  id: string;
  title: string;
  instruction: string;
  targetFile: string;
  priority: AgentPriority;
  status: 'pending' | 'completed';
  source: 'console' | 'chat' | 'seed';
  createdByEmail: string;
  completedAt: string;
  summary: string;
  createdAt?: Timestamp | Date;
  updatedAt?: Timestamp | Date;
}

export interface AgentApiKeys {
  gemini: string;
  groq: string;
  openrouter: string;
  mistral: string;
}

// --- Validation & Formatting Utilities (Synced with firebase-blueprint.json & firestore.rules) ---

export const PHONE_REGEX = /^[0-9+\-\s]{6,20}$/;
export const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const EMAIL_REGEX = /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/;
export const COUPON_REGEX = /^[A-Z0-9_\-]{3,24}$/;

export function formatBDT(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `৳${safe.toLocaleString('en-US')}`;
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function futureIsoDate(daysAhead: number): string {
  const date = new Date();
  date.setDate(date.getDate() + daysAhead);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function futureIsoDateTime(hoursAhead: number): string {
  const date = new Date(Date.now() + hoursAhead * 60 * 60 * 1000);
  return date.toISOString().slice(0, 19) + 'Z';
}

export function computeExpiryDate(baseIsoDate: string, warrantyDays: number): string {
  const days = Math.max(0, Math.min(365, Math.round(warrantyDays || 0)));
  if (days <= 0) return '';
  const base = DATE_REGEX.test(baseIsoDate) ? new Date(`${baseIsoDate}T00:00:00`) : new Date();
  base.setDate(base.getDate() + days);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getWarrantyDaysLeft(warrantyExpiresAt?: string): number | null {
  if (!warrantyExpiresAt || !DATE_REGEX.test(warrantyExpiresAt)) return null;
  const today = new Date(`${todayIsoDate()}T00:00:00`).getTime();
  const exp = new Date(`${warrantyExpiresAt}T00:00:00`).getTime();
  return Math.ceil((exp - today) / (1000 * 60 * 60 * 24));
}

export function generateShortCode(prefix: 'ORD' | 'REP' | 'RST'): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}-${suffix}`;
}

export function clampString(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export function clampPositiveNumber(value: number, max = 10000000): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(Math.round(value * 100) / 100, max);
}

export function isDealActive(deal: Deal, nowMs = Date.now()): boolean {
  if (!deal.active) return false;
  const endMs = Date.parse(deal.endsAt);
  return Number.isFinite(endMs) ? endMs > nowMs : false;
}

export function getActiveDealForProduct(
  productId: string,
  deals: Deal[],
  nowMs = Date.now()
): Deal | null {
  const matches = deals.filter((d) => d.productId === productId && isDealActive(d, nowMs));
  if (matches.length === 0) return null;
  return matches.reduce((best, cur) => (cur.dealPrice < best.dealPrice ? cur : best), matches[0]);
}

export function getEffectiveProductPrice(
  product: Product,
  deals: Deal[],
  nowMs = Date.now()
): {
  price: number;
  originalPrice: number | null;
  discountPercent: number;
  deal: Deal | null;
} {
  const activeDeal = getActiveDealForProduct(product.id, deals, nowMs);
  if (activeDeal && activeDeal.dealPrice < product.price) {
    const baseOriginal = Math.max(
      product.compareAtPrice || 0,
      activeDeal.originalPrice || 0,
      product.price
    );
    const pct =
      activeDeal.discountPercent > 0
        ? Math.round(activeDeal.discountPercent)
        : Math.max(1, Math.round(((baseOriginal - activeDeal.dealPrice) / baseOriginal) * 100));
    return {
      price: activeDeal.dealPrice,
      originalPrice: baseOriginal > activeDeal.dealPrice ? baseOriginal : null,
      discountPercent: pct,
      deal: activeDeal,
    };
  }

  if (product.compareAtPrice && product.compareAtPrice > product.price) {
    const pct = Math.max(
      1,
      Math.round(((product.compareAtPrice - product.price) / product.compareAtPrice) * 100)
    );
    return {
      price: product.price,
      originalPrice: product.compareAtPrice,
      discountPercent: pct,
      deal: null,
    };
  }

  return {
    price: product.price,
    originalPrice: null,
    discountPercent: 0,
    deal: null,
  };
}

export function formatCountdownHMS(
  endsAtIso: string,
  nowMs = Date.now()
): { expired: boolean; days: number; hours: string; minutes: string; seconds: string } {
  const target = Date.parse(endsAtIso);
  if (!Number.isFinite(target) || target <= nowMs) {
    return { expired: true, days: 0, hours: '00', minutes: '00', seconds: '00' };
  }
  const diffSec = Math.floor((target - nowMs) / 1000);
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);
  const seconds = diffSec % 60;
  return {
    expired: false,
    days,
    hours: String(hours).padStart(2, '0'),
    minutes: String(minutes).padStart(2, '0'),
    seconds: String(seconds).padStart(2, '0'),
  };
}

export function computeCouponDiscount(
  coupon: Coupon,
  subtotal: number
): { valid: boolean; discountAmount: number; reason?: 'expired' | 'inactive' | 'min_order' } {
  if (!coupon.active) {
    return { valid: false, discountAmount: 0, reason: 'inactive' };
  }
  if (coupon.expiresAt && coupon.expiresAt < todayIsoDate()) {
    return { valid: false, discountAmount: 0, reason: 'expired' };
  }
  if (subtotal < coupon.minOrderAmount) {
    return { valid: false, discountAmount: 0, reason: 'min_order' };
  }
  let raw =
    coupon.discountType === 'percent'
      ? Math.round((subtotal * coupon.discountValue) / 100)
      : Math.round(coupon.discountValue);
  if (coupon.maxDiscount > 0) {
    raw = Math.min(raw, coupon.maxDiscount);
  }
  const discountAmount = Math.max(0, Math.min(raw, subtotal));
  return { valid: true, discountAmount };
}
