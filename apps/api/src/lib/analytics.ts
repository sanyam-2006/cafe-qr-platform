import type {
  AnalyticsBucket,
  AnalyticsPeriod,
  AnalyticsSummaryDTO,
} from '@cafe-qr/shared';
import type { Order } from '@prisma/client';

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function formatBucketKey(date: Date, period: AnalyticsPeriod): string {
  if (period === 'daily') {
    const hour = date.getHours();
    const labelHour = hour % 12 === 0 ? 12 : hour % 12;
    const suffix = hour < 12 ? 'AM' : 'PM';
    return `${labelHour} ${suffix}`;
  }
  if (period === 'monthly') {
    return `${date.getDate()} ${date.toLocaleString('en-US', { month: 'short' })}`;
  }
  return date.toLocaleString('en-US', { month: 'short', year: 'numeric' });
}

export function getPeriodStart(period: AnalyticsPeriod, now = new Date()): Date {
  if (period === 'daily') {
    return startOfDay(now);
  }
  if (period === 'monthly') {
    return new Date(now.getFullYear(), now.getMonth(), 1);
  }
  return new Date(now.getFullYear(), 0, 1);
}

export function buildAnalyticsSummary(
  orders: Order[],
  period: AnalyticsPeriod,
): AnalyticsSummaryDTO {
  const activeOrders = orders.filter((o) => o.orderStatus !== 'CANCELLED');
  const bucketMap = new Map<string, AnalyticsBucket>();

  let totalRevenue = 0;
  let cashRevenue = 0;
  let onlineRevenue = 0;
  let cashOrders = 0;
  let onlineOrders = 0;
  let totalAdults = 0;
  let totalChildren = 0;

  for (const order of activeOrders) {
    totalRevenue += order.totalAmount;
    totalAdults += order.adultsCount;
    totalChildren += order.childrenCount;

    const isCash = order.paymentSource === 'CASH';
    if (isCash) {
      cashRevenue += order.totalAmount;
      cashOrders += 1;
    } else {
      onlineRevenue += order.totalAmount;
      onlineOrders += 1;
    }

    const label = formatBucketKey(order.createdAt, period);
    const existing = bucketMap.get(label) ?? {
      label,
      orders: 0,
      revenue: 0,
      cashRevenue: 0,
      onlineRevenue: 0,
    };

    existing.orders += 1;
    existing.revenue += order.totalAmount;
    if (isCash) existing.cashRevenue += order.totalAmount;
    else existing.onlineRevenue += order.totalAmount;

    bucketMap.set(label, existing);
  }

  return {
    period,
    totalOrders: activeOrders.length,
    totalRevenue,
    cashRevenue,
    onlineRevenue,
    cashOrders,
    onlineOrders,
    totalAdults,
    totalChildren,
    buckets: Array.from(bucketMap.values()),
  };
}
