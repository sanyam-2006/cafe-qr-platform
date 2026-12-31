import { useCallback, useEffect, useState } from 'react';
import {
  formatCurrency,
  SOCKET_EVENTS,
  type AnalyticsPeriod,
  type AnalyticsSummaryDTO,
  type CustomerStreakDTO,
  type DiningTableDTO,
  type MenuCategoryDTO,
  type MenuItemDTO,
  type OrderDTO,
  type OrderStatus,
  type RestaurantBranding,
} from '@cafe-qr/shared';
import {
  BarChart3,
  Bell,
  Clock,
  CreditCard,
  Download,
  Flame,
  LogOut,
  Printer,
  QrCode,
  Receipt,
  Users,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { AnalyticsPanel } from './components/AnalyticsPanel';
import { MenuManagerPanel } from './components/MenuManagerPanel';
import {
  downloadDesktopReceipt,
  OrdersPanel,
  printDesktopReceipt,
} from './components/OrdersPanel';
import { OwnerLogin } from './components/OwnerLogin';
import { StreaksPanel } from './components/StreaksPanel';
import { TablesQrPanel } from './components/TablesQrPanel';
import {
  API_BASE_URL,
  ownerApi,
  triggerDesktopAlert,
  type DateFilterParams,
} from './lib/api';

type Tab = 'orders' | 'tables' | 'menu' | 'analytics' | 'streaks';

interface OwnerNotificationItem {
  id: string;
  order: OrderDTO;
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
}

export function App() {
  const [session, setSession] = useState<{
    token: string;
    restaurant: RestaurantBranding;
    ownerName: string;
  } | null>(null);

  const [tab, setTab] = useState<Tab>('orders');
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [tables, setTables] = useState<DiningTableDTO[]>([]);
  const [categories, setCategories] = useState<MenuCategoryDTO[]>([]);
  const [items, setItems] = useState<MenuItemDTO[]>([]);
  const [period, setPeriod] = useState<AnalyticsPeriod>('daily');
  const [orderDate, setOrderDate] = useState('');
  const [analyticsDateFilter, setAnalyticsDateFilter] = useState<DateFilterParams>({});
  const [analytics, setAnalytics] = useState<AnalyticsSummaryDTO | null>(null);
  const [streaks, setStreaks] = useState<CustomerStreakDTO[]>([]);
  const [liveToast, setLiveToast] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<OwnerNotificationItem[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [popupOrder, setPopupOrder] = useState<OrderDTO | null>(null);
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [upiInput, setUpiInput] = useState('');
  const [upiQrUrlInput, setUpiQrUrlInput] = useState('');
  const [upiQrPreviewSrc, setUpiQrPreviewSrc] = useState('');
  const [payoutSavedMsg, setPayoutSavedMsg] = useState<string | null>(null);
  const [accountPausedMsg, setAccountPausedMsg] = useState<string | null>(null);

  const refreshAll = useCallback(
    async (
      token: string,
      p: AnalyticsPeriod,
      oDate: string,
      aFilter: DateFilterParams,
    ) => {
      try {
        const [o, t, m, a, s] = await Promise.all([
          ownerApi.getOrders(token, oDate ? { date: oDate } : undefined),
          ownerApi.getTables(token),
          ownerApi.getMenu(token),
          ownerApi.getAnalytics(token, p, aFilter),
          ownerApi.getStreaks(token),
        ]);
        setOrders(o.orders);
        setTables(t.tables);
        setCategories(m.categories);
        setItems(m.items);
        setAnalytics(a);
        setStreaks(s.streaks);
        setAccountPausedMsg(null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.toLowerCase().includes('paused')) {
          setAccountPausedMsg(msg);
        }
      }
    },
    [],
  );

  useEffect(() => {
    if (!session) return;
    void refreshAll(session.token, period, orderDate, analyticsDateFilter);
  }, [session, period, orderDate, analyticsDateFilter, refreshAll]);

  useEffect(() => {
    if (!session) return;
    const socket = io(API_BASE_URL, { transports: ['websocket', 'polling'] });

    socket.on('connect', () => {
      socket.emit(SOCKET_EVENTS.JOIN_RESTAURANT, session.restaurant.id);
    });

    socket.on(SOCKET_EVENTS.ORDER_CREATED, (newOrder: OrderDTO) => {
      setOrders((prev) => [newOrder, ...prev.filter((o) => o.id !== newOrder.id)]);
      const title = `New Order — Table #${newOrder.tableNumber}`;
      const body = `${newOrder.customerName} (${newOrder.adultsCount}A, ${newOrder.childrenCount}C) • ${newOrder.paymentSource}`;
      triggerDesktopAlert(title, body);
      setLiveToast(`${title}: ${body}`);
      setTimeout(() => setLiveToast(null), 6500);
      setPopupOrder(newOrder);
      setNotifications((prev) => [
        {
          id: `${newOrder.id}-${Date.now()}`,
          order: newOrder,
          title,
          body,
          createdAt: new Date().toLocaleTimeString(),
          read: false,
        },
        ...prev,
      ]);
      void ownerApi
        .getAnalytics(session.token, period, analyticsDateFilter)
        .then(setAnalytics);
    });

    socket.on(SOCKET_EVENTS.ORDER_UPDATED, (updated: OrderDTO) => {
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      void ownerApi
        .getAnalytics(session.token, period, analyticsDateFilter)
        .then(setAnalytics);
    });

    socket.on(SOCKET_EVENTS.TABLE_UPDATED, (updatedTable: DiningTableDTO) => {
      setTables((prev) => {
        const exists = prev.some((t) => t.id === updatedTable.id);
        return exists
          ? prev.map((t) => (t.id === updatedTable.id ? updatedTable : t))
          : [...prev, updatedTable];
      });
    });

    socket.on(SOCKET_EVENTS.MENU_UPDATED, () => {
      void ownerApi.getMenu(session.token).then((m) => {
        setCategories(m.categories);
        setItems(m.items);
      });
    });

    socket.on(SOCKET_EVENTS.STREAK_UPDATED, () => {
      void ownerApi.getStreaks(session.token).then((s) => setStreaks(s.streaks));
    });

    socket.on(
      SOCKET_EVENTS.RESTAURANT_STATUS_UPDATED,
      (payload: { restaurantId: string; isPaused: boolean }) => {
        if (payload.restaurantId !== session.restaurant.id) return;
        if (payload.isPaused) {
          setAccountPausedMsg(
            'Your restaurant subscription is currently paused due to pending billing. Please contact the platform admin to resume service.',
          );
        } else {
          setAccountPausedMsg(null);
          void refreshAll(
            session.token,
            period,
            orderDate,
            analyticsDateFilter,
          );
        }
      },
    );

    return () => {
      socket.disconnect();
    };
  }, [session, period, orderDate, analyticsDateFilter, refreshAll]);

  if (!session) {
    return <OwnerLogin onSuccess={setSession} />;
  }

  if (accountPausedMsg) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#f8fafc',
          padding: 24,
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 440,
            background: '#ffffff',
            border: '1px solid #fecdd3',
            borderRadius: 20,
            padding: 32,
            textAlign: 'center',
            boxShadow: '0 20px 25px -5px rgba(15, 23, 42, 0.08)',
          }}
        >
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              background: '#ffe4e6',
              color: '#be123c',
              fontSize: 22,
              fontWeight: 800,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 12,
            }}
          >
            ||
          </div>
          <p
            style={{
              fontSize: 12,
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              color: '#e11d48',
              margin: 0,
            }}
          >
            Subscription Paused
          </p>
          <h1
            style={{
              fontSize: 22,
              fontWeight: 800,
              color: '#0f172a',
              margin: '6px 0 0',
            }}
          >
            {session.restaurant.name}
          </h1>
          <p style={{ fontSize: 14, color: '#475569', marginTop: 12 }}>
            {accountPausedMsg}
          </p>
          <p style={{ fontSize: 12, color: '#64748b', marginTop: 8 }}>
            All your menus, tables, orders, receipts, and streaks are safely preserved and will work as usual once resumed.
          </p>
          <div
            style={{
              marginTop: 24,
              display: 'flex',
              gap: 10,
              justifyContent: 'center',
              flexWrap: 'wrap',
            }}
          >
            <button
              onClick={() =>
                void refreshAll(
                  session.token,
                  period,
                  orderDate,
                  analyticsDateFilter,
                )
              }
              style={{
                background: '#0f172a',
                color: '#ffffff',
                border: 'none',
                borderRadius: 12,
                padding: '10px 18px',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Check Status Again
            </button>
            <button
              onClick={() => {
                setAccountPausedMsg(null);
                setSession(null);
              }}
              style={{
                background: '#ffffff',
                color: '#334155',
                border: '1px solid #cbd5e1',
                borderRadius: 12,
                padding: '10px 18px',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Switch Restaurant
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { restaurant, token } = session;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <header
        style={{
          background: restaurant.primaryColor,
          color: '#fff',
          padding: '14px 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              background: 'rgba(255,255,255,0.2)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 900,
            }}
          >
            {restaurant.logoText}
          </div>
          <div>
            <strong style={{ fontSize: 16 }}>{restaurant.name}</strong>
            <div style={{ fontSize: 11, opacity: 0.85 }}>
              Desktop App • ID: {restaurant.restaurantCode} • {session.ownerName}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            onClick={() => setNotifOpen((prev) => !prev)}
            style={{
              position: 'relative',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '7px 12px',
              borderRadius: 10,
              border: '1px solid rgba(255,255,255,0.25)',
              background: notifOpen ? 'rgba(255,255,255,0.2)' : 'transparent',
              color: '#fff',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Bell size={15} />
            Notifications
            {notifications.some((n) => !n.read) && (
              <span
                style={{
                  background: '#f59e0b',
                  color: '#1c1917',
                  borderRadius: 999,
                  padding: '1px 7px',
                  fontSize: 11,
                  fontWeight: 900,
                }}
              >
                {notifications.filter((n) => !n.read).length}
              </span>
            )}
          </button>

          <button
            onClick={() => {
              const savedQr = restaurant.ownerUpiQrUrl || '';
              setUpiInput(restaurant.ownerUpiId || '');
              setUpiQrUrlInput(savedQr);
              setUpiQrPreviewSrc(
                savedQr.startsWith('upi://pay')
                  ? `${API_BASE_URL}/api/public/restaurants/${encodeURIComponent(restaurant.slug)}/upi-qr.png?t=${Date.now()}`
                  : savedQr,
              );
              setPayoutSavedMsg(null);
              setPayoutOpen(true);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '7px 12px',
              borderRadius: 10,
              border: '1px solid rgba(255,255,255,0.25)',
              background: 'transparent',
              color: '#fff',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Wallet size={14} /> UPI &amp; QR
          </button>

          <button
            onClick={() => setSession(null)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '7px 12px',
              borderRadius: 10,
              border: '1px solid rgba(255,255,255,0.25)',
              background: 'transparent',
              color: '#fff',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <LogOut size={14} /> Switch Restaurant
          </button>
        </div>
      </header>

      {payoutOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 75,
            padding: 20,
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 420,
              background: '#fff',
              borderRadius: 18,
              padding: 22,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 16 }}>Owner UPI &amp; QR Code</strong>
              <button onClick={() => setPayoutOpen(false)} style={miniBtnStyle}>
                <X size={14} />
              </button>
            </div>
            <p style={{ fontSize: 12, color: '#78716c', margin: '6px 0 12px' }}>
              Customers pay directly via your UPI ID or your uploaded UPI QR code.
            </p>
            <div style={{ display: 'grid', gap: 10 }}>
              <input
                placeholder="Owner UPI ID (e.g. yourcafe@okbizaxis)"
                value={upiInput}
                onChange={(e) => setUpiInput(e.target.value)}
                style={{ padding: 10, borderRadius: 10, border: '1px solid #d6d3d1', fontSize: 13 }}
              />
              <div style={{ padding: 10, borderRadius: 10, border: '1px solid #e7e5e4', background: '#fafaf9' }}>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                  Owner UPI QR Image (Optional)
                </div>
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
                          const pa = qIdx >= 0 ? new URLSearchParams(raw.slice(qIdx + 1)).get('pa') : null;
                          if (pa) setUpiInput(pa);
                        }
                      }
                    } catch {
                      // Fall back to image data URL if BarcodeDetector is unavailable
                    }
                    setUpiQrUrlInput(resolvedPayload);
                  }}
                  style={{ fontSize: 12 }}
                />
                {upiQrPreviewSrc || upiQrUrlInput ? (
                  <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 10 }}>
                    <img
                      src={upiQrPreviewSrc || upiQrUrlInput}
                      alt="Owner UPI QR"
                      style={{ width: 84, height: 84, objectFit: 'contain', borderRadius: 8, border: '1px solid #d6d3d1', background: '#fff' }}
                    />
                    <div style={{ display: 'grid', gap: 4 }}>
                      {upiQrUrlInput.startsWith('upi://pay') && (
                        <span style={{ fontSize: 11, fontWeight: 700, color: '#166534' }}>
                          QR decoded! Order total will be embedded automatically.
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setUpiQrUrlInput('');
                          setUpiQrPreviewSrc('');
                        }}
                        style={miniBtnStyle}
                      >
                        Remove QR
                      </button>
                    </div>
                  </div>
                ) : (
                  <p style={{ margin: '6px 0 0', fontSize: 11, color: '#78716c' }}>
                    Upload your UPI QR or enter UPI ID — customers get a scannable QR with the exact ₹ total.
                  </p>
                )}
              </div>
              {payoutSavedMsg && (
                <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: '#166534' }}>
                  {payoutSavedMsg}
                </p>
              )}
              <button
                onClick={async () => {
                  const res = await ownerApi.updatePayoutSettings(token, {
                    ownerUpiId: upiInput.trim(),
                    ownerUpiQrUrl: upiQrUrlInput.trim(),
                  });
                  setSession((prev) =>
                    prev ? { ...prev, restaurant: res.restaurant } : prev,
                  );
                  setPayoutSavedMsg('UPI & QR details saved!');
                }}
                style={{
                  padding: '10px 14px',
                  borderRadius: 10,
                  border: 'none',
                  background: restaurant.primaryColor,
                  color: '#fff',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                Save UPI &amp; QR Details
              </button>
            </div>
          </div>
        </div>
      )}

      {notifOpen && (
        <div
          style={{
            position: 'fixed',
            top: 68,
            right: 20,
            width: 360,
            maxHeight: 440,
            overflowY: 'auto',
            background: '#fff',
            borderRadius: 16,
            border: '1px solid #e7e5e4',
            boxShadow: '0 20px 50px rgba(0,0,0,0.25)',
            zIndex: 60,
            padding: 16,
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 10,
            }}
          >
            <strong style={{ fontSize: 14 }}>Notification Center</strong>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                onClick={() =>
                  setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
                }
                style={miniBtnStyle}
              >
                Mark Read
              </button>
              <button onClick={() => setNotifications([])} style={miniBtnStyle}>
                Clear
              </button>
              <button onClick={() => setNotifOpen(false)} style={miniBtnStyle}>
                <X size={13} />
              </button>
            </div>
          </div>
          {notifications.length === 0 ? (
            <p style={{ margin: 0, fontSize: 12, color: '#78716c' }}>
              No order notifications yet.
            </p>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {notifications.map((item) => (
                <div
                  key={item.id}
                  onClick={() => {
                    setNotifications((prev) =>
                      prev.map((n) => (n.id === item.id ? { ...n, read: true } : n)),
                    );
                    setTab('orders');
                    setNotifOpen(false);
                  }}
                  style={{
                    padding: 10,
                    borderRadius: 10,
                    background: item.read ? '#fafaf9' : '#fffbeb',
                    border: '1px solid #e7e5e4',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <strong style={{ fontSize: 12 }}>{item.title}</strong>
                    <span style={{ fontSize: 11, color: '#78716c' }}>
                      {item.createdAt}
                    </span>
                  </div>
                  <p style={{ margin: '4px 0 0', fontSize: 12, color: '#44403c' }}>
                    {item.body}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {popupOrder && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 70,
            padding: 20,
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 460,
              background: '#fff',
              borderRadius: 20,
              padding: 24,
              boxShadow: '0 25px 60px rgba(0,0,0,0.35)',
              borderTop: `6px solid ${restaurant.primaryColor}`,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span
                style={{
                  background: '#ea580c',
                  color: '#fff',
                  padding: '4px 10px',
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 800,
                }}
              >
                NEW ORDER • TABLE #{popupOrder.tableNumber}
              </span>
              <button onClick={() => setPopupOrder(null)} style={miniBtnStyle}>
                <X size={15} />
              </button>
            </div>

            <h2 style={{ margin: '12px 0 4px', fontSize: 20, fontWeight: 900 }}>
              {popupOrder.customerName} • {popupOrder.customerMobile}
            </h2>
            <p style={{ margin: 0, fontSize: 13, color: '#57534e', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Users size={14} /> Adults: <strong>{popupOrder.adultsCount}</strong>, Children:{' '}
              <strong>{popupOrder.childrenCount}</strong>
            </p>

            <div style={{ marginTop: 12 }}>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '5px 12px',
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 800,
                  background: popupOrder.paymentSource === 'CASH' ? '#fef3c7' : '#dcfce7',
                  color: popupOrder.paymentSource === 'CASH' ? '#92400e' : '#166534',
                }}
              >
                {popupOrder.paymentSource === 'CASH' ? <Wallet size={14} /> : <CreditCard size={14} />}
                {popupOrder.paymentSource === 'CASH'
                  ? 'CASH • COLLECT AT TABLE'
                  : `${popupOrder.paymentMethodDetail || 'UPI (Razorpay)'} • PAID`}
              </span>
            </div>

            <div style={{ margin: '14px 0', padding: 12, borderRadius: 12, background: '#fafaf9' }}>
              {popupOrder.items.map((item) => (
                <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                  <span>{item.quantity} × {item.name}</span>
                  <strong>{formatCurrency(item.quantity * item.unitPrice, restaurant.currencySymbol)}</strong>
                </div>
              ))}
              <div style={{ borderTop: '1px solid #e7e5e4', marginTop: 8, paddingTop: 8, display: 'flex', justifyContent: 'space-between', fontWeight: 900 }}>
                <span>Total</span>
                <span>{formatCurrency(popupOrder.totalAmount, restaurant.currencySymbol)}</span>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Clock size={13} /> Accept & Send ETA:
              </span>
              {[10, 15, 20].map((mins) => (
                <button
                  key={mins}
                  onClick={async () => {
                    const res = await ownerApi.sendEta(token, popupOrder.id, mins);
                    setOrders((prev) =>
                      prev.map((o) => (o.id === popupOrder.id ? res.order : o)),
                    );
                    setPopupOrder(null);
                  }}
                  style={{
                    padding: '7px 12px',
                    borderRadius: 10,
                    border: 'none',
                    background: restaurant.primaryColor,
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: 12,
                    cursor: 'pointer',
                  }}
                >
                  {mins} min
                </button>
              ))}
              <button
                onClick={() => {
                  setTab('orders');
                  setPopupOrder(null);
                }}
                style={miniBtnStyle}
              >
                Open Orders
              </button>
              {popupOrder.paymentStatus === 'PAID' && (
                <>
                  <button
                    onClick={() => downloadDesktopReceipt(restaurant, popupOrder)}
                    style={{
                      ...miniBtnStyle,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <Download size={12} /> Download Receipt
                  </button>
                  <button
                    onClick={() => printDesktopReceipt(restaurant, popupOrder)}
                    style={{
                      ...miniBtnStyle,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <Printer size={12} /> Print
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {liveToast && (
        <div
          style={{
            background: '#f59e0b',
            color: '#1c1917',
            padding: '10px 24px',
            fontWeight: 800,
            fontSize: 13,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Bell size={16} />
          {liveToast}
        </div>
      )}

      <nav
        style={{
          background: '#fff',
          borderBottom: '1px solid #e7e5e4',
          padding: '10px 24px',
          display: 'flex',
          gap: 8,
        }}
      >
        <TabBtn
          active={tab === 'orders'}
          onClick={() => setTab('orders')}
          icon={<Receipt size={15} />}
          label={`Live Orders (${orders.filter((o) => o.orderStatus !== 'COMPLETED').length})`}
        />
        <TabBtn
          active={tab === 'tables'}
          onClick={() => setTab('tables')}
          icon={<QrCode size={15} />}
          label="Tables & QRs"
        />
        <TabBtn
          active={tab === 'menu'}
          onClick={() => setTab('menu')}
          icon={<Utensils size={15} />}
          label="Menu"
        />
        <TabBtn
          active={tab === 'analytics'}
          onClick={() => setTab('analytics')}
          icon={<BarChart3 size={15} />}
          label="Daily / Monthly / Yearly"
        />
        <TabBtn
          active={tab === 'streaks'}
          onClick={() => setTab('streaks')}
          icon={<Flame size={15} />}
          label="Regular Streaks"
        />
      </nav>

      <main style={{ flex: 1, maxWidth: 1120, width: '100%', margin: '0 auto', padding: 24 }}>
        {tab === 'orders' && (
          <OrdersPanel
            restaurant={restaurant}
            orders={orders}
            orderDate={orderDate}
            onChangeOrderDate={setOrderDate}
            onSendEta={async (orderId, mins) => {
              const res = await ownerApi.sendEta(token, orderId, mins);
              setOrders((prev) =>
                prev.map((o) => (o.id === orderId ? res.order : o)),
              );
            }}
            onUpdateStatus={async (orderId, status: OrderStatus) => {
              const res = await ownerApi.updateStatus(token, orderId, status);
              setOrders((prev) =>
                prev.map((o) => (o.id === orderId ? res.order : o)),
              );
            }}
            onMarkPaidAndFree={async (orderId) => {
              const res = await ownerApi.markPaid(token, orderId, true);
              setOrders((prev) =>
                prev.map((o) => (o.id === orderId ? res.order : o)),
              );
            }}
          />
        )}

        {tab === 'tables' && (
          <TablesQrPanel
            restaurant={restaurant}
            tables={tables}
            onAddTable={async () => {
              await ownerApi.addTable(token);
            }}
            onFreeTable={async (tableId) => {
              await ownerApi.freeTable(token, tableId);
            }}
          />
        )}

        {tab === 'menu' && (
          <MenuManagerPanel
            restaurant={restaurant}
            categories={categories}
            items={items}
            onCreateCategory={async (name) => {
              await ownerApi.createCategory(token, name);
            }}
            onCreateItem={async (payload) => {
              await ownerApi.createItem(token, payload);
            }}
            onToggleStock={async (itemId, inStock) => {
              await ownerApi.toggleItemStock(token, itemId, inStock);
            }}
            onDeleteItem={async (itemId) => {
              await ownerApi.deleteItem(token, itemId);
            }}
          />
        )}

        {tab === 'analytics' && (
          <AnalyticsPanel
            restaurant={restaurant}
            period={period}
            dateFilter={analyticsDateFilter}
            summary={analytics}
            onChangePeriod={setPeriod}
            onChangeDateFilter={setAnalyticsDateFilter}
          />
        )}

        {tab === 'streaks' && <StreaksPanel streaks={streaks} />}
      </main>
    </div>
  );
}

function TabBtn({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '8px 14px',
        borderRadius: 10,
        border: 'none',
        cursor: 'pointer',
        fontSize: 13,
        fontWeight: 700,
        background: active ? '#1c1917' : '#f5f5f4',
        color: active ? '#fff' : '#44403c',
      }}
    >
      {icon}
      {label}
    </button>
  );
}

const miniBtnStyle: React.CSSProperties = {
  padding: '5px 10px',
  borderRadius: 8,
  border: '1px solid #d6d3d1',
  background: '#fafaf9',
  fontSize: 11,
  fontWeight: 700,
  cursor: 'pointer',
};
