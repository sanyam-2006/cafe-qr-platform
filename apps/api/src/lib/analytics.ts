import type {
  AnalyticsBucket,
  AnalyticsPeriod,
  AnalyticsSummaryDTO,
  TopMenuItemMetric,
} from '@cafe-qr/shared';
import type { Order, OrderItem } from '@prisma/client';

export const APP_TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Kolkata';

function getTimezoneYmd(date: Date): { y: number; m: number; d: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = Number(parts.find((p) => p.type === 'year')?.value ?? date.getFullYear());
  const m = Number(parts.find((p) => p.type === 'month')?.value ?? date.getMonth() + 1);
  const d = Number(parts.find((p) => p.type === 'day')?.value ?? date.getDate());
  return { y, m, d };
}

function makeZoneDate(
  y: number,
  m1Based: number,
  d: number,
  endOfDayFlag = false,
): Date {
  const pad = (n: number) => String(n).padStart(2, '0');
  const timePart = endOfDayFlag ? '23:59:59.999' : '00:00:00.000';
  if (APP_TIMEZONE === 'Asia/Kolkata') {
    return new Date(`${y}-${pad(m1Based)}-${pad(d)}T${timePart}+05:30`);
  }
  return endOfDayFlag
    ? new Date(y, m1Based - 1, d, 23, 59, 59, 999)
    : new Date(y, m1Based - 1, d, 0, 0, 0, 0);
}

function startOfDay(date: Date): Date {
  const { y, m, d } = getTimezoneYmd(date);
  return makeZoneDate(y, m, d, false);
}

function endOfDay(date: Date): Date {
  const { y, m, d } = getTimezoneYmd(date);
  return makeZoneDate(y, m, d, true);
}

export function parseLocalDate(value?: string): { y: number; m: number; d: number } | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return null;
  const [y, m, d] = value.trim().split('-').map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return { y, m, d };
}

export function resolveDateRange(params: {
  period: AnalyticsPeriod;
  date?: string;
  from?: string;
  to?: string;
  all?: boolean;
  now?: Date;
}): { start: Date; end?: Date } {
  if (params.all) {
    return { start: new Date(0) };
  }
  const fromDate = parseLocalDate(params.from);
  const toDate = parseLocalDate(params.to);

  if (fromDate || toDate) {
    return {
      start: fromDate ? makeZoneDate(fromDate.y, fromDate.m, fromDate.d, false) : new Date(0),
      ...(toDate ? { end: makeZoneDate(toDate.y, toDate.m, toDate.d, true) } : {}),
    };
  }

  const targetDate = parseLocalDate(params.date);
  if (targetDate) {
    if (params.period === 'daily') {
      return {
        start: makeZoneDate(targetDate.y, targetDate.m, targetDate.d, false),
        end: makeZoneDate(targetDate.y, targetDate.m, targetDate.d, true),
      };
    }
    if (params.period === 'monthly') {
      const lastDay = new Date(Date.UTC(targetDate.y, targetDate.m, 0)).getUTCDate();
      return {
        start: makeZoneDate(targetDate.y, targetDate.m, 1, false),
        end: makeZoneDate(targetDate.y, targetDate.m, lastDay, true),
      };
    }
    return {
      start: makeZoneDate(targetDate.y, 1, 1, false),
      end: makeZoneDate(targetDate.y, 12, 31, true),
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
      ...(fromDate ? { gte: makeZoneDate(fromDate.y, fromDate.m, fromDate.d, false) } : {}),
      ...(toDate ? { lte: makeZoneDate(toDate.y, toDate.m, toDate.d, true) } : {}),
    };
  }

  const targetDate = parseLocalDate(params.date);
  if (targetDate) {
    return {
      gte: makeZoneDate(targetDate.y, targetDate.m, targetDate.d, false),
      lte: makeZoneDate(targetDate.y, targetDate.m, targetDate.d, true),
    };
  }

  return undefined;
}

function formatBucketKey(date: Date, period: AnalyticsPeriod): string {
  if (period === 'daily') {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: APP_TIMEZONE,
      hour: 'numeric',
      hour12: true,
    }).format(date);
  }
  if (period === 'monthly') {
    const day = new Intl.DateTimeFormat('en-US', {
      timeZone: APP_TIMEZONE,
      day: 'numeric',
    }).format(date);
    const month = new Intl.DateTimeFormat('en-US', {
      timeZone: APP_TIMEZONE,
      month: 'short',
    }).format(date);
    return `${day} ${month}`;
  }
  return new Intl.DateTimeFormat('en-US', {
    timeZone: APP_TIMEZONE,
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function getPeriodStart(period: AnalyticsPeriod, now = new Date()): Date {
  const { y, m, d } = getTimezoneYmd(now);
  if (period === 'daily') {
    return makeZoneDate(y, m, d, false);
  }
  if (period === 'monthly') {
    return makeZoneDate(y, m, 1, false);
  }
  return makeZoneDate(y, 1, 1, false);
}

type OrderWithOptionalItems = Order & { items?: OrderItem[] };

export function buildAnalyticsSummary(
  orders: OrderWithOptionalItems[],
  period: AnalyticsPeriod,
): AnalyticsSummaryDTO {
  const activeOrders = orders.filter((o) => o.orderStatus !== 'CANCELLED');
  const bucketMap = new Map<string, AnalyticsBucket>();
  const itemMap = new Map<string, TopMenuItemMetric>();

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

    for (const line of order.items ?? []) {
      const prevItem = itemMap.get(line.name) ?? {
        name: line.name,
        quantity: 0,
        revenue: 0,
      };
      prevItem.quantity += line.quantity;
      prevItem.revenue += line.quantity * line.unitPrice;
      itemMap.set(line.name, prevItem);
    }

    const eventTime = order.paidAt ?? order.createdAt;
    const label = formatBucketKey(eventTime, period);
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

  const topItems = Array.from(itemMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 6);

  return {
    period,
    totalOrders: activeOrders.length,
    totalRevenue,
    averageOrderValue:
      activeOrders.length > 0 ? totalRevenue / activeOrders.length : 0,
    cashRevenue,
    onlineRevenue,
    cashOrders,
    onlineOrders,
    totalAdults,
    totalChildren,
    buckets: Array.from(bucketMap.values()),
    topItems,
  };
}
