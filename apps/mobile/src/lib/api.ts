import type {
  AnalyticsPeriod,
  AnalyticsSummaryDTO,
  CustomerStreakDTO,
  DiningTableDTO,
  MenuItemDTO,
  OrderDTO,
  OrderStatus,
  RestaurantBranding,
} from '@cafe-qr/shared';

async function mobileFetch<T>(
  baseUrl: string,
  path: string,
  token: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

export async function loginMobileOwner(
  baseUrl: string,
  payload: { restaurantCode: string; email: string; password: string },
) {
  const res = await fetch(`${baseUrl}/api/owner/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as {
    error?: string;
    token: string;
    restaurant: RestaurantBranding;
    owner: { id: string; name: string; email: string };
  };
  if (!res.ok) throw new Error(data.error || 'Login failed');
  return data;
}

export const mobileApi = {
  registerDevice: (baseUrl: string, token: string, pushToken: string) =>
    mobileFetch(baseUrl, '/api/owner/devices/register', token, {
      method: 'POST',
      body: JSON.stringify({
        platform: 'MOBILE',
        token: pushToken,
        deviceLabel: 'Owner Mobile App',
      }),
    }),
  getOrders: (baseUrl: string, token: string) =>
    mobileFetch<{ orders: OrderDTO[] }>(baseUrl, '/api/owner/orders', token),
  sendEta: (baseUrl: string, token: string, orderId: string, etaMinutes: number) =>
    mobileFetch<{ order: OrderDTO }>(
      baseUrl,
      `/api/owner/orders/${orderId}/eta`,
      token,
      { method: 'PATCH', body: JSON.stringify({ etaMinutes }) },
    ),
  updateStatus: (
    baseUrl: string,
    token: string,
    orderId: string,
    orderStatus: OrderStatus,
  ) =>
    mobileFetch<{ order: OrderDTO }>(
      baseUrl,
      `/api/owner/orders/${orderId}/status`,
      token,
      { method: 'PATCH', body: JSON.stringify({ orderStatus }) },
    ),
  markCashPaid: (baseUrl: string, token: string, orderId: string) =>
    mobileFetch<{ order: OrderDTO }>(
      baseUrl,
      `/api/owner/orders/${orderId}/payment`,
      token,
      {
        method: 'PATCH',
        body: JSON.stringify({ paymentStatus: 'PAID', completeAndFreeTable: true }),
      },
    ),
  getTables: (baseUrl: string, token: string) =>
    mobileFetch<{ tables: DiningTableDTO[] }>(baseUrl, '/api/owner/tables', token),
  freeTable: (baseUrl: string, token: string, tableId: string) =>
    mobileFetch<{ table: DiningTableDTO }>(
      baseUrl,
      `/api/owner/tables/${tableId}/free`,
      token,
      { method: 'PATCH' },
    ),
  getMenu: (baseUrl: string, token: string) =>
    mobileFetch<{ items: MenuItemDTO[] }>(baseUrl, '/api/owner/menu', token),
  toggleStock: (
    baseUrl: string,
    token: string,
    itemId: string,
    inStock: boolean,
  ) =>
    mobileFetch<{ item: MenuItemDTO }>(
      baseUrl,
      `/api/owner/menu/items/${itemId}`,
      token,
      { method: 'PATCH', body: JSON.stringify({ inStock }) },
    ),
  getAnalytics: (baseUrl: string, token: string, period: AnalyticsPeriod) =>
    mobileFetch<AnalyticsSummaryDTO>(
      baseUrl,
      `/api/owner/analytics?period=${period}`,
      token,
    ),
  getStreaks: (baseUrl: string, token: string) =>
    mobileFetch<{ streaks: CustomerStreakDTO[] }>(
      baseUrl,
      '/api/owner/streaks',
      token,
    ),
};
