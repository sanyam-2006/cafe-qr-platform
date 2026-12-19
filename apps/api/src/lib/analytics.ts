import type {
  AnalyticsBucket,
  AnalyticsPeriod,
  AnalyticsSummaryDTO,
} from '@cafe-qr/shared';
import type { Order } from '@prisma/client';

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function endOfDay(date: Date): Date {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    23,
    59,
    59,
    999,
  );
}

export function parseLocalDate(value?: string): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return null;
  const [y, m, d] = value.trim().split('-').map(Number);
  const parsed = new Date(y, m - 1, d);
  if (
    parsed.getFullYear() !== y ||
    parsed.getMonth() !== m - 1 ||
    parsed.getDate() !== d
  ) {
    return null;
  }
  return parsed;
}

export function resolveDateRange(params: {
  period: AnalyticsPeriod;
  date?: string;
  from?: string;
  to?: string;
  now?: Date;
}): { start: Date; end?: Date } {
  const fromDate = parseLocalDate(params.from);
  const toDate = parseLocalDate(params.to);

  if (fromDate || toDate) {
    return {
      start: fromDate ? startOfDay(fromDate) : new Date(0),
      ...(toDate ? { end: endOfDay(toDate) } : {}),
    };
  }

  const targetDate = parseLocalDate(params.date);
  if (targetDate) {
    if (params.period === 'daily') {
      return { start: startOfDay(targetDate), end: endOfDay(targetDate) };
    }
    if (params.period === 'monthly') {
      return {
        start: new Date(targetDate.getFullYear(), targetDate.getMonth(), 1),
        end: endOfDay(
          new Date(targetDate.getFullYear(), targetDate.getMonth() + 1, 0),
        ),
      };
    }
    return {
      start: new Date(targetDate.getFullYear(), 0, 1),
      end: endOfDay(new Date(targetDate.getFullYear(), 11, 31)),
    };
  }

  return { start: getPeriodStart(params.period, params.now) };
}

export function resolveOrdersDateRange(params: {
  date?: string;
  from?: string;
  to?: string;
}): { gte?: Date; lte?: Date } | undefined {
  const fromDate = parseLocalDate(params.from);
  const toDate = parseLocalDate(params.to);
  if (fromDate || toDate) {
    return {
      ...(fromDate ? { gte: startOfDay(fromDate) } : {}),
      ...(toDate ? { lte: endOfDay(toDate) } : {}),
    };
  }

  const targetDate = parseLocalDate(params.date);
  if (targetDate) {
    return { gte: startOfDay(targetDate), lte: endOfDay(targetDate) };
  }

  return undefined;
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
