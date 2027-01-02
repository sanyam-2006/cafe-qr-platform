export type TableStatus = 'AVAILABLE' | 'RESERVED';

export type PaymentSource = 'CASH' | 'ONLINE';

export type PaymentStatus = 'PENDING' | 'PAID';

export type OrderStatus =
  | 'NEW'
  | 'PREPARING'
  | 'READY'
  | 'COMPLETED'
  | 'CANCELLED';

export type AnalyticsPeriod = 'daily' | 'monthly' | 'yearly';

export interface RestaurantBranding {
  id: string;
  restaurantCode: string; // e.g., RST-1001
  slug: string;
  name: string;
  tagline: string;
  primaryColor: string;
  accentColor: string;
  currencySymbol: string;
  logoText: string;
  logoImageUrl?: string | null;
  address?: string | null;
  ownerUpiId?: string | null;
  ownerUpiQrUrl?: string | null;
  razorpayAccountId?: string | null;
  isPaused?: boolean;
  pausedAt?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  geofenceRadiusMeters?: number;
  averageRating?: number | null;
  feedbackCount?: number;
}

export interface OwnerPayoutSettings {
  ownerUpiId?: string;
  ownerUpiQrUrl?: string;
  razorpayAccountId?: string;
}

export interface MenuCategoryDTO {
  id: string;
  restaurantId: string;
  name: string;
  sortOrder: number;
}

export interface MenuItemDTO {
  id: string;
  restaurantId: string;
  categoryId: string;
  name: string;
  description: string;
  price: number;
  isVeg: boolean;
  inStock: boolean;
  imageUrl?: string | null;
}

export interface DiningTableDTO {
  id: string;
  restaurantId: string;
  tableNumber: number;
  label: string;
  status: TableStatus;
  activeOrderId?: string | null;
}

export interface OrderItemDTO {
  id: string;
  menuItemId: string;
  name: string;
  quantity: number;
  unitPrice: number;
}

export interface OrderDTO {
  id: string;
  invoiceNumber?: string;
  restaurantId: string;
  tableId: string;
  tableNumber: number;
  customerName: string;
  customerMobile: string;
  adultsCount: number;
  childrenCount: number;
  paymentSource: PaymentSource;
  paymentStatus: PaymentStatus;
  paymentMethodDetail: string | null;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  paidAt: string | null;
  orderStatus: OrderStatus;
  etaMinutes: number | null;
  etaReadyAt: string | null;
  etaNote: string | null;
  feedbackRating?: number | null;
  feedbackComment?: string | null;
  feedbackPromptedAt?: string | null;
  feedbackSubmittedAt?: string | null;
  feedbackClosedAt?: string | null;
  totalAmount: number;
  items: OrderItemDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface CustomerStreakDTO {
  id: string;
  displayName: string;
  maskedMobile: string;
  customerMobile?: string; // Included only for authenticated owners
  currentStreak: number;
  bestStreak: number;
  totalVisits: number;
  lastVisitDate: string;
}

export interface AnalyticsBucket {
  label: string;
  orders: number;
  revenue: number;
  cashRevenue: number;
  onlineRevenue: number;
}

export interface TopMenuItemMetric {
  name: string;
  quantity: number;
  revenue: number;
}

export interface AnalyticsSummaryDTO {
  period: AnalyticsPeriod;
  totalOrders: number;
  totalRevenue: number;
  averageOrderValue: number;
  cashRevenue: number;
  onlineRevenue: number;
  cashOrders: number;
  onlineOrders: number;
  totalAdults: number;
  totalChildren: number;
  buckets: AnalyticsBucket[];
  topItems: TopMenuItemMetric[];
}

export interface FeedbackEntryDTO {
  orderId: string;
  invoiceNumber: string;
  tableNumber: number;
  customerName: string;
  customerMobile: string;
  rating: number;
  comment: string | null;
  submittedAt: string;
  totalAmount: number;
  itemsSummary: string;
}

export interface RestaurantFeedbackSummaryDTO {
  averageRating: number | null;
  totalResponses: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
  responses: FeedbackEntryDTO[];
}

export interface PublicFeedbackItemDTO {
  id: string;
  customerName: string;
  rating: number;
  comment: string | null;
  submittedAt: string;
}

export type SessionClosedReason =
  | 'SCAN_EXPIRED'
  | 'FEEDBACK_TIMEOUT'
  | 'FEEDBACK_SUBMITTED'
  | 'GEOFENCE_EXIT';

export type TableScanState =
  | {
      state: 'AVAILABLE';
      restaurant: RestaurantBranding;
      table: DiningTableDTO;
      categories: MenuCategoryDTO[];
      items: MenuItemDTO[];
      streaks: CustomerStreakDTO[];
      feedbacks?: PublicFeedbackItemDTO[];
      scanToken: string;
      scanExpiresAt: string;
      hasCartActivity?: boolean;
    }
  | {
      state: 'ACTIVE_SESSION';
      restaurant: RestaurantBranding;
      table: DiningTableDTO;
      order: OrderDTO;
      streaks: CustomerStreakDTO[];
      feedbacks?: PublicFeedbackItemDTO[];
    }
  | {
      state: 'RESERVED';
      restaurant: RestaurantBranding;
      table: DiningTableDTO;
      message: string;
    }
  | {
      state: 'PAUSED';
      restaurant: RestaurantBranding;
      message: string;
    }
  | {
      state: 'CLOSED';
      restaurant: RestaurantBranding;
      reason: SessionClosedReason;
      message: string;
    };

export const SOCKET_EVENTS = {
  JOIN_RESTAURANT: 'restaurant:join',
  JOIN_TABLE: 'table:join',
  ORDER_CREATED: 'order:created',
  ORDER_UPDATED: 'order:updated',
  TABLE_UPDATED: 'table:updated',
  MENU_UPDATED: 'menu:updated',
  STREAK_UPDATED: 'streak:updated',
  RESTAURANT_STATUS_UPDATED: 'restaurant:status',
} as const;

export function maskMobileNumber(mobile: string): string {
  const digits = mobile.replace(/\D/g, '');
  if (digits.length < 4) return '****';
  return `${'*'.repeat(Math.max(2, digits.length - 4))}${digits.slice(-4)}`;
}

export function formatCurrency(amount: number, symbol = '₹'): string {
  return `${symbol}${amount.toFixed(2).replace(/\.00$/, '')}`;
}

export function deriveInvoicePrefix(restaurantName?: string): string {
  const letters = (restaurantName ?? '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '');
  if (letters.length >= 4) return letters.slice(0, 4);
  return (letters + 'CAFE').slice(0, 4);
}

/**
 * Returns a strict 10-character alphanumeric Invoice No.:
 * 4 uppercase alphabets followed by 6 numeric digits (e.g. BREW482910).
 */
export function getOrderInvoiceNumber(
  order: { id: string; invoiceNumber?: string | null },
  restaurantName?: string,
): string {
  if (
    order.invoiceNumber &&
    /^[A-Z]{4,5}[0-9]{5,6}$/.test(order.invoiceNumber) &&
    order.invoiceNumber.length === 10
  ) {
    return order.invoiceNumber;
  }
  const prefix = deriveInvoicePrefix(restaurantName);
  let hash = 0;
  for (let i = 0; i < order.id.length; i += 1) {
    hash = (hash * 31 + order.id.charCodeAt(i)) >>> 0;
  }
  const num = 100000 + (hash % 900000);
  return `${prefix}${num}`;
}

/**
 * Haversine distance in meters between two WGS84 latitude/longitude points.
 */
export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6_371_000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}
