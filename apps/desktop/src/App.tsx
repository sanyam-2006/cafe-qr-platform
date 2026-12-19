import { useCallback, useEffect, useState } from 'react';
import {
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
  Flame,
  LogOut,
  QrCode,
  Receipt,
  Utensils,
} from 'lucide-react';
import { io } from 'socket.io-client';
import { AnalyticsPanel } from './components/AnalyticsPanel';
import { MenuManagerPanel } from './components/MenuManagerPanel';
import { OrdersPanel } from './components/OrdersPanel';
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

  const refreshAll = useCallback(
    async (
      token: string,
      p: AnalyticsPeriod,
      oDate: string,
      aFilter: DateFilterParams,
    ) => {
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

    return () => {
      socket.disconnect();
    };
  }, [session, period, analyticsDateFilter]);

  if (!session) {
    return <OwnerLogin onSuccess={setSession} />;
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
      </header>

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
