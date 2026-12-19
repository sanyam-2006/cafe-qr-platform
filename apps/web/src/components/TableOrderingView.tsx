'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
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
  ShoppingBag,
  Users,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import { io } from 'socket.io-client';
import {
  getApiBaseUrl,
  getSessionStorageKey,
  placeCustomerOrder,
  scanTableQr,
} from '@/lib/api';
import { LiveOrderTracker } from './LiveOrderTracker';
import { StreakLeaderboard } from './StreakLeaderboard';

interface TableOrderingViewProps {
  slug: string;
  tableNumber: number;
}

export function TableOrderingView({ slug, tableNumber }: TableOrderingViewProps) {
  const [scanState, setScanState] = useState<TableScanState | null>(null);
  const [loading, setLoading] = useState(true);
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
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const storageKey = getSessionStorageKey(slug, tableNumber);
      const savedSession =
        typeof window !== 'undefined' ? window.localStorage.getItem(storageKey) : null;
      const result = await scanTableQr(slug, tableNumber, savedSession);
      if (result.state === 'AVAILABLE' && savedSession && typeof window !== 'undefined') {
        window.localStorage.removeItem(storageKey);
      }
      setScanState(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load menu');
    } finally {
      setLoading(false);
    }
  }, [slug, tableNumber]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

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
      const result = await placeCustomerOrder(slug, tableNumber, {
        customerName: customerName.trim(),
        customerMobile: customerMobile.trim(),
        adultsCount,
        childrenCount,
        paymentSource,
        items,
      });

      if (typeof window !== 'undefined') {
        window.localStorage.setItem(
          getSessionStorageKey(slug, tableNumber),
          result.sessionToken,
        );
      }

      setCheckoutOpen(false);
      setCart({});
      await loadState();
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
                        onClick={() => setPaymentSource('CASH')}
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
                          Pay cash at table/counter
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
                          Online (UPI / Card)
                        </span>
                        <span className="text-[11px] text-stone-500">
                          Instant digital payment
                        </span>
                      </button>
                    </div>
                  </div>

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
                      ? 'Sending Order...'
                      : paymentSource === 'CASH'
                        ? `Continue with Cash • ${formatCurrency(cartSummary.total, restaurant.currencySymbol)}`
                        : `Pay Online & Place Order • ${formatCurrency(cartSummary.total, restaurant.currencySymbol)}`}
                  </button>
                </form>
              </div>
            </div>
          )}
        </>
      )}
    </main>
  );
}
