import type { Timestamp } from 'firebase/firestore';

export type Language = 'bn' | 'en';
export type AppView = 'storefront' | 'owner';
export type OwnerTab =
  | 'overview'
  | 'sales'
  | 'dues'
  | 'expenses'
  | 'flexiload'
  | 'closing'
  | 'catalog'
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

export interface CartEntry {
  product: Product;
  qty: number;
}

// --- Validation & Formatting Utilities (Synced with firebase-blueprint.json & firestore.rules) ---

export const PHONE_REGEX = /^[0-9+\-\s]{6,20}$/;
export const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const EMAIL_REGEX = /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/;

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

export function generateShortCode(prefix: 'ORD' | 'REP'): string {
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
