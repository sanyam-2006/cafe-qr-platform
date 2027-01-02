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

export function getScanStorageKey(slug: string, tableNumber: number): string {
  return `cafe_qr_scan:${slug}:${tableNumber}`;
}

export function getClosedTabStorageKey(slug: string, tableNumber: number): string {
  return `cafe_qr_tab_closed:${slug}:${tableNumber}`;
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
  scanToken?: string | null,
  adminPreview = false,
): Promise<TableScanState> {
  const headers: Record<string, string> = {};
  if (sessionToken) {
    headers['x-table-session'] = sessionToken;
  }
  if (scanToken) {
    headers['x-scan-token'] = scanToken;
  }
  const controller = timeoutMs ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;
  const previewQs = adminPreview ? '?preview=admin' : '';
  try {
    const res = await fetch(
      `${getApiBaseUrl()}/api/public/restaurants/${encodeURIComponent(slug)}/tables/${tableNumber}/scan${previewQs}`,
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
  isMerchantQr?: boolean;
  ownerUpiId?: string | null;
}

export async function createRazorpayUpiOrder(
  slug: string,
  tableNumber: number,
  items: Array<{ menuItemId: string; quantity: number }>,
  scanToken?: string | null,
  coords?: { lat: number; lng: number } | null,
): Promise<RazorpayInitResponse> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (scanToken) headers['x-scan-token'] = scanToken;
  const res = await fetch(
    `${getApiBaseUrl()}/api/public/restaurants/${encodeURIComponent(slug)}/tables/${tableNumber}/razorpay-order`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        items,
        scanToken: scanToken ?? undefined,
        ...(coords ? { customerLat: coords.lat, customerLng: coords.lng } : {}),
      }),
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
  scanToken?: string | null,
  coords?: { lat: number; lng: number } | null,
): Promise<{ sessionToken: string; order: OrderDTO }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (scanToken) headers['x-scan-token'] = scanToken;
  const res = await fetch(
    `${getApiBaseUrl()}/api/public/restaurants/${encodeURIComponent(slug)}/tables/${tableNumber}/orders`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ...payload,
        scanToken: scanToken ?? undefined,
        ...(coords ? { customerLat: coords.lat, customerLng: coords.lng } : {}),
      }),
    },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || 'Could not place order');
  }
  return (await res.json()) as { sessionToken: string; order: OrderDTO };
}

export async function pingScanActivity(
  slug: string,
  tableNumber: number,
  scanToken: string,
  hasCartActivity = false,
): Promise<{ hasCartActivity: boolean; scanExpiresAt: string } | null> {
  try {
    const res = await fetch(
      `${getApiBaseUrl()}/api/public/restaurants/${encodeURIComponent(slug)}/tables/${tableNumber}/scan/activity`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-scan-token': scanToken,
        },
        body: JSON.stringify({ scanToken, hasCartActivity }),
      },
    );
    if (!res.ok) return null;
    return (await res.json()) as { hasCartActivity: boolean; scanExpiresAt: string };
  } catch {
    return null;
  }
}

export async function closeTableScanSession(
  slug: string,
  tableNumber: number,
  scanToken: string,
): Promise<void> {
  await fetch(
    `${getApiBaseUrl()}/api/public/restaurants/${encodeURIComponent(slug)}/tables/${tableNumber}/scan/close`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-scan-token': scanToken,
      },
      body: JSON.stringify({ scanToken }),
    },
  ).catch(() => undefined);
}

export async function submitOrderFeedback(
  slug: string,
  orderId: string,
  sessionToken: string,
  payload: { rating: number; comment?: string },
): Promise<{ closed: boolean; order: OrderDTO }> {
  const res = await fetch(
    `${getApiBaseUrl()}/api/public/restaurants/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}/feedback`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-table-session': sessionToken,
      },
      body: JSON.stringify(payload),
    },
  );
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    closed?: boolean;
    order?: OrderDTO;
  };
  if (!res.ok || !body.order) {
    throw new Error(body.error || 'Could not submit feedback');
  }
  return { closed: Boolean(body.closed), order: body.order };
}

export async function closeFeedbackSession(
  slug: string,
  orderId: string,
  sessionToken: string,
): Promise<void> {
  await fetch(
    `${getApiBaseUrl()}/api/public/restaurants/${encodeURIComponent(slug)}/orders/${encodeURIComponent(orderId)}/feedback/close`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-table-session': sessionToken,
      },
      body: JSON.stringify({ sessionToken }),
    },
  ).catch(() => undefined);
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
