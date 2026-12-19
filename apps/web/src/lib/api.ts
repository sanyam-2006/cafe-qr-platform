import type {
  OrderDTO,
  PaymentSource,
  RestaurantBranding,
  TableScanState,
} from '@cafe-qr/shared';

export function getApiBaseUrl(): string {
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL;
  }
  if (typeof window !== 'undefined') {
    return `${window.location.protocol}//${window.location.hostname}:4000`;
  }
  return 'http://localhost:4000';
}

export function getSessionStorageKey(slug: string, tableNumber: number): string {
  return `cafe_qr_session:${slug}:${tableNumber}`;
}

export async function fetchPublicRestaurants(): Promise<RestaurantBranding[]> {
  const res = await fetch(`${getApiBaseUrl()}/api/public/restaurants`, {
    cache: 'no-store',
  });
  if (!res.ok) throw new Error('Failed to load restaurants');
  const data = (await res.json()) as { restaurants: RestaurantBranding[] };
  return data.restaurants;
}

export async function scanTableQr(
  slug: string,
  tableNumber: number,
  sessionToken?: string | null,
): Promise<TableScanState> {
  const headers: Record<string, string> = {};
  if (sessionToken) {
    headers['x-table-session'] = sessionToken;
  }
  const res = await fetch(
    `${getApiBaseUrl()}/api/public/restaurants/${encodeURIComponent(slug)}/tables/${tableNumber}/scan`,
    { headers, cache: 'no-store' },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || 'Unable to load table QR page');
  }
  return (await res.json()) as TableScanState;
}

export async function placeCustomerOrder(
  slug: string,
  tableNumber: number,
  payload: {
    customerName: string;
    customerMobile: string;
    adultsCount: number;
    childrenCount: number;
    paymentSource: PaymentSource;
    items: Array<{ menuItemId: string; quantity: number }>;
  },
): Promise<{ sessionToken: string; order: OrderDTO }> {
  const res = await fetch(
    `${getApiBaseUrl()}/api/public/restaurants/${encodeURIComponent(slug)}/tables/${tableNumber}/orders`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || 'Could not place order');
  }
  return (await res.json()) as { sessionToken: string; order: OrderDTO };
}
