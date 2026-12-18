import {
  DUE_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  SERVICE_CATEGORY_LABELS,
  SHOP_INFO,
} from '../i18n/translations';
import {
  formatBDT,
  type CartEntry,
  type CustomerDue,
  type Language,
  type Product,
  type RepairTicket,
  type ServiceCategory,
  type Transaction,
} from '../types';

export const SHOP_WHATSAPP_NUMBER = '8801774518360';

export function normalizeBangladeshWhatsAppPhone(rawPhone?: string): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('8801') && digits.length === 13) return digits;
  if (digits.startsWith('01') && digits.length === 11) return `88${digits}`;
  if (digits.startsWith('1') && digits.length === 10) return `880${digits}`;
  return digits.length >= 10 ? digits : '';
}

export function buildShopWhatsAppUrl(message: string): string {
  return `https://wa.me/${SHOP_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}

export function buildCustomerWhatsAppUrl(customerPhone: string | undefined, message: string): string {
  const normalized = normalizeBangladeshWhatsAppPhone(customerPhone);
  const encoded = encodeURIComponent(message);
  return normalized ? `https://wa.me/${normalized}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function formatWhatsAppCartOrder(params: {
  lang: Language;
  orderCode?: string;
  cart: CartEntry[];
  subtotal: number;
  couponCode?: string;
  discountAmount?: number;
  finalTotal?: number;
  customerName: string;
  phone: string;
  deliveryType: 'pickup' | 'cod';
  address: string;
  notes: string;
  effectivePrices?: Record<string, number>;
}): string {
  const {
    lang,
    orderCode,
    cart,
    subtotal,
    couponCode,
    discountAmount = 0,
    finalTotal = subtotal,
    customerName,
    phone,
    deliveryType,
    address,
    notes,
    effectivePrices,
  } = params;
  const shopName = lang === 'bn' ? SHOP_INFO.nameBn : SHOP_INFO.nameEn;
  const lines = cart.map((entry, i) => {
    const itemName = lang === 'bn' ? entry.product.nameBn : entry.product.nameEn;
    const unit = effectivePrices?.[entry.product.id] ?? entry.product.price;
    return `${i + 1}. ${itemName} ×${entry.qty} = ${formatBDT(unit * entry.qty)}`;
  });

  if (lang === 'bn') {
    return [
      `আসসালামু আলাইকুম, ${shopName} থেকে নতুন অর্ডার:`,
      orderCode ? `অর্ডার কোড: ${orderCode}` : '',
      ...lines,
      discountAmount > 0 ? `সাবটোটাল: ${formatBDT(subtotal)}` : '',
      discountAmount > 0 && couponCode ? `কুপন (${couponCode}): -${formatBDT(discountAmount)}` : '',
      `মোট মূল্য: ${formatBDT(finalTotal)}`,
      `ডেলিভারি: ${deliveryType === 'pickup' ? 'দোকান থেকে সংগ্রহ' : `ক্যাশ অন ডেলিভারি (${address || 'সিদ্ধিরগঞ্জ'})`}`,
      customerName ? `নাম: ${customerName}` : '',
      phone ? `মোবাইল: ${phone}` : '',
      notes ? `নোট: ${notes}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    `Hello ${shopName}, new accessory order:`,
    orderCode ? `Order Code: ${orderCode}` : '',
    ...lines,
    discountAmount > 0 ? `Subtotal: ${formatBDT(subtotal)}` : '',
    discountAmount > 0 && couponCode ? `Coupon (${couponCode}): -${formatBDT(discountAmount)}` : '',
    `Payable Total: ${formatBDT(finalTotal)}`,
    `Delivery: ${deliveryType === 'pickup' ? 'In-Shop Pickup (Siddhirganj)' : `Cash on Delivery (${address || 'Local'})`}`,
    customerName ? `Name: ${customerName}` : '',
    phone ? `Mobile: ${phone}` : '',
    notes ? `Notes: ${notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function formatWhatsAppProductInquiry(
  lang: Language,
  product: Product,
  effectivePrice: number
): string {
  const shopName = lang === 'bn' ? SHOP_INFO.nameBn : SHOP_INFO.nameEn;
  const name = lang === 'bn' ? product.nameBn : product.nameEn;
  if (lang === 'bn') {
    return `আসসালামু আলাইকুম ${shopName}, আমি "${name}" (${formatBDT(effectivePrice)}) পণ্যটি সম্পর্কে জানতে ও অর্ডার করতে চাই। স্টকে আছে কি?`;
  }
  return `Hello ${shopName}, I would like to inquire/order "${name}" listed at ${formatBDT(effectivePrice)}. Is it available now?`;
}

export function formatWhatsAppRepairInquiry(params: {
  lang: Language;
  ticketCode?: string;
  customerName: string;
  phone: string;
  deviceModel: string;
  issueCategory: ServiceCategory;
  preferredDate: string;
  issueNotes: string;
  estimatedPrice?: number;
}): string {
  const {
    lang,
    ticketCode,
    customerName,
    phone,
    deviceModel,
    issueCategory,
    preferredDate,
    issueNotes,
    estimatedPrice,
  } = params;
  const shopName = lang === 'bn' ? SHOP_INFO.nameBn : SHOP_INFO.nameEn;
  const catLabel =
    lang === 'bn'
      ? SERVICE_CATEGORY_LABELS[issueCategory].bn
      : SERVICE_CATEGORY_LABELS[issueCategory].en;

  if (lang === 'bn') {
    return [
      `আসসালামু আলাইকুম, ${shopName}-এ মোবাইল সার্ভিসিং বুকিং:`,
      ticketCode ? `টিকেট কোড: ${ticketCode}` : '',
      `ফোনের মডেল: ${deviceModel || 'উল্লেখ নেই'}`,
      `সমস্যার ধরন: ${catLabel}`,
      estimatedPrice ? `আনুমানিক খরচ: ${formatBDT(estimatedPrice)}+` : '',
      `তারিখ: ${preferredDate}`,
      customerName ? `নাম: ${customerName}` : '',
      phone ? `মোবাইল: ${phone}` : '',
      issueNotes ? `বিবরণ: ${issueNotes}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    `Hello ${shopName}, mobile repair booking:`,
    ticketCode ? `Ticket: ${ticketCode}` : '',
    `Device: ${deviceModel || 'Not specified'}`,
    `Issue: ${catLabel}`,
    estimatedPrice ? `Est. Fee: ${formatBDT(estimatedPrice)}+` : '',
    `Drop-off Date: ${preferredDate}`,
    customerName ? `Name: ${customerName}` : '',
    phone ? `Mobile: ${phone}` : '',
    issueNotes ? `Notes: ${issueNotes}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function formatSaleReceiptText(lang: Language, tx: Transaction): string {
  const shopName = lang === 'bn' ? SHOP_INFO.nameBn : SHOP_INFO.nameEn;
  const methodLabel = PAYMENT_METHOD_LABELS[tx.paymentMethod][lang];

  if (lang === 'bn') {
    return [
      `*${shopName} — বিক্রয় রসিদ*`,
      `তারিখ: ${tx.occurredAt}`,
      tx.customerName ? `ক্রেতা: ${tx.customerName}` : '',
      `বিবরণ: ${tx.title}`,
      `পরিমাণ: ${formatBDT(tx.amount)} (${methodLabel})`,
      tx.notes ? `নোট: ${tx.notes}` : '',
      `ধন্যবাদ! যোগাযোগ: ${SHOP_INFO.phone}`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    `*${shopName} — Payment Receipt*`,
    `Date: ${tx.occurredAt}`,
    tx.customerName ? `Customer: ${tx.customerName}` : '',
    `Item/Service: ${tx.title}`,
    `Paid: ${formatBDT(tx.amount)} (${methodLabel})`,
    tx.notes ? `Notes: ${tx.notes}` : '',
    `Thank you! Contact: ${SHOP_INFO.phone}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function formatDueReceiptText(
  lang: Language,
  due: CustomerDue,
  justCollected?: number
): string {
  const shopName = lang === 'bn' ? SHOP_INFO.nameBn : SHOP_INFO.nameEn;
  const statusLabel = DUE_STATUS_LABELS[due.status][lang];

  if (lang === 'bn') {
    return [
      `*${shopName} — বাকি হিসাব রসিদ*`,
      `ক্রেতা: ${due.customerName} (${due.phone})`,
      `বিবরণ: ${due.description}`,
      justCollected ? `আজকের জমা: ${formatBDT(justCollected)}` : '',
      `মোট বিল: ${formatBDT(due.totalAmount)}`,
      `মোট জমা: ${formatBDT(due.paidAmount)}`,
      `বাকি: ${formatBDT(due.dueAmount)} (${statusLabel})`,
      `যোগাযোগ: ${SHOP_INFO.phone}`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    `*${shopName} — Customer Due Receipt*`,
    `Customer: ${due.customerName} (${due.phone})`,
    `Description: ${due.description}`,
    justCollected ? `Collected Today: ${formatBDT(justCollected)}` : '',
    `Total Bill: ${formatBDT(due.totalAmount)}`,
    `Total Paid: ${formatBDT(due.paidAmount)}`,
    `Remaining Due: ${formatBDT(due.dueAmount)} (${statusLabel})`,
    `Contact: ${SHOP_INFO.phone}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function formatRepairReceiptText(lang: Language, ticket: RepairTicket): string {
  const shopName = lang === 'bn' ? SHOP_INFO.nameBn : SHOP_INFO.nameEn;
  const fee = ticket.finalCost > 0 ? ticket.finalCost : ticket.estimatedCost;
  const warrantyDays = ticket.warrantyDays || 0;

  if (lang === 'bn') {
    return [
      `*${shopName} — সার্ভিসিং রসিদ*`,
      `টিকেট কোড: ${ticket.ticketCode}`,
      `ক্রেতা: ${ticket.customerName} (${ticket.phone})`,
      `ডিভাইস: ${ticket.deviceModel}`,
      `সার্ভিস বিল: ${formatBDT(fee)}`,
      warrantyDays > 0 && ticket.warrantyExpiresAt
        ? `সার্ভিস ওয়ারেন্টি: ${warrantyDays} দিন (মেয়াদ: ${ticket.warrantyExpiresAt} পর্যন্ত)`
        : 'ওয়ারেন্টি: প্রযোজ্য নয়',
      `যোগাযোগ: ${SHOP_INFO.phone}`,
    ].join('\n');
  }

  return [
    `*${shopName} — Repair Service Receipt*`,
    `Ticket: ${ticket.ticketCode}`,
    `Customer: ${ticket.customerName} (${ticket.phone})`,
    `Device: ${ticket.deviceModel}`,
    `Service Fee: ${formatBDT(fee)}`,
    warrantyDays > 0 && ticket.warrantyExpiresAt
      ? `Warranty: ${warrantyDays} Days (Valid until ${ticket.warrantyExpiresAt})`
      : 'Warranty: None',
    `Contact: ${SHOP_INFO.phone}`,
  ].join('\n');
}
