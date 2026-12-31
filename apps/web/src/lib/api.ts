import type {
  OrderDTO,
  PaymentSource,
  RestaurantBranding,
  TableScanState,
} from '@cafe-qr/shared';

function normalizeExternalUrl(raw: string, fallbackScheme: 'http' | 'https'): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  return `${fallbackScheme}://${trimmed}`;
}

export function getApiBaseUrl(): string {
  if (typeof window === 'undefined' && process.env.INTERNAL_API_URL) {
    return normalizeExternalUrl(process.env.INTERNAL_API_URL, 'http');
  }
  if (process.env.NEXT_PUBLIC_API_URL) {
    return normalizeExternalUrl(process.env.NEXT_PUBLIC_API_URL, 'https');
  }
  if (typeof window !== 'undefined') {
    return `${window.location.protocol}//${window.location.hostname}:4000`;
  }
  return 'http://127.0.0.1:4000';
}

export function getSessionCookieName(slug: string, tableNumber: number): string {
  return `cafe_qr_session_${slug}_${tableNumber}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function getSessionStorageKey(slug: string, tableNumber: number): string {
  return `cafe_qr_session:${slug}:${tableNumber}`;
}

export function getLastReceiptStorageKey(
  slug: string,
  tableNumber: number,
): string {
  return `cafe_qr_last_receipt:${slug}:${tableNumber}`;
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
  timeoutMs?: number,
): Promise<TableScanState> {
  const headers: Record<string, string> = {};
  if (sessionToken) {
    headers['x-table-session'] = sessionToken;
  }
  const controller = timeoutMs ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;
  try {
    const res = await fetch(
      `${getApiBaseUrl()}/api/public/restaurants/${encodeURIComponent(slug)}/tables/${tableNumber}/scan`,
      {
        headers,
        cache: 'no-store',
        ...(controller ? { signal: controller.signal } : {}),
      },
    );
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error || 'Unable to load table QR page');
    }
    return (await res.json()) as TableScanState;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface RazorpayInitResponse {
  mode: 'LIVE' | 'DEMO';
  keyId: string | null;
  razorpayOrderId: string;
  amountPaise: number;
  currency: string;
  totalAmount: number;
  restaurantName: string;
  upiQrDataUrl?: string | null;
  upiUri?: string | null;
}

export async function createRazorpayUpiOrder(
  slug: string,
  tableNumber: number,
  items: Array<{ menuItemId: string; quantity: number }>,
): Promise<RazorpayInitResponse> {
  const res = await fetch(
    `${getApiBaseUrl()}/api/public/restaurants/${encodeURIComponent(slug)}/tables/${tableNumber}/razorpay-order`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || 'Could not initiate Razorpay UPI order');
  }
  return (await res.json()) as RazorpayInitResponse;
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
    upiApp?: string;
    razorpayOrderId?: string;
    razorpayPaymentId?: string;
    razorpaySignature?: string;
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

export async function fetchOrderReceipt(
  slug: string,
  orderId: string,
  sessionToken: string,
): Promise<{ restaurant: RestaurantBranding; order: OrderDTO }> {
  const res = await fetch(
    `${getApiBaseUrl()}/api/public/restaurants/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}/receipt`,
    {
      headers: { 'x-table-session': sessionToken },
      cache: 'no-store',
    },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || 'Receipt not available yet');
  }
  return (await res.json()) as { restaurant: RestaurantBranding; order: OrderDTO };
}
