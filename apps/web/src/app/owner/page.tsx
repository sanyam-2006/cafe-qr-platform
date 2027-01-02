'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  formatCurrency,
  getOrderInvoiceNumber,
  SOCKET_EVENTS,
  type AnalyticsPeriod,
  type AnalyticsSummaryDTO,
  type CustomerStreakDTO,
  type DiningTableDTO,
  type MenuCategoryDTO,
  type MenuItemDTO,
  type OrderDTO,
  type RestaurantBranding,
  type RestaurantFeedbackSummaryDTO,
} from '@cafe-qr/shared';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  Calendar,
  Camera,
  Clock,
  CreditCard,
  Download,
  FileSpreadsheet,
  Flame,
  Image as ImageIcon,
  LogOut,
  MapPin,
  Monitor,
  Plus,
  Printer,
  QrCode,
  ReceiptText,
  Star,
  Trash2,
  Unlock,
  Users,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { OrderReceiptModal } from '@/components/OrderReceiptModal';
import { RestaurantCharts } from '@/components/RestaurantCharts';
import { StreakLeaderboard } from '@/components/StreakLeaderboard';
import { getApiBaseUrl } from '@/lib/api';
import {
  loginOwnerWeb,
  OWNER_SESSION_STORAGE_KEY,
  ownerWebApi,
  triggerPcOrderAlert,
  type DateFilterParams,
  type OwnerSession,
} from '@/lib/ownerApi';

type Tab = 'orders' | 'tables' | 'menu' | 'analytics' | 'streaks' | 'feedback';
type OrderView = 'current' | 'completed' | 'all';

function lastMonthAnchor(): string {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

function lastYearAnchor(): string {
  return `${new Date().getFullYear() - 1}-01-01`;
}

interface OwnerNotificationItem {
  id: string;
  order: OrderDTO;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
}

function isoDateOffset(daysOffset = 0): string {
  const d = new Date(Date.now() + daysOffset * 86_400_000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatOrderDateTimeIST(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

async function compressImageFile(file: File, maxDim = 600): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image file.'));
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => reject(new Error('Selected file is not a valid image.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export default function OwnerPortalPage() {
  const [session, setSession] = useState<OwnerSession | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // Login state
  const [restaurantCode, setRestaurantCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  // Workspace data
  const [tab, setTab] = useState<Tab>('orders');
  const [orderView, setOrderView] = useState<OrderView>('current');
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [tables, setTables] = useState<DiningTableDTO[]>([]);
  const [categories, setCategories] = useState<MenuCategoryDTO[]>([]);
  const [items, setItems] = useState<MenuItemDTO[]>([]);
  const [period, setPeriod] = useState<AnalyticsPeriod>('daily');
  const [orderDate, setOrderDate] = useState('');
  const [analyticsDateFilter, setAnalyticsDateFilter] = useState<DateFilterParams>({});
  const [analytics, setAnalytics] = useState<AnalyticsSummaryDTO | null>(null);
  const [streaks, setStreaks] = useState<CustomerStreakDTO[]>([]);
  const [feedbackSummary, setFeedbackSummary] =
    useState<RestaurantFeedbackSummaryDTO | null>(null);
  const [customEta, setCustomEta] = useState<Record<string, string>>({});

  // Menu form + category filter
  const [catName, setCatName] = useState('');
  const [newItemCatId, setNewItemCatId] = useState('');
  const [itemName, setItemName] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemImageUrl, setItemImageUrl] = useState<string>('');
  const [isVeg, setIsVeg] = useState(true);
  const [menuFilterCatId, setMenuFilterCatId] = useState<string>('ALL');
  const [dpUploading, setDpUploading] = useState(false);

  // Notifications & Modals
  const [notifications, setNotifications] = useState<OwnerNotificationItem[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [popupOrder, setPopupOrder] = useState<OrderDTO | null>(null);
  const [liveToast, setLiveToast] = useState<{
    message: string;
    tableNumber?: number;
    orderId?: string;
  } | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<OrderDTO | null>(null);
  const [accountPausedMsg, setAccountPausedMsg] = useState<string | null>(null);

  // UPI & QR settings
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [upiInput, setUpiInput] = useState('');
  const [upiQrUrlInput, setUpiQrUrlInput] = useState('');
  const [upiQrPreviewSrc, setUpiQrPreviewSrc] = useState('');
  const [payoutSavedMsg, setPayoutSavedMsg] = useState<string | null>(null);

  // 30m Location Geofence security settings
  const [locationOpen, setLocationOpen] = useState(false);
  const [locationDetecting, setLocationDetecting] = useState(false);
  const [detectedAddress, setDetectedAddress] = useState<string | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [locationSavedMsg, setLocationSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const raw = window.localStorage.getItem(OWNER_SESSION_STORAGE_KEY);
    if (raw) {
      try {
        setSession(JSON.parse(raw) as OwnerSession);
      } catch {
        window.localStorage.removeItem(OWNER_SESSION_STORAGE_KEY);
      }
    }
    setHydrated(true);
  }, []);

  const persistSession = useCallback((next: OwnerSession | null) => {
    setSession(next);
    if (typeof window === 'undefined') return;
    if (next) {
      window.localStorage.setItem(OWNER_SESSION_STORAGE_KEY, JSON.stringify(next));
    } else {
      window.localStorage.removeItem(OWNER_SESSION_STORAGE_KEY);
    }
  }, []);

  const refreshAll = useCallback(
    async (
      token: string,
      p: AnalyticsPeriod,
      oDate: string,
      aFilter: DateFilterParams,
    ) => {
      const [o, t, m, a, s, fb] = await Promise.all([
        ownerWebApi.getOrders(token, oDate ? { date: oDate } : undefined),
        ownerWebApi.getTables(token),
        ownerWebApi.getMenu(token),
        ownerWebApi.getAnalytics(token, p, aFilter),
        ownerWebApi.getStreaks(token),
        ownerWebApi.getFeedback(token),
      ]);
      setOrders(o.orders);
      setTables(t.tables);
      setCategories(m.categories);
      setItems(m.items);
      setAnalytics(a);
      setStreaks(s.streaks);
      setFeedbackSummary(fb);

      const availableTableNums = new Set(
        t.tables.filter((tb) => tb.status === 'AVAILABLE').map((tb) => tb.tableNumber),
      );
      if (availableTableNums.size > 0) {
        setNotifications((prev) =>
          prev.filter((n) => !availableTableNums.has(n.order.tableNumber)),
        );
        setLiveToast((prev) =>
          prev?.tableNumber != null && availableTableNums.has(prev.tableNumber)
            ? null
            : prev,
        );
      }
    },
    [],
  );

  const clearTableNotifications = useCallback((tableNum: number) => {
    setNotifications((prev) => prev.filter((n) => n.order.tableNumber !== tableNum));
    setLiveToast((prev) => (prev?.tableNumber === tableNum ? null : prev));
    setPopupOrder((prev) => (prev?.tableNumber === tableNum ? null : prev));
  }, []);

  useEffect(() => {
    if (!session) return;
    void refreshAll(session.token, period, orderDate, analyticsDateFilter)
      .then(() => {
        setAccountPausedMsg(null);
      })
      .catch((err) => {
        if (err instanceof Error && err.message.toLowerCase().includes('paused')) {
          setAccountPausedMsg(err.message);
        }
      });
  }, [session, period, orderDate, analyticsDateFilter, refreshAll]);

  useEffect(() => {
    if (!session) return;
    const socket = io(getApiBaseUrl(), { transports: ['websocket', 'polling'] });

    socket.on('connect', () => {
      socket.emit(SOCKET_EVENTS.JOIN_RESTAURANT, session.restaurant.id);
    });

    socket.on(SOCKET_EVENTS.ORDER_CREATED, (order: OrderDTO) => {
      setOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]);
      const payText =
        order.paymentSource === 'CASH'
          ? 'CASH AT TABLE'
          : order.paymentStatus === 'PAID'
            ? `${order.paymentMethodDetail || 'ONLINE'} • PAID`
            : `${order.paymentMethodDetail || 'UPI QR'} • VERIFY PAYMENT`;
      const title = `New Order • Table #${order.tableNumber}`;
      const body = `${order.customerName} (${order.adultsCount}A/${order.childrenCount}C) • ${payText} • ${formatCurrency(order.totalAmount, session.restaurant.currencySymbol)}`;

      setLiveToast({
        message: `${title} — ${body}`,
        tableNumber: order.tableNumber,
        orderId: order.id,
      });
      setPopupOrder(order);
      setNotifications((prev) => [
        {
          id: `${order.id}-${Date.now()}`,
          order,
          title,
          body,
          createdAt: new Date().toLocaleTimeString(),
          read: false,
        },
        ...prev.slice(0, 29),
      ]);
      triggerPcOrderAlert(title, body);
      void ownerWebApi
        .getAnalytics(session.token, period, analyticsDateFilter)
        .then(setAnalytics);
    });

    socket.on(SOCKET_EVENTS.ORDER_UPDATED, (updated: OrderDTO) => {
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      if (updated.orderStatus === 'COMPLETED' || updated.orderStatus === 'CANCELLED') {
        setNotifications((prev) => prev.filter((n) => n.order.id !== updated.id));
        setLiveToast((prev) => (prev?.orderId === updated.id ? null : prev));
      }
      void ownerWebApi
        .getAnalytics(session.token, period, analyticsDateFilter)
        .then(setAnalytics);
      if (updated.feedbackSubmittedAt) {
        void ownerWebApi.getFeedback(session.token).then(setFeedbackSummary);
      }
    });

    socket.on(SOCKET_EVENTS.TABLE_UPDATED, (table: DiningTableDTO) => {
      setTables((prev) => prev.map((t) => (t.id === table.id ? table : t)));
      if (table.status === 'AVAILABLE') {
        clearTableNotifications(table.tableNumber);
      }
    });

    socket.on(SOCKET_EVENTS.MENU_UPDATED, () => {
      void ownerWebApi.getMenu(session.token).then((m) => {
        setCategories(m.categories);
        setItems(m.items);
      });
    });

    socket.on(SOCKET_EVENTS.STREAK_UPDATED, () => {
      void ownerWebApi
        .getStreaks(session.token)
        .then((s) => setStreaks(s.streaks));
    });

    socket.on(
      SOCKET_EVENTS.RESTAURANT_STATUS_UPDATED,
      (payload: { restaurantId: string; isPaused: boolean }) => {
        if (payload.isPaused) {
          setAccountPausedMsg(
            'Your restaurant system is currently paused due to pending payment. Please contact the platform admin to resume.',
          );
        } else {
          setAccountPausedMsg(null);
          void refreshAll(session.token, period, orderDate, analyticsDateFilter);
        }
      },
    );

    return () => {
      socket.disconnect();
    };
  }, [session, period, orderDate, analyticsDateFilter, refreshAll, clearTableNotifications]);

  const filteredOrders = useMemo(() => {
    const filtered = orders.filter((o) => {
      const isActive =
        o.orderStatus !== 'COMPLETED' && o.orderStatus !== 'CANCELLED';
      if (orderView === 'current') return isActive;
      if (orderView === 'completed') return !isActive;
      return true;
    });
    return [...filtered].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [orders, orderView]);

  const currentOrderCount = useMemo(
    () =>
      orders.filter(
        (o) => o.orderStatus !== 'COMPLETED' && o.orderStatus !== 'CANCELLED',
      ).length,
    [orders],
  );

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    try {
      const nextSession = await loginOwnerWeb({
        restaurantCode: restaurantCode.trim().toUpperCase(),
        email: email.trim().toLowerCase(),
        password,
      });
      persistSession(nextSession);
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
        void Notification.requestPermission();
      }
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setLoggingIn(false);
    }
  }

  if (!hydrated) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-stone-100 p-6">
        <p className="text-sm font-semibold text-stone-500">Loading Owner Portal...</p>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-stone-900 p-6">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-md rounded-3xl bg-white p-7 shadow-2xl"
        >
          <Link
            href="/"
            className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-stone-500 hover:text-stone-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Platform Home
          </Link>

          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-900 text-white">
              <Monitor className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-stone-900">
                Owner PC / Web Portal
              </h1>
              <p className="text-xs text-stone-500">
                Manage orders, QR tables, menu &amp; charts from any computer
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-3">
            <div>
              <label className="mb-1 block text-xs font-bold text-stone-700">
                User ID (Restaurant ID) *
              </label>
              <input
                required
                value={restaurantCode}
                onChange={(e) => setRestaurantCode(e.target.value.toUpperCase())}
                placeholder="e.g. RST-1001"
                className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm font-semibold"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-stone-700">
                Gmail / Email ID *
              </label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@cafe.com"
                className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-stone-700">
                Password *
              </label>
              <input
                required
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm"
              />
            </div>
          </div>

          {loginError && (
            <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
              {loginError}
            </p>
          )}

          <button
            type="submit"
            disabled={loggingIn}
            className="mt-5 w-full rounded-xl bg-stone-900 py-3 text-sm font-extrabold text-white transition hover:bg-stone-800 disabled:opacity-50"
          >
            {loggingIn ? 'Connecting...' : 'Sign In to PC Dashboard'}
          </button>

          <p className="mt-4 text-center text-[11px] text-stone-500">
            Tip: In Chrome or Edge, click the <strong>Install App</strong> icon in the address
            bar to pin this as a Windows Desktop icon.
          </p>
        </form>
      </main>
    );
  }

  const { restaurant, token } = session;

  if (accountPausedMsg) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-stone-900 p-6">
        <div className="w-full max-w-md rounded-3xl bg-white p-7 text-center shadow-2xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-100 text-red-700">
            <X className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-xl font-extrabold text-stone-900">
            {restaurant.name} — System Paused
          </h1>
          <p className="mt-2 text-sm text-stone-600">{accountPausedMsg}</p>
          <p className="mt-3 rounded-xl bg-stone-50 p-3 text-xs text-stone-500">
            All your menus, tables, orders, and analytics data remain safely saved and
            will resume immediately once payment is cleared.
          </p>
          <div className="mt-5 flex gap-2">
            <button
              type="button"
              onClick={() => {
                void refreshAll(token, period, orderDate, analyticsDateFilter)
                  .then(() => setAccountPausedMsg(null))
                  .catch((err) => {
                    if (err instanceof Error) setAccountPausedMsg(err.message);
                  });
              }}
              className="flex-1 rounded-xl bg-stone-900 py-2.5 text-xs font-extrabold text-white"
            >
              Check Status Again
            </button>
            <button
              type="button"
              onClick={() => {
                setAccountPausedMsg(null);
                persistSession(null);
              }}
              className="flex-1 rounded-xl border border-stone-300 py-2.5 text-xs font-bold text-stone-700"
            >
              Switch Café
            </button>
          </div>
        </div>
      </main>
    );
  }

  const webOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://cafe-qr-web.onrender.com';

  return (
    <div className="min-h-screen bg-stone-100">
      <header
        className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 text-white shadow"
        style={{ backgroundColor: restaurant.primaryColor }}
      >
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <label
              className="group relative flex h-12 w-12 cursor-pointer items-center justify-center overflow-hidden rounded-xl bg-white/20 text-sm font-black shadow-sm ring-1 ring-white/30"
              title="Click to upload Café DP from your device"
            >
              {restaurant.logoImageUrl ? (
                <img
                  src={restaurant.logoImageUrl}
                  alt={restaurant.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                restaurant.logoText
              )}
              <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
                <Camera className="h-4 w-4 text-white" />
              </span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={dpUploading}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setDpUploading(true);
                  try {
                    const dataUrl = await compressImageFile(file, 256);
                    const res = await ownerWebApi.updateBranding(token, {
                      logoImageUrl: dataUrl,
                    });
                    persistSession({ ...session, restaurant: res.restaurant });
                    setLiveToast({
                      message: 'Café DP updated across website & customer QR menu!',
                    });
                    setTimeout(() => setLiveToast(null), 4000);
                  } catch (err) {
                    setLiveToast({
                      message: err instanceof Error ? err.message : 'Failed to upload DP.',
                    });
                  } finally {
                    setDpUploading(false);
                  }
                }}
              />
            </label>
            <div className="flex flex-col gap-0.5">
              <strong className="text-base leading-tight">{restaurant.name}</strong>
              <div className="flex flex-wrap items-center gap-2 text-xs opacity-90">
                <span>
                  PC Owner Portal • ID: {restaurant.restaurantCode} • {session.ownerName}
                </span>
                {restaurant.logoImageUrl && (
                  <button
                    type="button"
                    disabled={dpUploading}
                    onClick={async () => {
                      setDpUploading(true);
                      try {
                        const res = await ownerWebApi.updateBranding(token, {
                          logoImageUrl: null,
                        });
                        persistSession({ ...session, restaurant: res.restaurant });
                        setLiveToast({
                          message: 'Café DP removed (reverted to initials).',
                        });
                        setTimeout(() => setLiveToast(null), 3000);
                      } finally {
                        setDpUploading(false);
                      }
                    }}
                    className="rounded bg-black/25 px-1.5 py-0.5 text-[10px] font-bold hover:bg-black/40"
                  >
                    Remove DP
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setNotifOpen((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/30 bg-white/10 px-3 py-1.5 text-xs font-bold"
          >
            <Bell className="h-3.5 w-3.5" />
            Notifications
            {notifications.some((n) => !n.read) && (
              <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-stone-950">
                {notifications.filter((n) => !n.read).length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              const savedQr = restaurant.ownerUpiQrUrl || '';
              setUpiInput(restaurant.ownerUpiId || '');
              setUpiQrUrlInput(savedQr);
              setUpiQrPreviewSrc(
                savedQr.startsWith('upi://pay')
                  ? `${getApiBaseUrl()}/api/public/restaurants/${encodeURIComponent(
                      restaurant.slug,
                    )}/upi-qr.png?t=${Date.now()}`
                  : savedQr,
              );
              setPayoutSavedMsg(null);
              setPayoutOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/30 px-3 py-1.5 text-xs font-bold"
          >
            <Wallet className="h-3.5 w-3.5" /> UPI &amp; QR
          </button>

          <button
            type="button"
            onClick={() => {
              setDetectedAddress(null);
              setLocationError(null);
              setLocationSavedMsg(null);
              setLocationOpen(true);
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold ${
              restaurant.latitude != null && restaurant.longitude != null
                ? 'border-emerald-300 bg-emerald-500/20 text-white'
                : 'border-white/30 text-white'
            }`}
          >
            <MapPin className="h-3.5 w-3.5" />
            {restaurant.latitude != null && restaurant.longitude != null
              ? `${restaurant.geofenceRadiusMeters ?? 30}m Lock ON`
              : 'Location Lock'}
          </button>

          <button
            type="button"
            onClick={() => persistSession(null)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/30 px-3 py-1.5 text-xs font-bold"
          >
            <LogOut className="h-3.5 w-3.5" /> Switch Café
          </button>
        </div>
      </header>

      {/* Notification Center Dropdown */}
      {notifOpen && (
        <div className="fixed right-5 top-16 z-40 max-h-[70vh] w-96 max-w-[92vw] overflow-y-auto rounded-2xl border border-stone-200 bg-white p-4 shadow-2xl">
          <div className="mb-2 flex items-center justify-between">
            <strong className="text-sm text-stone-900">Notification Center</strong>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
                }
                className="rounded-lg border border-stone-200 px-2 py-1 text-[11px] font-bold"
              >
                Mark Read
              </button>
              <button
                type="button"
                onClick={() => setNotifications([])}
                className="rounded-lg border border-stone-200 px-2 py-1 text-[11px] font-bold"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => setNotifOpen(false)}
                className="rounded-lg border border-stone-200 p-1"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          {notifications.length === 0 ? (
            <p className="text-xs text-stone-500">No alerts yet. Live orders appear here.</p>
          ) : (
            <div className="space-y-2">
              {notifications.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    setNotifications((prev) =>
                      prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)),
                    );
                    setTab('orders');
                    setOrderView('current');
                    setPopupOrder(n.order);
                    setNotifOpen(false);
                  }}
                  className={`w-full rounded-xl border p-2.5 text-left ${
                    n.read
                      ? 'border-stone-200 bg-stone-50'
                      : 'border-amber-300 bg-amber-50'
                  }`}
                >
                  <div className="flex justify-between text-xs font-extrabold text-stone-900">
                    <span>{n.title}</span>
                    <span className="font-normal text-stone-500">{n.createdAt}</span>
                  </div>
                  <p className="mt-1 text-xs text-stone-700">{n.body}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* UPI & QR Settings Modal */}
      {payoutOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <strong className="text-base text-stone-900">Owner UPI &amp; QR Code</strong>
              <button
                type="button"
                onClick={() => setPayoutOpen(false)}
                className="rounded-lg bg-stone-100 p-1.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-stone-500">
              For direct auto-filled amounts without GPay/Amazon Pay technical errors, upload a Business/Merchant QR (GPay Business, PhonePe Business, Paytm Business, BharatPe) or configure Razorpay keys. Personal UPI IDs work via static QR scan / manual amount entry.
            </p>
            <div className="mt-4 space-y-3">
              <input
                placeholder="Owner UPI ID (e.g. yourcafe@okbizaxis)"
                value={upiInput}
                onChange={(e) => setUpiInput(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm"
              />
              <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
                <p className="mb-1.5 text-xs font-bold text-stone-700">
                  Optional Owner UPI QR Image
                </p>
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const dataUrl = await new Promise<string>((resolve) => {
                      const reader = new FileReader();
                      reader.onload = () =>
                        resolve(typeof reader.result === 'string' ? reader.result : '');
                      reader.readAsDataURL(file);
                    });
                    if (!dataUrl) return;
                    setUpiQrPreviewSrc(dataUrl);

                    let resolvedPayload = dataUrl;
                    try {
                      const Detector = (
                        window as unknown as {
                          BarcodeDetector?: new (opts: { formats: string[] }) => {
                            detect: (src: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
                          };
                        }
                      ).BarcodeDetector;
                      if (Detector) {
                        const bitmap = await createImageBitmap(file);
                        const barcodes = await new Detector({ formats: ['qr_code'] }).detect(bitmap);
                        const raw = barcodes.find((b) =>
                          b.rawValue?.trim().toLowerCase().startsWith('upi://pay'),
                        )?.rawValue;
                        if (raw) {
                          resolvedPayload = raw.trim();
                          const qIdx = raw.indexOf('?');
                          const pa =
                            qIdx >= 0 ? new URLSearchParams(raw.slice(qIdx + 1)).get('pa') : null;
                          if (pa) setUpiInput(pa);
                        }
                      }
                    } catch {
                      // Fall back to uploaded QR image
                    }
                    setUpiQrUrlInput(resolvedPayload);
                  }}
                  className="text-xs text-stone-600"
                />
                {(upiQrPreviewSrc || upiQrUrlInput) && (
                  <div className="mt-2.5 flex items-center gap-3">
                    <img
                      src={upiQrPreviewSrc || upiQrUrlInput}
                      alt="Owner UPI QR"
                      className="h-20 w-20 rounded-lg border border-stone-200 bg-white object-contain p-1"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setUpiQrUrlInput('');
                        setUpiQrPreviewSrc('');
                      }}
                      className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-bold text-stone-700"
                    >
                      Remove QR
                    </button>
                  </div>
                )}
              </div>

              {payoutSavedMsg && (
                <p className="text-xs font-bold text-emerald-700">{payoutSavedMsg}</p>
              )}

              <button
                type="button"
                onClick={async () => {
                  const res = await ownerWebApi.updatePayoutSettings(token, {
                    ownerUpiId: upiInput.trim(),
                    ownerUpiQrUrl: upiQrUrlInput.trim(),
                  });
                  persistSession({ ...session, restaurant: res.restaurant });
                  setPayoutSavedMsg('UPI & QR details saved!');
                }}
                className="w-full rounded-xl py-2.5 text-sm font-extrabold text-white"
                style={{ backgroundColor: restaurant.primaryColor }}
              >
                Save UPI &amp; QR Details
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Incoming Order Popup */}
      {locationOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <strong className="text-base text-stone-900">
                Café Location Lock (Fake-Order Protection)
              </strong>
              <button
                type="button"
                onClick={() => setLocationOpen(false)}
                className="rounded-lg bg-stone-100 p-1.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-stone-500">
              Tap the location symbol next to <strong>Your Location</strong> to pin this café automatically via GPS (30m protection radius — customers do not need to enter anything).
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1.5 block text-xs font-bold text-stone-700">
                  Your Location
                </label>
                <div className="flex items-center gap-2 rounded-2xl border border-stone-300 bg-stone-50 p-2 pl-3.5">
                  <div className="min-w-0 flex-1">
                    {locationDetecting ? (
                      <p className="text-xs font-bold text-amber-700">
                        Detecting device GPS location...
                      </p>
                    ) : restaurant.latitude != null && restaurant.longitude != null ? (
                      <div>
                        <p className="truncate text-xs font-extrabold text-emerald-800">
                          {detectedAddress ||
                            `Live GPS Pinned (${restaurant.latitude.toFixed(5)}, ${restaurant.longitude.toFixed(5)})`}
                        </p>
                        <p className="text-[11px] font-semibold text-stone-500">
                          30m auto-protection ON •{' '}
                          <a
                            href={`https://www.google.com/maps?q=${restaurant.latitude},${restaurant.longitude}`}
                            target="_blank"
                            rel="noreferrer"
                            className="underline hover:text-stone-800"
                          >
                            View on Google Maps
                          </a>
                        </p>
                      </div>
                    ) : (
                      <p className="text-xs font-semibold text-stone-400">
                        Tap location icon to detect café GPS →
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={locationDetecting}
                    onClick={() => {
                      if (!navigator.geolocation) {
                        setLocationError('GPS is not supported on this browser.');
                        return;
                      }
                      setLocationDetecting(true);
                      setLocationError(null);
                      setLocationSavedMsg(null);

                      const handleSuccess = async (pos: GeolocationPosition) => {
                        const lat = Number(pos.coords.latitude.toFixed(6));
                        const lng = Number(pos.coords.longitude.toFixed(6));
                        try {
                          const res = await ownerWebApi.updateLocationSettings(token, {
                            latitude: lat,
                            longitude: lng,
                            geofenceRadiusMeters: 30,
                          });
                          persistSession({ ...session, restaurant: res.restaurant });
                          setLocationSavedMsg(
                            `Live GPS saved (±${Math.round(pos.coords.accuracy)}m accuracy, 30m lock ON)!`,
                          );
                          try {
                            const geoRes = await fetch(
                              `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
                            );
                            if (geoRes.ok) {
                              const geoData = (await geoRes.json()) as {
                                display_name?: string;
                              };
                              if (geoData.display_name) {
                                setDetectedAddress(geoData.display_name);
                              }
                            }
                          } catch {
                            // Coordinates are already saved even if reverse lookup is unavailable
                          }
                        } catch (err) {
                          setLocationError(
                            err instanceof Error
                              ? err.message
                              : 'Could not save detected GPS location.',
                          );
                        } finally {
                          setLocationDetecting(false);
                        }
                      };

                      const handleFailure = (err: GeolocationPositionError) => {
                        setLocationDetecting(false);
                        if (err.code === 1) {
                          setLocationError(
                            'Browser blocked Location access. Click the site icon in your address bar → Allow Location (and enable Location in Windows/Phone Settings), then tap the pin icon again.',
                          );
                        } else {
                          setLocationError(
                            'Could not read device GPS signal right now. Please try tapping the pin icon again or open on your café phone.',
                          );
                        }
                      };

                      navigator.geolocation.getCurrentPosition(
                        (pos) => void handleSuccess(pos),
                        (err) => {
                          if (err.code === 1) {
                            handleFailure(err);
                            return;
                          }
                          navigator.geolocation.getCurrentPosition(
                            (pos) => void handleSuccess(pos),
                            handleFailure,
                            { enableHighAccuracy: false, timeout: 12000, maximumAge: 30000 },
                          );
                        },
                        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
                      );
                    }}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
                    style={{ backgroundColor: restaurant.primaryColor }}
                    title="Detect Your Location automatically via GPS"
                    aria-label="Detect Your Location via GPS"
                  >
                    <MapPin className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {locationError && (
                <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
                  {locationError}
                </p>
              )}

              {locationSavedMsg && (
                <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
                  {locationSavedMsg}
                </p>
              )}

              {restaurant.latitude != null && restaurant.longitude != null && (
                <button
                  type="button"
                  onClick={async () => {
                    const res = await ownerWebApi.updateLocationSettings(token, {
                      latitude: null,
                      longitude: null,
                      geofenceRadiusMeters: 30,
                    });
                    setDetectedAddress(null);
                    setLocationError(null);
                    persistSession({ ...session, restaurant: res.restaurant });
                    setLocationSavedMsg('Location Lock turned off.');
                  }}
                  className="w-full rounded-xl border border-stone-300 py-2 text-xs font-bold text-stone-700 hover:bg-stone-50"
                >
                  Turn Off Location Lock
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {popupOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-black text-amber-900">
                NEW LIVE ORDER • TABLE #{popupOrder.tableNumber}
              </span>
              <button
                type="button"
                onClick={() => setPopupOrder(null)}
                className="rounded-lg bg-stone-100 p-1.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <h3 className="mt-3 text-lg font-extrabold text-stone-900">
              {popupOrder.customerName} ({popupOrder.customerMobile})
            </h3>
            <p className="mt-1 text-xs text-stone-600">
              Party: {popupOrder.adultsCount} Adults, {popupOrder.childrenCount} Children •{' '}
              <strong>
                {popupOrder.paymentSource === 'CASH'
                  ? 'CASH AT TABLE'
                  : popupOrder.paymentStatus === 'PAID'
                    ? `${popupOrder.paymentMethodDetail || 'ONLINE'} • PAID`
                    : `${popupOrder.paymentMethodDetail || 'UPI QR'} • VERIFY IN APP`}
              </strong>
            </p>
            <div className="mt-3 space-y-1 rounded-xl bg-stone-50 p-3 text-sm">
              {popupOrder.items.map((it) => (
                <div key={it.id} className="flex justify-between">
                  <span>
                    {it.quantity} × {it.name}
                  </span>
                  <strong>
                    {formatCurrency(it.unitPrice * it.quantity, restaurant.currencySymbol)}
                  </strong>
                </div>
              ))}
              <div className="flex justify-between border-t border-stone-200 pt-2 font-extrabold">
                <span>Total</span>
                <span>{formatCurrency(popupOrder.totalAmount, restaurant.currencySymbol)}</span>
              </div>
            </div>
            {popupOrder.paymentSource === 'ONLINE' && popupOrder.paymentStatus === 'PENDING' ? (
              <div className="mt-3 space-y-2">
                <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
                  Check your UPI app first! Confirm only after{' '}
                  {formatCurrency(popupOrder.totalAmount, restaurant.currencySymbol)} is received.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await ownerWebApi.markPaid(token, popupOrder.id, false);
                      setOrders((prev) =>
                        prev.map((o) => (o.id === popupOrder.id ? res.order : o)),
                      );
                      setPopupOrder(res.order);
                    }}
                    className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-xs font-extrabold text-white"
                  >
                    Confirm Payment Received
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await ownerWebApi.updateStatus(
                        token,
                        popupOrder.id,
                        'CANCELLED',
                      );
                      setOrders((prev) =>
                        prev.map((o) => (o.id === popupOrder.id ? res.order : o)),
                      );
                      clearTableNotifications(popupOrder.tableNumber);
                      setPopupOrder(null);
                    }}
                    className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-bold text-red-700"
                  >
                    Not Received
                  </button>
                </div>
              </div>
            ) : (
              <>
                <p className="mt-3 text-xs font-bold text-stone-700">Send Baking / Prep Time:</p>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {[10, 15, 25].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={async () => {
                        const res = await ownerWebApi.sendEta(token, popupOrder.id, mins);
                        setOrders((prev) =>
                          prev.map((o) => (o.id === popupOrder.id ? res.order : o)),
                        );
                        setPopupOrder(null);
                      }}
                      className="rounded-xl py-2.5 text-xs font-extrabold text-white"
                      style={{ backgroundColor: restaurant.primaryColor }}
                    >
                      {mins} min
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {liveToast && (
        <div className="bg-amber-400 px-6 py-2 text-xs font-extrabold text-stone-950">
          {liveToast.message}
        </div>
      )}

      {/* Navigation Bar */}
      <nav className="flex flex-wrap gap-2 border-b border-stone-200 bg-white px-6 py-3">
        {(
          [
            ['orders', `Live Orders (${currentOrderCount})`, Bell],
            ['tables', 'Tables & QRs', QrCode],
            ['menu', 'Menu', Utensils],
            ['analytics', 'Dashboard Charts', BarChart3],
            ['streaks', 'Top Streaks', Flame],
            [
              'feedback',
              feedbackSummary?.totalResponses
                ? `Feedback (${feedbackSummary.averageRating ?? '-'}★)`
                : 'Feedback',
              Star,
            ],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              tab === id
                ? 'text-white shadow-sm'
                : 'border border-stone-200 bg-stone-50 text-stone-700'
            }`}
            style={tab === id ? { backgroundColor: restaurant.primaryColor } : undefined}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </nav>

      <main className="mx-auto max-w-6xl p-6">
        {/* ORDERS TAB */}
        {tab === 'orders' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-2">
                {(
                  [
                    ['current', `Current (${currentOrderCount})`],
                    ['completed', 'Completed'],
                    ['all', `All (${orders.length})`],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setOrderView(v)}
                    className={`rounded-xl px-3.5 py-2 text-xs font-bold ${
                      orderView === v
                        ? 'text-white'
                        : 'border border-stone-200 bg-white text-stone-700'
                    }`}
                    style={
                      orderView === v
                        ? { backgroundColor: restaurant.primaryColor }
                        : undefined
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setOrderDate('')}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                    orderDate === ''
                      ? 'border-stone-900 bg-stone-900 text-white'
                      : 'border-stone-300 bg-white text-stone-700'
                  }`}
                >
                  All Dates
                </button>
                <button
                  type="button"
                  onClick={() => setOrderDate(isoDateOffset(0))}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                    orderDate === isoDateOffset(0)
                      ? 'border-stone-900 bg-stone-900 text-white'
                      : 'border-stone-300 bg-white text-stone-700'
                  }`}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setOrderDate(isoDateOffset(-1))}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                    orderDate === isoDateOffset(-1)
                      ? 'border-stone-900 bg-stone-900 text-white'
                      : 'border-stone-300 bg-white text-stone-700'
                  }`}
                >
                  Yesterday
                </button>
                <input
                  type="date"
                  value={orderDate}
                  onChange={(e) => setOrderDate(e.target.value)}
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-950">
                <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                Download Customer &amp; Order Excel (.xlsx):
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(['daily', 'monthly', 'yearly'] as AnalyticsPeriod[]).map((p) => (
                  <a
                    key={p}
                    href={ownerWebApi.getExcelExportUrl(
                      token,
                      p,
                      orderDate ? { date: orderDate } : undefined,
                    )}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-3 py-1 text-xs font-bold capitalize text-emerald-900 hover:bg-emerald-100"
                  >
                    <Download className="h-3 w-3" /> {p} Excel
                  </a>
                ))}
              </div>
            </div>

            {filteredOrders.length === 0 ? (
              <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
                No {orderView} orders yet. Scan a Table QR to test live orders!
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {filteredOrders.map((order) => {
                  const isActive =
                    order.orderStatus !== 'COMPLETED' &&
                    order.orderStatus !== 'CANCELLED';
                  return (
                    <div
                      key={order.id}
                      className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-lg bg-stone-900 px-2.5 py-1 text-xs font-extrabold text-white">
                            Table #{order.tableNumber}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-800">
                            <Calendar className="h-3.5 w-3.5" />
                            {formatOrderDateTimeIST(order.createdAt)}
                          </span>
                          <span className="rounded-lg bg-stone-100 px-2 py-1 font-mono text-[11px] font-bold text-stone-700">
                            Invoice No. {getOrderInvoiceNumber(order, restaurant.name)}
                          </span>
                          <span
                            className={`rounded-lg px-2.5 py-1 text-xs font-extrabold ${
                              order.paymentSource === 'CASH'
                                ? 'bg-amber-100 text-amber-900'
                                : order.paymentStatus === 'PAID'
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : 'bg-sky-100 text-sky-900'
                            }`}
                          >
                            {order.paymentSource === 'CASH'
                              ? `CASH • ${order.paymentStatus}`
                              : order.paymentStatus === 'PAID'
                                ? `${order.paymentMethodDetail || 'ONLINE'} • PAID`
                                : `${order.paymentMethodDetail || 'UPI QR'} • VERIFY PAYMENT`}
                          </span>
                        </div>
                        <span className="text-xs font-bold text-stone-500">
                          {order.orderStatus}
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-3 text-xs text-stone-700">
                        <span>
                          <strong>{order.customerName}</strong> ({order.customerMobile})
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3.5 w-3.5" />
                          {order.adultsCount} Adults, {order.childrenCount} Children
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <CreditCard className="h-3.5 w-3.5" />
                          <strong>
                            {formatCurrency(order.totalAmount, restaurant.currencySymbol)}
                          </strong>
                        </span>
                      </div>

                      <div className="mt-3 space-y-1 rounded-xl bg-stone-50 p-3 text-xs text-stone-800">
                        {order.items.map((it) => (
                          <div key={it.id} className="flex justify-between">
                            <span>
                              {it.quantity} × {it.name}
                            </span>
                            <span className="font-bold">
                              {formatCurrency(
                                it.unitPrice * it.quantity,
                                restaurant.currencySymbol,
                              )}
                            </span>
                          </div>
                        ))}
                      </div>

                      {isActive &&
                        (order.paymentSource === 'ONLINE' &&
                        order.paymentStatus === 'PENDING' ? (
                          <div className="mt-3 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
                            <p className="text-xs font-bold text-amber-900">
                              Customer tapped &quot;I Have Paid&quot; via{' '}
                              {order.paymentMethodDetail || 'UPI QR'}. Verify money
                              arrived in your payment app before confirming!
                            </p>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await ownerWebApi.markPaid(
                                    token,
                                    order.id,
                                    false,
                                  );
                                  setOrders((prev) =>
                                    prev.map((o) =>
                                      o.id === order.id ? res.order : o,
                                    ),
                                  );
                                }}
                                className="flex-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-extrabold text-white"
                              >
                                Confirm Payment Received &amp; Start Order
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await ownerWebApi.updateStatus(
                                    token,
                                    order.id,
                                    'CANCELLED',
                                  );
                                  setOrders((prev) =>
                                    prev.map((o) =>
                                      o.id === order.id ? res.order : o,
                                    ),
                                  );
                                  clearTableNotifications(order.tableNumber);
                                }}
                                className="rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-700"
                              >
                                Not Received — Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="mt-3 flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 text-xs font-bold text-stone-500">
                                <Clock className="h-3.5 w-3.5" /> ETA:
                              </span>
                              {[10, 15, 20].map((mins) => (
                                <button
                                  key={mins}
                                  type="button"
                                  onClick={async () => {
                                    const res = await ownerWebApi.sendEta(
                                      token,
                                      order.id,
                                      mins,
                                    );
                                    setOrders((prev) =>
                                      prev.map((o) =>
                                        o.id === order.id ? res.order : o,
                                      ),
                                    );
                                  }}
                                  className="rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-bold text-stone-800"
                                >
                                  {mins}m
                                </button>
                              ))}
                              <input
                                type="number"
                                min={1}
                                max={120}
                                placeholder="Min"
                                value={customEta[order.id] ?? ''}
                                onChange={(e) =>
                                  setCustomEta((prev) => ({
                                    ...prev,
                                    [order.id]: e.target.value,
                                  }))
                                }
                                className="w-16 rounded-lg border border-stone-300 px-2 py-1 text-xs"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  const mins = Number(customEta[order.id]);
                                  if (!mins || mins < 1) return;
                                  const res = await ownerWebApi.sendEta(
                                    token,
                                    order.id,
                                    mins,
                                  );
                                  setOrders((prev) =>
                                    prev.map((o) =>
                                      o.id === order.id ? res.order : o,
                                    ),
                                  );
                                }}
                                className="rounded-lg bg-stone-900 px-2.5 py-1 text-xs font-bold text-white"
                              >
                                Send
                              </button>
                              {order.etaMinutes && (
                                <span className="text-xs font-bold text-amber-800">
                                  Sent: {order.etaMinutes}m
                                </span>
                              )}
                            </div>

                            <div className="mt-3 flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await ownerWebApi.updateStatus(
                                    token,
                                    order.id,
                                    'READY',
                                  );
                                  setOrders((prev) =>
                                    prev.map((o) => (o.id === order.id ? res.order : o)),
                                  );
                                }}
                                className="rounded-xl border border-stone-300 px-3 py-2 text-xs font-bold text-stone-800"
                              >
                                Order Being Served
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const res =
                                    order.paymentStatus === 'PENDING'
                                      ? await ownerWebApi.markPaid(token, order.id, true)
                                      : await ownerWebApi.updateStatus(
                                          token,
                                          order.id,
                                          'COMPLETED',
                                        );
                                  setOrders((prev) =>
                                    prev.map((o) => (o.id === order.id ? res.order : o)),
                                  );
                                  if (res.order.orderStatus === 'COMPLETED') {
                                    clearTableNotifications(order.tableNumber);
                                  }
                                }}
                                className="flex-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-extrabold text-white"
                              >
                                {order.paymentStatus === 'PENDING'
                                  ? 'Cash Collected & Free Table'
                                  : 'Complete & Free Table'}
                              </button>
                            </div>
                          </>
                        ))}

                      {(order.paymentStatus === 'PAID' ||
                        order.paymentSource === 'CASH') && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setReceiptOrder(order)}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-bold text-stone-800"
                          >
                            <ReceiptText className="h-3.5 w-3.5" />{' '}
                            {order.paymentStatus === 'PAID'
                              ? 'View / Print Receipt'
                              : 'View / Print Cash Bill'}
                          </button>
                          <a
                            href={`${getApiBaseUrl()}/api/owner/orders/${order.id}/receipt?download=1&token=${encodeURIComponent(
                              token,
                            )}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-stone-900 px-2.5 py-1.5 text-xs font-bold text-white"
                          >
                            <Download className="h-3.5 w-3.5" /> Download Bill
                          </a>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TABLES & QRs TAB */}
        {tab === 'tables' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <div>
                <h2 className="text-lg font-extrabold text-stone-900">
                  Tables &amp; Printable Paper QR Codes
                </h2>
                <p className="text-xs text-stone-500">
                  Each table QR opens {restaurant.name}&apos;s website directly
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <a
                  href={`${getApiBaseUrl()}/api/public/restaurants/${encodeURIComponent(
                    restaurant.slug,
                  )}/print-qrs?webBase=${encodeURIComponent(webOrigin)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-bold text-stone-800"
                >
                  <Printer className="h-4 w-4" /> Print All Tables (Paper)
                </a>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await ownerWebApi.addTable(token);
                    setTables((prev) => [...prev, res.table]);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold text-white"
                  style={{ backgroundColor: restaurant.primaryColor }}
                >
                  <Plus className="h-4 w-4" /> Add Table
                </button>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {tables.map((t) => {
                const tableUrl = `${webOrigin}/r/${restaurant.slug}/t/${t.tableNumber}`;
                return (
                  <div
                    key={t.id}
                    className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
                  >
                    <div className="flex items-center justify-between">
                      <strong className="text-sm text-stone-900">
                        Table #{t.tableNumber}
                      </strong>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                          t.status === 'RESERVED'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-emerald-100 text-emerald-900'
                        }`}
                      >
                        {t.status}
                      </span>
                    </div>
                    <p className="mt-2 truncate rounded-lg bg-stone-50 px-2.5 py-1.5 text-[11px] text-stone-600">
                      {tableUrl}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <a
                        href={`${getApiBaseUrl()}/api/public/restaurants/${encodeURIComponent(
                          restaurant.slug,
                        )}/print-qrs?webBase=${encodeURIComponent(webOrigin)}&table=${
                          t.tableNumber
                        }`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-stone-300 py-2 text-xs font-bold text-stone-800"
                      >
                        <Printer className="h-3.5 w-3.5" /> Print QR
                      </a>
                      {t.status === 'RESERVED' && (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await ownerWebApi.freeTable(token, t.id);
                            setTables((prev) =>
                              prev.map((x) => (x.id === t.id ? res.table : x)),
                            );
                            clearTableNotifications(t.tableNumber);
                          }}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-amber-500 py-2 text-xs font-extrabold text-stone-950"
                        >
                          <Unlock className="h-3.5 w-3.5" /> Free Table
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* MENU TAB */}
        {tab === 'menu' && (
          <div className="space-y-5">
            <div className="grid gap-4 lg:grid-cols-3">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!catName.trim()) return;
                  const res = await ownerWebApi.createCategory(token, catName.trim());
                  setCategories((prev) => [...prev, res.category]);
                  setNewItemCatId(res.category.id);
                  setCatName('');
                }}
                className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"
              >
                <h3 className="text-sm font-extrabold text-stone-900">Add Category</h3>
                <input
                  required
                  placeholder="e.g. Shakes & Coolers"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  className="mt-3 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  className="mt-3 w-full rounded-xl py-2.5 text-xs font-extrabold text-white"
                  style={{ backgroundColor: restaurant.primaryColor }}
                >
                  + Save Category
                </button>
              </form>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const chosenCat = newItemCatId || categories[0]?.id;
                  const priceNum = Number(itemPrice);
                  if (!chosenCat || !itemName.trim() || !(priceNum > 0)) return;
                  const res = await ownerWebApi.createItem(token, {
                    categoryId: chosenCat,
                    name: itemName.trim(),
                    description: itemDesc.trim(),
                    price: priceNum,
                    isVeg,
                    imageUrl: itemImageUrl || null,
                  });
                  setItems((prev) => [...prev, res.item]);
                  setItemName('');
                  setItemDesc('');
                  setItemPrice('');
                  setItemImageUrl('');
                }}
                className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm lg:col-span-2"
              >
                <h3 className="text-sm font-extrabold text-stone-900">Add Menu Item</h3>
                <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  <select
                    value={newItemCatId || categories[0]?.id || ''}
                    onChange={(e) => setNewItemCatId(e.target.value)}
                    className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    placeholder="Dish Name"
                    value={itemName}
                    onChange={(e) => setItemName(e.target.value)}
                    className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                  <input
                    required
                    type="number"
                    min={1}
                    placeholder="Price"
                    value={itemPrice}
                    onChange={(e) => setItemPrice(e.target.value)}
                    className="rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="mt-2.5 flex flex-wrap items-center gap-3">
                  <input
                    placeholder="Short description"
                    value={itemDesc}
                    onChange={(e) => setItemDesc(e.target.value)}
                    className="min-w-[200px] flex-1 rounded-xl border border-stone-300 px-3 py-2 text-sm"
                  />
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-bold text-stone-700 hover:bg-stone-100">
                    <ImageIcon className="h-3.5 w-3.5" />
                    {itemImageUrl ? 'Change Photo' : 'Upload Dish Photo'}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        try {
                          const dataUrl = await compressImageFile(file, 600);
                          setItemImageUrl(dataUrl);
                        } catch {
                          // ignore invalid image
                        }
                      }}
                    />
                  </label>
                  {itemImageUrl && (
                    <div className="flex items-center gap-1.5">
                      <img
                        src={itemImageUrl}
                        alt="New dish preview"
                        className="h-9 w-9 rounded-lg border border-stone-300 object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setItemImageUrl('')}
                        className="text-xs font-bold text-red-600"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                  <label className="flex items-center gap-1.5 text-xs font-bold text-stone-700">
                    <input
                      type="checkbox"
                      checked={isVeg}
                      onChange={(e) => setIsVeg(e.target.checked)}
                    />
                    Veg
                  </label>
                  <button
                    type="submit"
                    className="rounded-xl px-4 py-2.5 text-xs font-extrabold text-white"
                    style={{ backgroundColor: restaurant.primaryColor }}
                  >
                    + Add Dish
                  </button>
                </div>
              </form>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-stone-900">
                  Live Menu Items (
                  {
                    items.filter(
                      (m) =>
                        menuFilterCatId === 'ALL' || m.categoryId === menuFilterCatId,
                    ).length
                  }
                  )
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMenuFilterCatId('ALL')}
                    className={`rounded-full px-3 py-1 text-xs font-bold ${
                      menuFilterCatId === 'ALL'
                        ? 'text-white'
                        : 'border border-stone-200 bg-stone-50 text-stone-700'
                    }`}
                    style={
                      menuFilterCatId === 'ALL'
                        ? { backgroundColor: restaurant.primaryColor }
                        : undefined
                    }
                  >
                    All ({items.length})
                  </button>
                  {categories.map((cat) => {
                    const count = items.filter((m) => m.categoryId === cat.id).length;
                    const active = menuFilterCatId === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setMenuFilterCatId(cat.id)}
                        className={`rounded-full px-3 py-1 text-xs font-bold ${
                          active
                            ? 'text-white'
                            : 'border border-stone-200 bg-stone-50 text-stone-700'
                        }`}
                        style={
                          active
                            ? { backgroundColor: restaurant.primaryColor }
                            : undefined
                        }
                      >
                        {cat.name} ({count})
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                {items
                  .filter(
                    (item) =>
                      menuFilterCatId === 'ALL' || item.categoryId === menuFilterCatId,
                  )
                  .map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-100 bg-stone-50 px-4 py-3"
                    >
                      <div className="flex items-center gap-3">
                        {item.imageUrl && (
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            className="h-12 w-12 shrink-0 rounded-lg border border-stone-200 object-cover"
                          />
                        )}
                        <div>
                          <strong className="text-sm text-stone-900">
                            {item.isVeg ? '🟢' : '🔴'} {item.name}
                          </strong>{' '}
                          <span className="text-xs font-bold text-stone-500">
                            ({formatCurrency(item.price, restaurant.currencySymbol)})
                          </span>
                          {item.description && (
                            <p className="text-xs text-stone-500">{item.description}</p>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-bold text-stone-700 hover:bg-stone-100">
                          <ImageIcon className="h-3.5 w-3.5" />
                          {item.imageUrl ? 'Change Photo' : 'Add Photo'}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file) return;
                              try {
                                const dataUrl = await compressImageFile(file, 600);
                                const res = await ownerWebApi.updateItemImage(
                                  token,
                                  item.id,
                                  dataUrl,
                                );
                                setItems((prev) =>
                                  prev.map((m) => (m.id === item.id ? res.item : m)),
                                );
                              } catch {
                                // ignore invalid image
                              }
                            }}
                          />
                        </label>
                        {item.imageUrl && (
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await ownerWebApi.updateItemImage(
                                token,
                                item.id,
                                null,
                              );
                              setItems((prev) =>
                                prev.map((m) => (m.id === item.id ? res.item : m)),
                              );
                            }}
                            className="rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs font-bold text-stone-500 hover:text-red-600"
                          >
                            Remove Photo
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await ownerWebApi.toggleItemStock(
                              token,
                              item.id,
                              !item.inStock,
                            );
                            setItems((prev) =>
                              prev.map((m) => (m.id === item.id ? res.item : m)),
                            );
                          }}
                          className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                            item.inStock
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {item.inStock ? 'In Stock' : 'Out of Stock'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await ownerWebApi.deleteItem(token, item.id);
                            setItems((prev) => prev.filter((m) => m.id !== item.id));
                          }}
                          className="rounded-lg border border-stone-200 bg-white p-1.5 text-red-600"
                          title="Delete item"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        )}

        {/* ANALYTICS CHARTS TAB */}
        {tab === 'analytics' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
              <div className="flex gap-2">
                {(['daily', 'monthly', 'yearly'] as AnalyticsPeriod[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPeriod(p)}
                    className={`rounded-xl px-3.5 py-1.5 text-xs font-bold capitalize ${
                      period === p
                        ? 'bg-stone-900 text-white'
                        : 'border border-stone-200 bg-white text-stone-700'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAnalyticsDateFilter({})}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${
                    !analyticsDateFilter.date && !analyticsDateFilter.all
                      ? 'border-stone-900 bg-stone-900 text-white'
                      : 'border-stone-300 bg-white text-stone-800'
                  }`}
                >
                  Current
                </button>
                <button
                  type="button"
                  onClick={() => setAnalyticsDateFilter({ date: isoDateOffset(0) })}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${
                    analyticsDateFilter.date === isoDateOffset(0)
                      ? 'border-stone-900 bg-stone-900 text-white'
                      : 'border-stone-300 bg-white text-stone-800'
                  }`}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setAnalyticsDateFilter({ date: isoDateOffset(-1) })}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${
                    analyticsDateFilter.date === isoDateOffset(-1)
                      ? 'border-stone-900 bg-stone-900 text-white'
                      : 'border-stone-300 bg-white text-stone-800'
                  }`}
                >
                  Yesterday
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPeriod('monthly');
                    setAnalyticsDateFilter({ date: lastMonthAnchor() });
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${
                    analyticsDateFilter.date === lastMonthAnchor() &&
                    period === 'monthly'
                      ? 'border-stone-900 bg-stone-900 text-white'
                      : 'border-stone-300 bg-white text-stone-800'
                  }`}
                >
                  Last Month
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPeriod('yearly');
                    setAnalyticsDateFilter({ date: lastYearAnchor() });
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${
                    analyticsDateFilter.date === lastYearAnchor() &&
                    period === 'yearly'
                      ? 'border-stone-900 bg-stone-900 text-white'
                      : 'border-stone-300 bg-white text-stone-800'
                  }`}
                >
                  Last Year ({new Date().getFullYear() - 1})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPeriod('yearly');
                    setAnalyticsDateFilter({ all: true });
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${
                    analyticsDateFilter.all
                      ? 'border-stone-900 bg-stone-900 text-white'
                      : 'border-stone-300 bg-white text-stone-800'
                  }`}
                >
                  All Time
                </button>
                <input
                  type="date"
                  value={analyticsDateFilter.date || ''}
                  onChange={(e) =>
                    setAnalyticsDateFilter(e.target.value ? { date: e.target.value } : {})
                  }
                  className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs"
                />
                {(['daily', 'monthly', 'yearly'] as AnalyticsPeriod[]).map((p) => (
                  <a
                    key={`chart-xlsx-${p}`}
                    href={ownerWebApi.getExcelExportUrl(token, p, analyticsDateFilter)}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-bold capitalize text-emerald-900 hover:bg-emerald-100"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" /> {p} .xlsx
                  </a>
                ))}
              </div>
            </div>

            {analytics && (
              <RestaurantCharts restaurant={restaurant} summary={analytics} />
            )}
          </div>
        )}

        {/* STREAKS TAB */}
        {tab === 'streaks' && (
          <StreakLeaderboard
            streaks={streaks}
            accentColor={restaurant.accentColor}
          />
        )}

        {/* FEEDBACK TAB */}
        {tab === 'feedback' && (
          <div className="space-y-5">
            <div className="grid gap-4 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm md:grid-cols-2">
              <div className="flex flex-col justify-center">
                <p className="text-xs font-bold uppercase tracking-wider text-stone-500">
                  Overall Café Rating (All Customer Responses)
                </p>
                <div className="mt-2 flex items-baseline gap-3">
                  <span className="text-4xl font-black text-stone-900">
                    {feedbackSummary?.averageRating != null
                      ? feedbackSummary.averageRating.toFixed(2)
                      : '—'}
                  </span>
                  <span className="inline-flex items-center gap-1 text-sm font-extrabold text-amber-600">
                    <Star className="h-5 w-5 fill-amber-400 text-amber-500" /> / 5
                  </span>
                </div>
                <p className="mt-1 text-xs font-semibold text-stone-500">
                  Calculated from {feedbackSummary?.totalResponses ?? 0} submitted
                  customer rating{(feedbackSummary?.totalResponses ?? 0) === 1 ? '' : 's'}
                </p>
              </div>

              <div className="space-y-1.5">
                {([5, 4, 3, 2, 1] as const).map((star) => {
                  const count = feedbackSummary?.distribution[star] ?? 0;
                  const total = feedbackSummary?.totalResponses || 1;
                  const pct = feedbackSummary?.totalResponses
                    ? Math.round((count / total) * 100)
                    : 0;
                  return (
                    <div key={star} className="flex items-center gap-2 text-xs">
                      <span className="w-8 font-bold text-stone-700">{star}★</span>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-stone-100">
                        <div
                          className="h-full rounded-full bg-amber-400"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-10 text-right font-semibold text-stone-500">
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {!feedbackSummary || feedbackSummary.responses.length === 0 ? (
              <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-sm text-stone-500">
                No customer ratings yet. When you mark an order as{' '}
                <strong>Order Being Served</strong> (READY), customers see a 5-star
                feedback prompt automatically.
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {feedbackSummary.responses.map((fb) => (
                  <div
                    key={fb.orderId}
                    className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <strong className="text-sm text-stone-900">
                          {fb.customerName}
                        </strong>{' '}
                        <span className="text-xs text-stone-500">
                          ({fb.customerMobile})
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-extrabold text-amber-900">
                        <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-600" />
                        {fb.rating} / 5
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] font-semibold text-stone-500">
                      Table #{fb.tableNumber} • Invoice No. {fb.invoiceNumber} •{' '}
                      {formatCurrency(fb.totalAmount, restaurant.currencySymbol)} •{' '}
                      {new Date(fb.submittedAt).toLocaleString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </p>
                    <p className="mt-1.5 text-xs text-stone-600">{fb.itemsSummary}</p>
                    {fb.comment && (
                      <p className="mt-2 rounded-xl bg-stone-50 px-3 py-2 text-xs italic text-stone-800">
                        &ldquo;{fb.comment}&rdquo;
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {receiptOrder && (
        <OrderReceiptModal
          restaurant={restaurant}
          order={receiptOrder}
          onClose={() => setReceiptOrder(null)}
        />
      )}
    </div>
  );
}
