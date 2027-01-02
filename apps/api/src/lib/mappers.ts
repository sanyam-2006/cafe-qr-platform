import {
  getOrderInvoiceNumber,
  maskMobileNumber,
  type CustomerStreakDTO,
  type DiningTableDTO,
  type OrderDTO,
  type OrderStatus,
  type PaymentSource,
  type PaymentStatus,
  type RestaurantBranding,
  type TableStatus,
} from '@cafe-qr/shared';
import type {
  CustomerStreak,
  DiningTable,
  Order,
  OrderItem,
  Restaurant,
} from '@prisma/client';

export function toRestaurantBranding(
  r: Restaurant,
  includePrivateUpiFields = false,
  ratingMeta?: { averageRating: number | null; feedbackCount: number },
): RestaurantBranding {
  return {
    id: r.id,
    restaurantCode: r.restaurantCode,
    slug: r.slug,
    name: r.name,
    tagline: r.tagline,
    primaryColor: r.primaryColor,
    accentColor: r.accentColor,
    currencySymbol: r.currencySymbol,
    logoText: r.logoText,
    logoImageUrl: r.logoImageUrl ?? null,
    address: r.address,
    ownerUpiId: r.ownerUpiId,
    ownerUpiQrUrl: r.ownerUpiQrUrl,
    isPaused: r.isPaused,
    pausedAt: r.pausedAt ? r.pausedAt.toISOString() : null,
    latitude: r.latitude ?? null,
    longitude: r.longitude ?? null,
    geofenceRadiusMeters: r.geofenceRadiusMeters ?? 30,
    ...(ratingMeta
      ? {
          averageRating: ratingMeta.averageRating,
          feedbackCount: ratingMeta.feedbackCount,
        }
      : {}),
    ...(includePrivateUpiFields
      ? {
          razorpayAccountId: r.razorpayAccountId,
        }
      : {}),
  };
}

export function toDiningTableDTO(t: DiningTable): DiningTableDTO {
  return {
    id: t.id,
    restaurantId: t.restaurantId,
    tableNumber: t.tableNumber,
    label: t.label,
    status: t.status as TableStatus,
    activeOrderId: t.activeOrderId,
  };
}

export function toOrderDTO(
  o: Order & { items: OrderItem[] },
  restaurantName?: string,
): OrderDTO {
  return {
    id: o.id,
    invoiceNumber: getOrderInvoiceNumber(o, restaurantName),
    restaurantId: o.restaurantId,
    tableId: o.tableId,
    tableNumber: o.tableNumber,
    customerName: o.customerName,
    customerMobile: o.customerMobile,
    adultsCount: o.adultsCount,
    childrenCount: o.childrenCount,
    paymentSource: o.paymentSource as PaymentSource,
    paymentStatus: o.paymentStatus as PaymentStatus,
    paymentMethodDetail: o.paymentMethodDetail,
    razorpayOrderId: o.razorpayOrderId,
    razorpayPaymentId: o.razorpayPaymentId,
    paidAt: o.paidAt ? o.paidAt.toISOString() : null,
    orderStatus: o.orderStatus as OrderStatus,
    etaMinutes: o.etaMinutes,
    etaReadyAt: o.etaReadyAt ? o.etaReadyAt.toISOString() : null,
    etaNote: o.etaNote,
    feedbackRating: o.feedbackRating ?? null,
    feedbackComment: o.feedbackComment ?? null,
    feedbackPromptedAt: o.feedbackPromptedAt
      ? o.feedbackPromptedAt.toISOString()
      : null,
    feedbackSubmittedAt: o.feedbackSubmittedAt
      ? o.feedbackSubmittedAt.toISOString()
      : null,
    feedbackClosedAt: o.feedbackClosedAt
      ? o.feedbackClosedAt.toISOString()
      : null,
    totalAmount: o.totalAmount,
    items: o.items.map((item) => ({
      id: item.id,
      menuItemId: item.menuItemId,
      name: item.name,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
    })),
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
  };
}

export function toStreakDTO(
  s: CustomerStreak,
  includeFullMobile = false,
): CustomerStreakDTO {
  return {
    id: s.id,
    displayName: s.displayName,
    maskedMobile: maskMobileNumber(s.customerMobile),
    ...(includeFullMobile ? { customerMobile: s.customerMobile } : {}),
    currentStreak: s.currentStreak,
    bestStreak: s.bestStreak,
    totalVisits: s.totalVisits,
    lastVisitDate: s.lastVisitDate.toISOString(),
  };
}
