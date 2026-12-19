import type {
  AnalyticsPeriod,
  AnalyticsSummaryDTO,
  CustomerStreakDTO,
  DiningTableDTO,
  MenuCategoryDTO,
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

export interface DateFilterParams {
  date?: string;
  from?: string;
  to?: string;
}

function appendDateParams(qs: URLSearchParams, filter?: DateFilterParams): void {
  if (filter?.date) qs.set('date', filter.date);
  if (filter?.from) qs.set('from', filter.from);
  if (filter?.to) qs.set('to', filter.to);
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
  getOrders: (baseUrl: string, token: string, filter?: DateFilterParams) => {
    const qs = new URLSearchParams();
    appendDateParams(qs, filter);
    const q = qs.toString();
    return mobileFetch<{ orders: OrderDTO[] }>(
      baseUrl,
      `/api/owner/orders${q ? `?${q}` : ''}`,
      token,
    );
  },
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
  addTable: (baseUrl: string, token: string) =>
    mobileFetch<{ table: DiningTableDTO }>(baseUrl, '/api/owner/tables', token, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  freeTable: (baseUrl: string, token: string, tableId: string) =>
    mobileFetch<{ table: DiningTableDTO }>(
      baseUrl,
      `/api/owner/tables/${tableId}/free`,
      token,
      { method: 'PATCH' },
    ),
  getMenu: (baseUrl: string, token: string) =>
    mobileFetch<{ categories: MenuCategoryDTO[]; items: MenuItemDTO[] }>(
      baseUrl,
      '/api/owner/menu',
      token,
    ),
  createCategory: (baseUrl: string, token: string, name: string) =>
    mobileFetch<{ category: MenuCategoryDTO }>(
      baseUrl,
      '/api/owner/menu/categories',
      token,
      { method: 'POST', body: JSON.stringify({ name }) },
    ),
  createItem: (
    baseUrl: string,
    token: string,
    payload: {
      categoryId: string;
      name: string;
      description: string;
      price: number;
      isVeg: boolean;
    },
  ) =>
    mobileFetch<{ item: MenuItemDTO }>(
      baseUrl,
      '/api/owner/menu/items',
      token,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  deleteItem: (baseUrl: string, token: string, itemId: string) =>
    mobileFetch<{ deleted: boolean }>(
      baseUrl,
      `/api/owner/menu/items/${itemId}`,
      token,
      { method: 'DELETE' },
    ),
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
  getAnalytics: (
    baseUrl: string,
    token: string,
    period: AnalyticsPeriod,
    filter?: DateFilterParams,
  ) => {
    const qs = new URLSearchParams({ period });
    appendDateParams(qs, filter);
    return mobileFetch<AnalyticsSummaryDTO>(
      baseUrl,
      `/api/owner/analytics?${qs.toString()}`,
      token,
    );
  },
  getStreaks: (baseUrl: string, token: string) =>
    mobileFetch<{ streaks: CustomerStreakDTO[] }>(
      baseUrl,
      '/api/owner/streaks',
      token,
    ),
  updatePayoutSettings: (
    baseUrl: string,
    token: string,
    payload: {
      ownerUpiId?: string;
      ownerBankName?: string;
      razorpayAccountId?: string;
    },
  ) =>
    mobileFetch<{ restaurant: RestaurantBranding }>(
      baseUrl,
      '/api/owner/payout-settings',
      token,
      { method: 'PATCH', body: JSON.stringify(payload) },
    ),
};
