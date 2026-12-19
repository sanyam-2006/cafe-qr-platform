'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  formatCurrency,
  SOCKET_EVENTS,
  type CustomerStreakDTO,
  type DiningTableDTO,
  type OrderDTO,
  type PaymentSource,
  type TableScanState,
} from '@cafe-qr/shared';
import {
  Check,
  CreditCard,
  Flame,
  Lock,
  Minus,
  Plus,
  ReceiptText,
  ShoppingBag,
  Smartphone,
  Users,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import { io } from 'socket.io-client';
import {
  createRazorpayUpiOrder,
  fetchOrderReceipt,
  getApiBaseUrl,
  getLastReceiptStorageKey,
  getSessionCookieName,
  getSessionStorageKey,
  placeCustomerOrder,
  scanTableQr,
  type RazorpayInitResponse,
} from '@/lib/api';
import { LiveOrderTracker } from './LiveOrderTracker';
import { OrderReceiptModal } from './OrderReceiptModal';
import { StreakLeaderboard } from './StreakLeaderboard';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

async function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (window.Razorpay) return true;
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function applyUpiAppScheme(
  upiUri: string,
  upiApp: 'GPay' | 'PhonePe' | 'Paytm' | 'UPI',
  generic = false,
): string {
  const qIdx = upiUri.indexOf('?');
  const query = qIdx >= 0 ? upiUri.slice(qIdx + 1) : '';
  if (!generic) {
    if (upiApp === 'GPay') return `tez://upi/pay?${query}`;
    if (upiApp === 'PhonePe') return `phonepe://pay?${query}`;
    if (upiApp === 'Paytm') return `paytmmp://pay?${query}`;
  }
  return `upi://pay?${query}`;
}

function buildUpiIntentUrl(params: {
  ownerUpiId: string;
  restaurantName: string;
  amount: number;
  tableNumber: number;
  upiApp: 'GPay' | 'PhonePe' | 'Paytm' | 'UPI';
  generic?: boolean;
}): string {
  const cleanName = params.restaurantName.replace(/[#&=?+]/g, ' ').trim();
  const cleanNote = `Order at ${cleanName} Table ${params.tableNumber}`;
  const query =
    `pa=${encodeURIComponent(params.ownerUpiId)}` +
    `&pn=${encodeURIComponent(cleanName)}` +
    `&am=${params.amount.toFixed(2)}` +
    `&cu=INR` +
    `&tn=${encodeURIComponent(cleanNote)}`;

  return applyUpiAppScheme(`upi://pay?${query}`, params.upiApp, Boolean(params.generic));
}

async function readUpiQrPayloadFromImage(
  imgEl: HTMLImageElement | null,
  fallbackAmount: number,
): Promise<string | null> {
  if (!imgEl || typeof window === 'undefined') return null;
  const Detector = (
    window as unknown as {
      BarcodeDetector?: new (opts: { formats: string[] }) => {
        detect: (src: HTMLImageElement) => Promise<Array<{ rawValue?: string }>>;
      };
    }
  ).BarcodeDetector;
  if (!Detector) return null;

  try {
    const detector = new Detector({ formats: ['qr_code'] });
    const barcodes = await detector.detect(imgEl);
    const raw = barcodes.find((b) =>
      b.rawValue?.trim().toLowerCase().startsWith('upi://pay'),
    )?.rawValue;
    if (!raw) return null;

    const qIdx = raw.indexOf('?');
    const search = new URLSearchParams(qIdx >= 0 ? raw.slice(qIdx + 1) : '');
    if (!search.get('am') && fallbackAmount > 0) {
      search.delete('sign');
      search.set('am', fallbackAmount.toFixed(2));
    }
    if (!search.get('cu')) search.set('cu', 'INR');
    const pairs: string[] = [];
    search.forEach((value, key) => {
      pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
    });
    return `upi://pay?${pairs.join('&')}`;
  } catch {
    return null;
  }
}

interface TableOrderingViewProps {
  slug: string;
  tableNumber: number;
  initialScanState?: TableScanState | null;
}

export function TableOrderingView({
  slug,
  tableNumber,
  initialScanState = null,
}: TableOrderingViewProps) {
  const [scanState, setScanState] = useState<TableScanState | null>(
    initialScanState,
  );
  const [loading, setLoading] = useState(!initialScanState);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'menu' | 'streaks'>('menu');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  const [cart, setCart] = useState<Record<string, number>>({});
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  // Guest checkout fields (no customer login required)
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [adultsCount, setAdultsCount] = useState(2);
  const [childrenCount, setChildrenCount] = useState(0);
  const [paymentSource, setPaymentSource] = useState<PaymentSource>('CASH');
  const [upiApp, setUpiApp] = useState<'GPay' | 'PhonePe' | 'Paytm' | 'UPI'>('GPay');
  const [upiSheetError, setUpiSheetError] = useState<string | null>(null);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const qrImgRef = useRef<HTMLImageElement | null>(null);
  const [razorpaySheet, setRazorpaySheet] = useState<{
    rzp: RazorpayInitResponse;
    items: Array<{ menuItemId: string; quantity: number }>;
  } | null>(null);
  const [receiptData, setReceiptData] = useState<{
    restaurant: TableScanState['restaurant'];
    order: OrderDTO;
  } | null>(null);
  const [hasSavedReceipt, setHasSavedReceipt] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setHasSavedReceipt(
      Boolean(window.localStorage.getItem(getLastReceiptStorageKey(slug, tableNumber))),
    );
  }, [slug, tableNumber, scanState]);

  const loadState = useCallback(async () => {
    try {
      setError(null);
      const storageKey = getSessionStorageKey(slug, tableNumber);
      const cookieName = getSessionCookieName(slug, tableNumber);
      const savedSession =
        typeof window !== 'undefined' ? window.localStorage.getItem(storageKey) : null;
      const result = await scanTableQr(slug, tableNumber, savedSession);
      if (result.state === 'AVAILABLE' && savedSession && typeof window !== 'undefined') {
        window.localStorage.removeItem(storageKey);
        document.cookie = `${cookieName}=; path=/; max-age=0`;
      }
      setScanState(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load menu');
    } finally {
      setLoading(false);
    }
  }, [slug, tableNumber]);

  useEffect(() => {
    // Only fetch on mount if SSR didn't already supply data (or if localStorage has a session token SSR didn't see)
    if (!initialScanState) {
      void loadState();
      return;
    }
    if (typeof window !== 'undefined' && initialScanState.state === 'RESERVED') {
      const saved = window.localStorage.getItem(
        getSessionStorageKey(slug, tableNumber),
      );
      if (saved) void loadState();
    }
  }, [initialScanState, loadState, slug, tableNumber]);

  // Real-time Socket.IO connection for live ETA & table release updates
  const restaurantId = scanState?.restaurant.id;
  useEffect(() => {
    if (!restaurantId) return;
    const socket = io(getApiBaseUrl(), { transports: ['websocket', 'polling'] });

    socket.on('connect', () => {
      socket.emit(SOCKET_EVENTS.JOIN_TABLE, { restaurantId, tableNumber });
      socket.emit(SOCKET_EVENTS.JOIN_RESTAURANT, restaurantId);
    });

    socket.on(SOCKET_EVENTS.ORDER_UPDATED, (updatedOrder: OrderDTO) => {
      setScanState((prev) => {
        if (!prev || prev.state !== 'ACTIVE_SESSION') return prev;
        if (prev.order.id !== updatedOrder.id) return prev;
        return { ...prev, order: updatedOrder };
      });
    });

    socket.on(SOCKET_EVENTS.TABLE_UPDATED, (updatedTable: DiningTableDTO) => {
      if (updatedTable.tableNumber !== tableNumber) return;
      if (updatedTable.status === 'AVAILABLE') {
        if (typeof window !== 'undefined') {
          window.localStorage.removeItem(getSessionStorageKey(slug, tableNumber));
          document.cookie = `${getSessionCookieName(slug, tableNumber)}=; path=/; max-age=0`;
        }
        setCart({});
        setCheckoutOpen(false);
        void loadState();
      }
    });

    socket.on(SOCKET_EVENTS.MENU_UPDATED, () => {
      void loadState();
    });

    socket.on(SOCKET_EVENTS.STREAK_UPDATED, (streaks: CustomerStreakDTO[]) => {
      setScanState((prev) => {
        if (!prev || prev.state === 'RESERVED') return prev;
        return { ...prev, streaks };
      });
    });

    return () => {
      socket.disconnect();
    };
  }, [restaurantId, slug, tableNumber, loadState]);

  const availableItems = useMemo(
    () => (scanState?.state === 'AVAILABLE' ? scanState.items : []),
    [scanState],
  );

  const cartSummary = useMemo(() => {
    let count = 0;
    let total = 0;
    for (const item of availableItems) {
      const qty = cart[item.id] ?? 0;
      if (qty > 0) {
        count += qty;
        total += qty * item.price;
      }
    }
    return { count, total };
  }, [availableItems, cart]);

  function updateQty(itemId: string, delta: number) {
    setCart((prev) => {
      const next = (prev[itemId] ?? 0) + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: next };
    });
  }

  async function finalizeOrder(params: {
    items: Array<{ menuItemId: string; quantity: number }>;
    razorpayOrderId?: string;
    razorpayPaymentId?: string;
    razorpaySignature?: string;
  }) {
    const result = await placeCustomerOrder(slug, tableNumber, {
      customerName: customerName.trim(),
      customerMobile: customerMobile.trim(),
      adultsCount,
      childrenCount,
      paymentSource,
      upiApp: paymentSource === 'ONLINE' ? upiApp : undefined,
      razorpayOrderId: params.razorpayOrderId,
      razorpayPaymentId: params.razorpayPaymentId,
      razorpaySignature: params.razorpaySignature,
      items: params.items,
    });

    if (typeof window !== 'undefined') {
      window.localStorage.setItem(
        getSessionStorageKey(slug, tableNumber),
        result.sessionToken,
      );
      document.cookie = `${getSessionCookieName(slug, tableNumber)}=${encodeURIComponent(result.sessionToken)}; path=/; max-age=86400; SameSite=Lax`;
      window.localStorage.setItem(
        getLastReceiptStorageKey(slug, tableNumber),
        JSON.stringify({
          orderId: result.order.id,
          sessionToken: result.sessionToken,
        }),
      );
      setHasSavedReceipt(true);
    }

    setRazorpaySheet(null);
    setCheckoutOpen(false);
    setCart({});
    if (result.order.paymentStatus === 'PAID' && scanState) {
      setReceiptData({ restaurant: scanState.restaurant, order: result.order });
    }
    await loadState();
  }

  async function handleOpenSavedReceipt() {
    if (typeof window === 'undefined') return;
    const raw = window.localStorage.getItem(
      getLastReceiptStorageKey(slug, tableNumber),
    );
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as { orderId: string; sessionToken: string };
      const data = await fetchOrderReceipt(slug, parsed.orderId, parsed.sessionToken);
      setReceiptData(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Receipt unavailable');
    }
  }

  async function handleSubmitOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!scanState || scanState.state !== 'AVAILABLE') return;
    setSubmitError(null);

    const items = Object.entries(cart)
      .filter(([, qty]) => qty > 0)
      .map(([menuItemId, quantity]) => ({ menuItemId, quantity }));

    if (items.length === 0) {
      setSubmitError('Please add at least one item to your order.');
      return;
    }

    try {
      setSubmitting(true);
      if (paymentSource === 'CASH') {
        setRazorpaySheet(null);
        await finalizeOrder({ items });
        return;
      }

      // Online payment -> initiate Razorpay UPI order
      const rzp = await createRazorpayUpiOrder(slug, tableNumber, items);
      if (rzp.mode === 'LIVE' && rzp.keyId) {
        const loaded = await loadRazorpayScript();
        if (!loaded || !window.Razorpay) {
          throw new Error('Could not load Razorpay Checkout script');
        }

        const rzpInstance = new window.Razorpay({
          key: rzp.keyId,
          amount: rzp.amountPaise,
          currency: rzp.currency,
          name: rzp.restaurantName,
          description: `Table #${tableNumber} • ${upiApp}`,
          order_id: rzp.razorpayOrderId,
          prefill: {
            name: customerName.trim(),
            contact: customerMobile.trim(),
          },
          config: {
            display: {
              blocks: {
                upi: {
                  name: 'Pay via UPI',
                  instruments: [{ method: 'upi' }],
                },
              },
              sequence: ['block.upi'],
              preferences: { show_default_blocks: true },
            },
          },
          handler: (response: {
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }) => {
            void finalizeOrder({
              items,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            });
          },
        });
        rzpInstance.open();
        return;
      }

      // Show Owner UPI QR + launch selected UPI app directly using the QR barcode payload
      setUpiSheetError(null);
      setRazorpaySheet({ rzp, items });

      if (
        typeof window !== 'undefined' &&
        rzp.upiIntentUrl &&
        /Android|iPhone|iPad/i.test(window.navigator.userAgent)
      ) {
        window.location.href = applyUpiAppScheme(rzp.upiIntentUrl, upiApp, upiApp === 'UPI');
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to place order');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl items-center justify-center p-6">
        <div className="rounded-2xl border border-stone-200 bg-white px-6 py-8 text-center shadow-sm">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-stone-200 border-t-amber-600" />
          <p className="mt-3 text-sm font-medium text-stone-600">
            Loading Table #{tableNumber} menu...
          </p>
        </div>
      </main>
    );
  }

  if (error || !scanState) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl items-center justify-center p-6">
        <div className="w-full rounded-2xl border border-red-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-lg font-bold text-red-700">Unable to Open QR Page</h1>
          <p className="mt-2 text-sm text-stone-600">{error || 'Not found'}</p>
          <button
            onClick={() => void loadState()}
            className="mt-4 rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
          >
            Try Again
          </button>
        </div>
      </main>
    );
  }

  const { restaurant } = scanState;

  return (
    <main className="mx-auto min-h-screen max-w-2xl px-4 pb-28 pt-5">
      {/* Branded Fresh Website Header */}
      <header
        className="mb-5 rounded-3xl p-6 text-white shadow-lg"
        style={{
          background: `linear-gradient(135deg, ${restaurant.primaryColor}, ${restaurant.accentColor})`,
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20 text-lg font-black tracking-tight backdrop-blur">
              {restaurant.logoText}
            </div>
            <div>
              <h1 className="text-xl font-extrabold tracking-tight">
                {restaurant.name}
              </h1>
              <p className="text-xs text-white/85">{restaurant.tagline}</p>
            </div>
          </div>
          <span className="rounded-full bg-black/25 px-3 py-1.5 text-xs font-bold backdrop-blur">
            Table #{tableNumber}
          </span>
        </div>
        {restaurant.address && (
          <p className="mt-3 text-xs text-white/80">{restaurant.address}</p>
        )}
      </header>

      {/* State 1: RESERVED for any other device */}
      {scanState.state === 'RESERVED' && (
        <section className="rounded-3xl border border-amber-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-800">
            <Lock className="h-7 w-7" />
          </div>
          <h2 className="mt-4 text-xl font-extrabold text-stone-900">
            Table #{tableNumber} is Currently Reserved
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-stone-600">
            {scanState.message}
          </p>
          <p className="mt-4 rounded-xl bg-stone-50 p-3 text-xs text-stone-500">
            Already dining at this table? Re-open this QR code from the original phone
            used to place the order to see your live status.
          </p>
        </section>
      )}

      {/* State 2: ACTIVE_SESSION restored on the same customer device */}
      {scanState.state === 'ACTIVE_SESSION' && (
        <LiveOrderTracker
          restaurant={restaurant}
          order={scanState.order}
          streaks={scanState.streaks}
        />
      )}

      {/* State 3: AVAILABLE fresh menu & ordering */}
      {scanState.state === 'AVAILABLE' && (
        <>
          {hasSavedReceipt && (
            <button
              onClick={() => void handleOpenSavedReceipt()}
              className="mb-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-extrabold text-emerald-800 shadow-sm transition hover:bg-emerald-100"
            >
              <ReceiptText className="h-4 w-4" />
              View Last Paid Order Receipt
            </button>
          )}

          {/* Section Switcher: Menu vs Top Regular Customer Streak */}
          <div className="mb-4 grid grid-cols-2 gap-2 rounded-2xl bg-stone-200/70 p-1">
            <button
              onClick={() => setActiveTab('menu')}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition ${
                activeTab === 'menu'
                  ? 'bg-white text-stone-900 shadow-sm'
                  : 'text-stone-600'
              }`}
            >
              <UtensilsCrossed className="h-4 w-4" />
              Fresh Menu
            </button>
            <button
              onClick={() => setActiveTab('streaks')}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition ${
                activeTab === 'streaks'
                  ? 'bg-white text-stone-900 shadow-sm'
                  : 'text-stone-600'
              }`}
            >
              <Flame className="h-4 w-4 text-amber-600" />
              Top Regular Streak
            </button>
          </div>

          {activeTab === 'streaks' ? (
            <StreakLeaderboard
              streaks={scanState.streaks}
              accentColor={restaurant.accentColor}
            />
          ) : (
            <div className="space-y-4">
              {/* Category Pills */}
              <div className="flex gap-2 overflow-x-auto pb-1">
                <button
                  onClick={() => setSelectedCategory('ALL')}
                  className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-bold transition ${
                    selectedCategory === 'ALL'
                      ? 'bg-stone-900 text-white'
                      : 'border border-stone-200 bg-white text-stone-600'
                  }`}
                >
                  All Items
                </button>
                {scanState.categories.map((cat) => (
                  <button
                    key={cat.id}
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-bold transition ${
                      selectedCategory === cat.id
                        ? 'bg-stone-900 text-white'
                        : 'border border-stone-200 bg-white text-stone-600'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>

              {/* Menu Items List */}
              <div className="space-y-3">
                {scanState.items
                  .filter(
                    (item) =>
                      selectedCategory === 'ALL' ||
                      item.categoryId === selectedCategory,
                  )
                  .map((item) => {
                    const qty = cart[item.id] ?? 0;
                    return (
                      <div
                        key={item.id}
                        className={`flex items-center justify-between gap-4 rounded-2xl border bg-white p-4 shadow-sm ${
                          item.inStock
                            ? 'border-stone-200'
                            : 'border-stone-200/70 opacity-60'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-block h-3 w-3 rounded-sm border ${
                                item.isVeg
                                  ? 'border-emerald-600 bg-emerald-500'
                                  : 'border-red-600 bg-red-500'
                              }`}
                            />
                            <h3 className="truncate text-base font-bold text-stone-900">
                              {item.name}
                            </h3>
                          </div>
                          {item.description && (
                            <p className="mt-1 text-xs text-stone-500">
                              {item.description}
                            </p>
                          )}
                          <p className="mt-2 text-sm font-extrabold text-stone-900">
                            {formatCurrency(item.price, restaurant.currencySymbol)}
                          </p>
                        </div>

                        <div>
                          {!item.inStock ? (
                            <span className="rounded-lg bg-stone-100 px-3 py-1.5 text-xs font-semibold text-stone-500">
                              Out of stock
                            </span>
                          ) : qty === 0 ? (
                            <button
                              onClick={() => updateQty(item.id, 1)}
                              className="rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:opacity-90"
                              style={{ backgroundColor: restaurant.primaryColor }}
                            >
                              + Add
                            </button>
                          ) : (
                            <div className="flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-2 py-1">
                              <button
                                onClick={() => updateQty(item.id, -1)}
                                className="rounded-lg p-1 text-stone-700 hover:bg-white"
                                aria-label="Decrease quantity"
                              >
                                <Minus className="h-4 w-4" />
                              </button>
                              <span className="w-5 text-center text-sm font-bold">
                                {qty}
                              </span>
                              <button
                                onClick={() => updateQty(item.id, 1)}
                                className="rounded-lg p-1 text-stone-700 hover:bg-white"
                                aria-label="Increase quantity"
                              >
                                <Plus className="h-4 w-4" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* Floating Cart Footer */}
          {cartSummary.count > 0 && (
            <div className="fixed inset-x-0 bottom-4 z-30 mx-auto max-w-2xl px-4">
              <button
                onClick={() => setCheckoutOpen(true)}
                className="flex w-full items-center justify-between rounded-2xl px-5 py-4 text-white shadow-xl transition hover:opacity-95"
                style={{ backgroundColor: restaurant.primaryColor }}
              >
                <div className="flex items-center gap-3">
                  <ShoppingBag className="h-5 w-5" />
                  <span className="text-sm font-bold">
                    {cartSummary.count} item{cartSummary.count > 1 ? 's' : ''} • Table #
                    {tableNumber}
                  </span>
                </div>
                <span className="text-base font-extrabold">
                  {formatCurrency(cartSummary.total, restaurant.currencySymbol)} → Order
                </span>
              </button>
            </div>
          )}

          {/* Guest Details + Cash/Online Checkout Modal (No Login Required) */}
          {checkoutOpen && (
            <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
              <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl">
                <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                  <div>
                    <h2 className="text-lg font-extrabold text-stone-900">
                      Confirm Table #{tableNumber} Order
                    </h2>
                    <p className="text-xs text-stone-500">
                      No login needed — just share quick guest & payment details
                    </p>
                  </div>
                  <button
                    onClick={() => setCheckoutOpen(false)}
                    className="rounded-lg bg-stone-100 px-3 py-1 text-xs font-bold text-stone-600"
                  >
                    Close
                  </button>
                </div>

                <form onSubmit={handleSubmitOrder} className="mt-4 space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-stone-700">
                        Your Name *
                      </label>
                      <input
                        required
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="e.g. Rahul Sharma"
                        className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-stone-900 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-stone-700">
                        Mobile Number *
                      </label>
                      <input
                        required
                        type="tel"
                        value={customerMobile}
                        onChange={(e) => setCustomerMobile(e.target.value)}
                        placeholder="e.g. 9876543210"
                        className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm focus:border-stone-900 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Party Size: Adults + Children */}
                  <div className="rounded-2xl border border-stone-200 bg-stone-50 p-3.5">
                    <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-stone-700">
                      <Users className="h-4 w-4" />
                      How many persons at Table #{tableNumber}?
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-xs text-stone-600">
                          Adults *
                        </label>
                        <input
                          required
                          type="number"
                          min={1}
                          max={50}
                          value={adultsCount}
                          onChange={(e) =>
                            setAdultsCount(Math.max(1, Number(e.target.value) || 1))
                          }
                          className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-stone-600">
                          Children
                        </label>
                        <input
                          required
                          type="number"
                          min={0}
                          max={50}
                          value={childrenCount}
                          onChange={(e) =>
                            setChildrenCount(Math.max(0, Number(e.target.value) || 0))
                          }
                          className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Payment Choice: Cash vs Online */}
                  <div>
                    <label className="mb-2 block text-xs font-bold text-stone-700">
                      Payment Source *
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentSource('CASH');
                          setRazorpaySheet(null);
                        }}
                        className={`flex flex-col items-start rounded-2xl border-2 p-3.5 text-left transition ${
                          paymentSource === 'CASH'
                            ? 'border-amber-600 bg-amber-50'
                            : 'border-stone-200 bg-white'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between">
                          <Wallet className="h-5 w-5 text-amber-700" />
                          {paymentSource === 'CASH' && (
                            <Check className="h-4 w-4 text-amber-700" />
                          )}
                        </div>
                        <span className="mt-2 text-sm font-bold text-stone-900">
                          Cash
                        </span>
                        <span className="text-[11px] text-stone-500">
                          Notify owner &amp; pay cash at table
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPaymentSource('ONLINE')}
                        className={`flex flex-col items-start rounded-2xl border-2 p-3.5 text-left transition ${
                          paymentSource === 'ONLINE'
                            ? 'border-emerald-600 bg-emerald-50'
                            : 'border-stone-200 bg-white'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between">
                          <CreditCard className="h-5 w-5 text-emerald-700" />
                          {paymentSource === 'ONLINE' && (
                            <Check className="h-4 w-4 text-emerald-700" />
                          )}
                        </div>
                        <span className="mt-2 text-sm font-bold text-stone-900">
                          Online (UPI / QR)
                        </span>
                        <span className="text-[11px] text-stone-500">
                          Scan QR or open UPI app
                        </span>
                      </button>
                    </div>
                  </div>

                  {paymentSource === 'ONLINE' && (
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                      <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                        <Smartphone className="h-4 w-4" />
                        Select UPI App (QR &amp; Direct Pay)
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        {(['GPay', 'PhonePe', 'Paytm', 'UPI'] as const).map((app) => (
                          <button
                            key={app}
                            type="button"
                            onClick={() => setUpiApp(app)}
                            className={`rounded-xl border py-2 text-xs font-bold transition ${
                              upiApp === app
                                ? 'border-emerald-700 bg-emerald-700 text-white'
                                : 'border-emerald-200 bg-white text-emerald-900'
                            }`}
                          >
                            {app}
                          </button>
                        ))}
                      </div>
                      {restaurant.ownerUpiId && (
                        <p className="mt-2 text-[11px] text-emerald-800">
                          Settled to owner UPI: <strong>{restaurant.ownerUpiId}</strong>
                        </p>
                      )}
                    </div>
                  )}

                  {submitError && (
                    <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                      {submitError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-2xl py-3.5 text-sm font-extrabold text-white shadow-lg transition hover:opacity-95 disabled:opacity-50"
                    style={{ backgroundColor: restaurant.primaryColor }}
                  >
                    {submitting
                      ? paymentSource === 'CASH'
                        ? 'Sending Cash Order to Owner...'
                        : `Opening ${upiApp} QR...`
                      : paymentSource === 'CASH'
                        ? `Continue with Cash • ${formatCurrency(cartSummary.total, restaurant.currencySymbol)}`
                        : `Pay via ${upiApp} QR • ${formatCurrency(cartSummary.total, restaurant.currencySymbol)}`}
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* Real UPI App Payment Sheet (when Razorpay keys aren't configured in .env) */}
          {razorpaySheet && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
              <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
                <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                  <div>
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-900">
                      REAL UPI APP PAYMENT • {upiApp}
                    </span>
                    <h3 className="mt-1.5 text-lg font-extrabold text-stone-900">
                      Pay{' '}
                      {formatCurrency(
                        razorpaySheet.rzp.totalAmount,
                        restaurant.currencySymbol,
                      )}{' '}
                      via {upiApp}
                    </h3>
                  </div>
                </div>

                <div className="mt-4 space-y-2 rounded-2xl bg-stone-50 p-4 text-xs text-stone-700">
                  <div className="flex justify-between">
                    <span>Pay To</span>
                    <strong>{razorpaySheet.rzp.restaurantName}</strong>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span>Owner UPI ID</span>
                    <div className="flex items-center gap-2">
                      <strong>
                        {razorpaySheet.rzp.ownerUpiId || 'Not configured yet'}
                      </strong>
                      {razorpaySheet.rzp.ownerUpiId && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(
                                razorpaySheet.rzp.ownerUpiId || '',
                              );
                              setCopiedUpi(true);
                              setTimeout(() => setCopiedUpi(false), 2000);
                            } catch {
                              // Clipboard blocked on non-HTTPS LAN URLs; user can copy from field below
                            }
                          }}
                          className="rounded-lg border border-stone-300 bg-white px-2 py-0.5 text-[11px] font-bold text-stone-700"
                        >
                          {copiedUpi ? 'Copied!' : 'Copy'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {razorpaySheet.rzp.ownerUpiId || razorpaySheet.rzp.upiQrDataUrl ? (
                  <div className="mt-4 space-y-3">
                    {razorpaySheet.rzp.upiQrDataUrl && (
                      <div className="flex flex-col items-center rounded-2xl border border-stone-200 bg-stone-50 p-4 text-center">
                        <img
                          ref={qrImgRef}
                          src={razorpaySheet.rzp.upiQrDataUrl}
                          alt="Scan Owner UPI QR to pay"
                          className="h-44 w-44 rounded-xl border border-stone-200 bg-white object-contain p-1.5"
                        />
                        <p className="mt-2 text-xs font-bold text-stone-900">
                          Scan Owner UPI QR &amp; Pay{' '}
                          {formatCurrency(
                            razorpaySheet.rzp.totalAmount,
                            restaurant.currencySymbol,
                          )}
                        </p>
                        <p className="mt-0.5 text-[11px] text-stone-500">
                          Total amount is embedded in this QR. Scan directly or tap your UPI app below to pay.
                        </p>
                      </div>
                    )}

                    {(razorpaySheet.rzp.upiIntentUrl ||
                      razorpaySheet.rzp.ownerUpiId ||
                      razorpaySheet.rzp.upiQrDataUrl) && (
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            const scannedQrUri = await readUpiQrPayloadFromImage(
                              qrImgRef.current,
                              razorpaySheet.rzp.totalAmount,
                            );
                            const payloadUri =
                              scannedQrUri ||
                              razorpaySheet.rzp.upiIntentUrl ||
                              (razorpaySheet.rzp.ownerUpiId
                                ? buildUpiIntentUrl({
                                    ownerUpiId: razorpaySheet.rzp.ownerUpiId,
                                    restaurantName: razorpaySheet.rzp.restaurantName,
                                    amount: razorpaySheet.rzp.totalAmount,
                                    tableNumber,
                                    upiApp,
                                  })
                                : null);
                            if (!payloadUri) {
                              setUpiSheetError(
                                'Could not read UPI ID from this QR. Please scan the QR directly with your UPI app.',
                              );
                              return;
                            }
                            window.location.href = applyUpiAppScheme(
                              payloadUri,
                              upiApp,
                              upiApp === 'UPI',
                            );
                          }}
                          className="flex items-center justify-center rounded-2xl bg-blue-600 px-3 py-3 text-center text-xs font-extrabold text-white shadow"
                        >
                          Open {upiApp} App
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const scannedQrUri = await readUpiQrPayloadFromImage(
                              qrImgRef.current,
                              razorpaySheet.rzp.totalAmount,
                            );
                            const payloadUri =
                              scannedQrUri ||
                              razorpaySheet.rzp.upiIntentUrl ||
                              (razorpaySheet.rzp.ownerUpiId
                                ? buildUpiIntentUrl({
                                    ownerUpiId: razorpaySheet.rzp.ownerUpiId,
                                    restaurantName: razorpaySheet.rzp.restaurantName,
                                    amount: razorpaySheet.rzp.totalAmount,
                                    tableNumber,
                                    upiApp,
                                    generic: true,
                                  })
                                : null);
                            if (!payloadUri) {
                              setUpiSheetError(
                                'Could not read UPI ID from this QR. Please scan the QR directly with your UPI app.',
                              );
                              return;
                            }
                            window.location.href = applyUpiAppScheme(
                              payloadUri,
                              upiApp,
                              true,
                            );
                          }}
                          className="flex items-center justify-center rounded-2xl border border-blue-600 bg-blue-50 px-3 py-3 text-center text-xs font-extrabold text-blue-800"
                        >
                          Any UPI App
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-900">
                    The restaurant owner hasn&apos;t added a UPI ID or UPI QR yet. Ask
                    the owner to add it in the Owner App under <strong>UPI &amp; QR</strong>.
                  </p>
                )}

                {upiSheetError && (
                  <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                    {upiSheetError}
                  </p>
                )}

                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setRazorpaySheet(null)}
                    className="flex-1 rounded-2xl border border-stone-300 py-3 text-xs font-bold text-stone-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={
                      submitting ||
                      (!razorpaySheet.rzp.ownerUpiId &&
                        !razorpaySheet.rzp.upiQrDataUrl)
                    }
                    onClick={async () => {
                      setUpiSheetError(null);
                      setSubmitting(true);
                      try {
                        await finalizeOrder({
                          items: razorpaySheet.items,
                        });
                      } catch (err) {
                        setUpiSheetError(
                          err instanceof Error ? err.message : 'Payment confirmation failed',
                        );
                      } finally {
                        setSubmitting(false);
                      }
                    }}
                    className="flex-1 rounded-2xl bg-emerald-600 py-3 text-xs font-extrabold text-white shadow disabled:opacity-50"
                  >
                    {submitting ? 'Confirming...' : 'Confirm Payment & Receipt'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {receiptData && (
        <OrderReceiptModal
          restaurant={receiptData.restaurant}
          order={receiptData.order}
          onClose={() => setReceiptData(null)}
        />
      )}
    </main>
  );
}
