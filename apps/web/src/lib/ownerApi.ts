import type {
  AnalyticsPeriod,
  AnalyticsSummaryDTO,
  CustomerStreakDTO,
  DiningTableDTO,
  MenuCategoryDTO,
  MenuItemDTO,
  OrderDTO,
  OrderStatus,
  OwnerPayoutSettings,
  RestaurantBranding,
  RestaurantFeedbackSummaryDTO,
} from '@cafe-qr/shared';
import { getApiBaseUrl } from './api';

export interface OwnerSession {
  token: string;
  restaurant: RestaurantBranding;
  ownerName: string;
}

export interface DateFilterParams {
  date?: string;
  from?: string;
  to?: string;
  all?: boolean;
}

export const OWNER_SESSION_STORAGE_KEY = 'cafe_qr_owner_web_session';

export function playOrderChime(): void {
  try {
    const AudioCtx = window.AudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.45);
  } catch {
    // Audio playback optional before user interaction
  }
}

export function triggerPcOrderAlert(title: string, body: string): void {
  playOrderChime();
  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
    new Notification(title, { body });
  }
}

async function authedFetch<T>(
  path: string,
  token: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Request failed');
  }
  return data;
}

function buildDateQuery(filter?: DateFilterParams): string {
  const qs = new URLSearchParams();
  if (filter?.date) qs.set('date', filter.date);
  if (filter?.from) qs.set('from', filter.from);
  if (filter?.to) qs.set('to', filter.to);
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export async function loginOwnerWeb(payload: {
  restaurantCode: string;
  email: string;
  password: string;
}): Promise<OwnerSession> {
  const res = await fetch(`${getApiBaseUrl()}/api/owner/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    token?: string;
    restaurant?: RestaurantBranding;
    owner?: { id: string; name: string; email: string };
  };
  if (!res.ok || !data.token || !data.restaurant || !data.owner) {
    throw new Error(data.error || 'Invalid Restaurant ID, Email, or Password');
  }
  return {
    token: data.token,
    restaurant: data.restaurant,
    ownerName: data.owner.name,
  };
}

export const ownerWebApi = {
  getOrders: (token: string, filter?: DateFilterParams) =>
    authedFetch<{ orders: OrderDTO[] }>(
      `/api/owner/orders${buildDateQuery(filter)}`,
      token,
    ),
  sendEta: (token: string, orderId: string, etaMinutes: number, etaNote?: string) =>
    authedFetch<{ order: OrderDTO }>(`/api/owner/orders/${orderId}/eta`, token, {
      method: 'PATCH',
      body: JSON.stringify({ etaMinutes, etaNote }),
    }),
  updateStatus: (token: string, orderId: string, orderStatus: OrderStatus) =>
    authedFetch<{ order: OrderDTO }>(`/api/owner/orders/${orderId}/status`, token, {
      method: 'PATCH',
      body: JSON.stringify({ orderStatus }),
    }),
  markPaid: (token: string, orderId: string, completeAndFreeTable = true) =>
    authedFetch<{ order: OrderDTO }>(`/api/owner/orders/${orderId}/payment`, token, {
      method: 'PATCH',
      body: JSON.stringify({ paymentStatus: 'PAID', completeAndFreeTable }),
    }),
  getTables: (token: string) =>
    authedFetch<{ tables: DiningTableDTO[] }>('/api/owner/tables', token),
  addTable: (token: string) =>
    authedFetch<{ table: DiningTableDTO }>('/api/owner/tables', token, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  freeTable: (token: string, tableId: string) =>
    authedFetch<{ table: DiningTableDTO }>(`/api/owner/tables/${tableId}/free`, token, {
      method: 'PATCH',
    }),
  getMenu: (token: string) =>
    authedFetch<{ categories: MenuCategoryDTO[]; items: MenuItemDTO[] }>(
      '/api/owner/menu',
      token,
    ),
  createCategory: (token: string, name: string) =>
    authedFetch<{ category: MenuCategoryDTO }>('/api/owner/menu/categories', token, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  createItem: (
    token: string,
    payload: {
      categoryId: string;
      name: string;
      description: string;
      price: number;
      isVeg: boolean;
      imageUrl?: string | null;
    },
  ) =>
    authedFetch<{ item: MenuItemDTO }>('/api/owner/menu/items', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  toggleItemStock: (token: string, itemId: string, inStock: boolean) =>
    authedFetch<{ item: MenuItemDTO }>(`/api/owner/menu/items/${itemId}`, token, {
      method: 'PATCH',
      body: JSON.stringify({ inStock }),
    }),
  updateItemImage: (token: string, itemId: string, imageUrl: string | null) =>
    authedFetch<{ item: MenuItemDTO }>(`/api/owner/menu/items/${itemId}`, token, {
      method: 'PATCH',
      body: JSON.stringify({ imageUrl }),
    }),
  deleteItem: (token: string, itemId: string) =>
    authedFetch<{ deleted: boolean }>(`/api/owner/menu/items/${itemId}`, token, {
      method: 'DELETE',
    }),
  updateBranding: (token: string, payload: { logoImageUrl: string | null }) =>
    authedFetch<{ restaurant: RestaurantBranding }>('/api/owner/branding', token, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getAnalytics: (
    token: string,
    period: AnalyticsPeriod,
    filter?: DateFilterParams,
  ) => {
    const qs = new URLSearchParams({ period });
    if (filter?.all) qs.set('all', '1');
    if (filter?.date) qs.set('date', filter.date);
    if (filter?.from) qs.set('from', filter.from);
    if (filter?.to) qs.set('to', filter.to);
    return authedFetch<AnalyticsSummaryDTO>(
      `/api/owner/analytics?${qs.toString()}`,
      token,
    );
  },
  getStreaks: (token: string) =>
    authedFetch<{ streaks: CustomerStreakDTO[] }>('/api/owner/streaks', token),
  getFeedback: (token: string) =>
    authedFetch<RestaurantFeedbackSummaryDTO>('/api/owner/feedback', token),
  updatePayoutSettings: (token: string, payload: OwnerPayoutSettings) =>
    authedFetch<{ restaurant: RestaurantBranding }>(
      '/api/owner/payout-settings',
      token,
      { method: 'PATCH', body: JSON.stringify(payload) },
    ),
  updateLocationSettings: (
    token: string,
    payload: {
      latitude: number | null;
      longitude: number | null;
      geofenceRadiusMeters?: number;
    },
  ) =>
    authedFetch<{ restaurant: RestaurantBranding }>(
      '/api/owner/location-settings',
      token,
      { method: 'PATCH', body: JSON.stringify(payload) },
    ),
  getExcelExportUrl: (
    token: string,
    period: AnalyticsPeriod,
    filter?: DateFilterParams,
  ) => {
    const qs = new URLSearchParams({ period, token });
    if (filter?.all) qs.set('all', '1');
    if (filter?.date) qs.set('date', filter.date);
    if (filter?.from) qs.set('from', filter.from);
    if (filter?.to) qs.set('to', filter.to);
    return `${getApiBaseUrl()}/api/owner/export/excel?${qs.toString()}`;
  },
};
