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
  address?: string | null;
  ownerUpiId?: string | null;
  ownerBankName?: string | null;
  ownerAccountHolder?: string | null;
  ownerAccountNumber?: string | null;
  ownerIfscCode?: string | null;
  razorpayAccountId?: string | null;
}

export interface OwnerPayoutSettings {
  ownerAccountHolder?: string;
  ownerBankName?: string;
  ownerAccountNumber?: string;
  ownerIfscCode?: string;
  ownerUpiId?: string;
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

export type TableScanState =
  | {
      state: 'AVAILABLE';
      restaurant: RestaurantBranding;
      table: DiningTableDTO;
      categories: MenuCategoryDTO[];
      items: MenuItemDTO[];
      streaks: CustomerStreakDTO[];
    }
  | {
      state: 'ACTIVE_SESSION';
      restaurant: RestaurantBranding;
      table: DiningTableDTO;
      order: OrderDTO;
      streaks: CustomerStreakDTO[];
    }
  | {
      state: 'RESERVED';
      restaurant: RestaurantBranding;
      table: DiningTableDTO;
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
} as const;

export function maskMobileNumber(mobile: string): string {
  const digits = mobile.replace(/\D/g, '');
  if (digits.length < 4) return '****';
  return `${'*'.repeat(Math.max(2, digits.length - 4))}${digits.slice(-4)}`;
}

export function formatCurrency(amount: number, symbol = '₹'): string {
  return `${symbol}${amount.toFixed(2).replace(/\.00$/, '')}`;
}
