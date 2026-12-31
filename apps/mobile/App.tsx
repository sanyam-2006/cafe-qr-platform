import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Image,
  Linking,
  Modal,
  NativeModules,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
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
} from '@cafe-qr/shared';
import { io } from 'socket.io-client';
import { MobileAnalyticsCharts } from './src/components/MobileAnalyticsCharts';
import { QrCodeMatrix } from './src/components/QrCodeMatrix';
import { loginMobileOwner, mobileApi, type DateFilterParams } from './src/lib/api';

function isoDateOffset(daysOffset = 0): string {
  const d = new Date(Date.now() + daysOffset * 86_400_000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
import {
  registerForPushToken,
  showLocalOrderNotification,
} from './src/lib/notifications';

type MobileTab = 'orders' | 'tables' | 'menu' | 'analytics' | 'streaks';
type OrderViewFilter = 'current' | 'completed' | 'all';

interface MobileNotificationItem {
  id: string;
  order: OrderDTO;
  title: string;
  body: string;
  time: string;
  read: boolean;
}

const PRODUCTION_API_URL = 'https://cafe-qr-api-ysob.onrender.com';
const PRODUCTION_WEB_URL = 'https://cafe-qr-web.onrender.com';

function getDefaultApiUrl(): string {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/+$/, '');
  }
  if (__DEV__) {
    const scriptURL: string | undefined =
      NativeModules?.SourceCode?.getConstants?.()?.scriptURL ??
      NativeModules?.SourceCode?.scriptURL;
    if (scriptURL) {
      try {
        const host = new URL(scriptURL).hostname;
        if (host) return `http://${host}:4000`;
      } catch {
        // Fallback to production URL below
      }
    }
  }
  return PRODUCTION_API_URL;
}

export default function App() {
  const [baseUrl] = useState(getDefaultApiUrl);
  const [webBaseUrl, setWebBaseUrl] = useState(() => {
    if (process.env.EXPO_PUBLIC_WEB_URL) {
      return process.env.EXPO_PUBLIC_WEB_URL.replace(/\/+$/, '');
    }
    return __DEV__
      ? getDefaultApiUrl().replace(':4000', ':3000')
      : PRODUCTION_WEB_URL;
  });
  const [restaurantCode, setRestaurantCode] = useState('RST-1001');
  const [email, setEmail] = useState('owner@brewhaven.cafe');
  const [password, setPassword] = useState('password123');
  const [loginError, setLoginError] = useState<string | null>(null);

  const [session, setSession] = useState<{
    token: string;
    restaurant: RestaurantBranding;
    ownerName: string;
  } | null>(null);

  const [tab, setTab] = useState<MobileTab>('orders');
  const [orderView, setOrderView] = useState<OrderViewFilter>('current');
  const [orders, setOrders] = useState<OrderDTO[]>([]);
  const [tables, setTables] = useState<DiningTableDTO[]>([]);
  const [categories, setCategories] = useState<MenuCategoryDTO[]>([]);
  const [items, setItems] = useState<MenuItemDTO[]>([]);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newItemCategoryId, setNewItemCategoryId] = useState('');
  const [menuFilterCatId, setMenuFilterCatId] = useState<string>('ALL');
  const [newItemName, setNewItemName] = useState('');
  const [newItemDesc, setNewItemDesc] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [newItemVeg, setNewItemVeg] = useState(true);
  const [period, setPeriod] = useState<AnalyticsPeriod>('daily');
  const [orderDate, setOrderDate] = useState('');
  const [orderDateInput, setOrderDateInput] = useState('');
  const [analyticsDateFilter, setAnalyticsDateFilter] = useState<DateFilterParams>({});
  const [analyticsDateInput, setAnalyticsDateInput] = useState('');
  const [analytics, setAnalytics] = useState<AnalyticsSummaryDTO | null>(null);
  const [streaks, setStreaks] = useState<CustomerStreakDTO[]>([]);
  const [notifications, setNotifications] = useState<MobileNotificationItem[]>([]);
  const [notifCenterOpen, setNotifCenterOpen] = useState(false);
  const [popupOrder, setPopupOrder] = useState<OrderDTO | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<OrderDTO | null>(null);
  const [payoutOpen, setPayoutOpen] = useState(false);
  const [upiInput, setUpiInput] = useState('');
  const [upiQrUrlInput, setUpiQrUrlInput] = useState('');
  const [accountPausedMsg, setAccountPausedMsg] = useState<string | null>(null);

  const loadAll = useCallback(
    async (
      token: string,
      activePeriod: AnalyticsPeriod,
      oDate: string,
      aFilter: DateFilterParams,
    ) => {
      try {
        const [o, t, m, a, s] = await Promise.all([
          mobileApi.getOrders(baseUrl, token, oDate ? { date: oDate } : undefined),
          mobileApi.getTables(baseUrl, token),
          mobileApi.getMenu(baseUrl, token),
          mobileApi.getAnalytics(baseUrl, token, activePeriod, aFilter),
          mobileApi.getStreaks(baseUrl, token),
        ]);
        setOrders(o.orders);
        setTables(t.tables);
        setCategories(m.categories);
        setItems(m.items);
        setNewItemCategoryId((prev) => prev || m.categories[0]?.id || '');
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
    [baseUrl],
  );

  useEffect(() => {
    if (!session) return;
    void loadAll(session.token, period, orderDate, analyticsDateFilter);
  }, [session, period, orderDate, analyticsDateFilter, loadAll]);

  useEffect(() => {
    if (!session) return;

    void registerForPushToken().then((pushToken) => {
      if (pushToken) {
        void mobileApi.registerDevice(baseUrl, session.token, pushToken);
      }
    });

    const socket = io(baseUrl, { transports: ['websocket', 'polling'] });
    socket.on('connect', () => {
      socket.emit(SOCKET_EVENTS.JOIN_RESTAURANT, session.restaurant.id);
    });

    socket.on(SOCKET_EVENTS.ORDER_CREATED, (newOrder: OrderDTO) => {
      setOrders((prev) => [newOrder, ...prev.filter((o) => o.id !== newOrder.id)]);
      const title = `New Order — Table #${newOrder.tableNumber}`;
      const body = `${newOrder.customerName} (${newOrder.adultsCount}A, ${newOrder.childrenCount}C) • ${newOrder.paymentSource}`;
      void showLocalOrderNotification(title, body);
      setPopupOrder(newOrder);
      setNotifications((prev) => [
        {
          id: `${newOrder.id}-${Date.now()}`,
          order: newOrder,
          title,
          body,
          time: new Date().toLocaleTimeString(),
          read: false,
        },
        ...prev,
      ]);
      void mobileApi
        .getAnalytics(baseUrl, session.token, period, analyticsDateFilter)
        .then(setAnalytics);
    });

    socket.on(SOCKET_EVENTS.ORDER_UPDATED, (updated: OrderDTO) => {
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    });

    socket.on(SOCKET_EVENTS.TABLE_UPDATED, (updatedTable: DiningTableDTO) => {
      setTables((prev) =>
        prev.map((t) => (t.id === updatedTable.id ? updatedTable : t)),
      );
    });

    socket.on(SOCKET_EVENTS.STREAK_UPDATED, () => {
      void mobileApi
        .getStreaks(baseUrl, session.token)
        .then((res) => setStreaks(res.streaks));
    });

    socket.on(SOCKET_EVENTS.MENU_UPDATED, () => {
      void mobileApi.getMenu(baseUrl, session.token).then((m) => {
        setCategories(m.categories);
        setItems(m.items);
      });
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
          void loadAll(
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
  }, [baseUrl, session, period, analyticsDateFilter, loadAll]);

  async function handleLogin() {
    setLoginError(null);
    const cleanedUrl = baseUrl.trim().replace(/\/+$/, '');
    try {
      const res = await loginMobileOwner(cleanedUrl, {
        restaurantCode: restaurantCode.trim().toUpperCase(),
        email: email.trim(),
        password,
      });
      setSession({
        token: res.token,
        restaurant: res.restaurant,
        ownerName: res.owner.name,
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Check User ID, Gmail ID & password';
      setLoginError(msg);
      Alert.alert('Sign In Failed', msg);
    }
  }

  if (!session) {
    return (
      <SafeAreaView style={styles.loginContainer}>
        <StatusBar style="light" />
        <View style={styles.loginCard}>
          <Text style={styles.title}>CafeQR Owner Mobile</Text>
          <Text style={styles.subtitle}>
            Sign in with your User ID, Gmail ID, and Password
          </Text>

          <Text style={styles.label}>User ID (Restaurant ID)</Text>
          <TextInput
            value={restaurantCode}
            onChangeText={(v) => setRestaurantCode(v.toUpperCase())}
            placeholder="e.g. RST-1001"
            style={styles.input}
            autoCapitalize="characters"
          />

          <Text style={styles.label}>Gmail / Email ID</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="e.g. owner@gmail.com"
            keyboardType="email-address"
            style={styles.input}
            autoCapitalize="none"
          />

          <Text style={styles.label}>Password</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            style={styles.input}
          />

          {loginError && (
            <Text style={{ color: '#b91c1c', fontSize: 12, marginTop: 10 }}>
              {loginError}
            </Text>
          )}

          <TouchableOpacity style={styles.primaryBtn} onPress={() => void handleLogin()}>
            <Text style={styles.primaryBtnText}>Connect Mobile App</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (accountPausedMsg) {
    return (
      <SafeAreaView style={styles.loginContainer}>
        <StatusBar style="light" />
        <View style={styles.loginCard}>
          <Text
            style={{
              color: '#be123c',
              fontSize: 12,
              fontWeight: '700',
              textTransform: 'uppercase',
            }}
          >
            Subscription Paused
          </Text>
          <Text style={[styles.title, { marginTop: 6 }]}>
            {session.restaurant.name}
          </Text>
          <Text style={[styles.subtitle, { marginTop: 8, color: '#334155' }]}>
            {accountPausedMsg}
          </Text>
          <Text style={{ fontSize: 12, color: '#64748b', marginTop: 8 }}>
            All your menus, tables, orders, receipts, and streaks are safely preserved and will resume as usual once activated.
          </Text>
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() =>
              void loadAll(session.token, period, orderDate, analyticsDateFilter)
            }
          >
            <Text style={styles.primaryBtnText}>Check Status Again</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={{
              marginTop: 10,
              paddingVertical: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: '#cbd5e1',
              alignItems: 'center',
            }}
            onPress={() => {
              setAccountPausedMsg(null);
              setSession(null);
            }}
          >
            <Text style={{ color: '#334155', fontWeight: '600' }}>
              Switch Restaurant
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const { restaurant, token } = session;
  const currentOrders = orders.filter(
    (o) => o.orderStatus !== 'COMPLETED' && o.orderStatus !== 'CANCELLED',
  );
  const completedOrders = orders.filter(
    (o) => o.orderStatus === 'COMPLETED' || o.orderStatus === 'CANCELLED',
  );
  const visibleOrders =
    orderView === 'current'
      ? currentOrders
      : orderView === 'completed'
        ? completedOrders
        : orders;
  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      <View style={[styles.header, { backgroundColor: restaurant.primaryColor }]}>
        <View>
          <Text style={styles.headerTitle}>{restaurant.name}</Text>
          <Text style={styles.headerSub}>
            Mobile App • ID: {restaurant.restaurantCode}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <TouchableOpacity
            onPress={() => {
              setUpiInput(restaurant.ownerUpiId || '');
              setUpiQrUrlInput(restaurant.ownerUpiQrUrl || '');
              setPayoutOpen(true);
            }}
            style={styles.logoutBtn}
          >
            <Text style={styles.logoutText}>UPI/QR</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setNotifCenterOpen(true)}
            style={styles.logoutBtn}
          >
            <Text style={styles.logoutText}>
              Alerts{unreadCount > 0 ? ` (${unreadCount})` : ''}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setSession(null)} style={styles.logoutBtn}>
            <Text style={styles.logoutText}>Switch</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Owner UPI & QR Details Modal */}
      <Modal
        visible={payoutOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPayoutOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.title}>Owner UPI &amp; QR Details</Text>
              <TouchableOpacity onPress={() => setPayoutOpen(false)}>
                <Text style={styles.etaChipText}>Close</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 420 }}>
              <Text style={styles.mutedText}>
                Customers pay directly to your UPI ID or your Owner UPI QR code.
              </Text>
              <Text style={styles.label}>Owner UPI ID</Text>
              <TextInput
                value={upiInput}
                onChangeText={setUpiInput}
                placeholder="e.g. yourcafe@okbizaxis"
                autoCapitalize="none"
                style={styles.input}
              />
              <Text style={styles.label}>Custom Owner UPI QR Image URL (optional)</Text>
              <TextInput
                value={upiQrUrlInput}
                onChangeText={setUpiQrUrlInput}
                placeholder="Paste QR image URL or leave blank to auto-generate"
                autoCapitalize="none"
                style={styles.input}
              />
              {(upiQrUrlInput.trim() || upiInput.trim()) ? (
                <View style={{ alignItems: 'center', marginVertical: 8 }}>
                  <Image
                    source={{
                      uri:
                        upiQrUrlInput.trim() &&
                        !upiQrUrlInput.trim().startsWith('upi://pay')
                          ? upiQrUrlInput.trim()
                          : `${baseUrl}/api/public/restaurants/${encodeURIComponent(restaurant.slug)}/upi-qr.png?t=${Date.now()}`,
                    }}
                    style={{ width: 130, height: 130, borderRadius: 10 }}
                    resizeMode="contain"
                  />
                  {upiQrUrlInput.trim() ? (
                    <TouchableOpacity
                      onPress={() => setUpiQrUrlInput('')}
                      style={{ marginTop: 6 }}
                    >
                      <Text style={{ color: '#b91c1c', fontWeight: '700', fontSize: 12 }}>
                        Clear Custom QR
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : null}
              <TouchableOpacity
                style={styles.greenBtn}
                onPress={() =>
                  void mobileApi
                    .updatePayoutSettings(baseUrl, token, {
                      ownerUpiId: upiInput.trim(),
                      ownerUpiQrUrl: upiQrUrlInput.trim(),
                    })
                    .then((res) => {
                      setSession((prev) =>
                        prev ? { ...prev, restaurant: res.restaurant } : prev,
                      );
                      setPayoutOpen(false);
                      Alert.alert('Saved', 'UPI & QR details updated.');
                    })
                }
              >
                <Text style={styles.greenBtnText}>Save UPI &amp; QR Details</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Notification Center Modal */}
      <Modal
        visible={notifCenterOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setNotifCenterOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.title}>Notification Center</Text>
              <TouchableOpacity onPress={() => setNotifCenterOpen(false)}>
                <Text style={styles.etaChipText}>Close</Text>
              </TouchableOpacity>
            </View>
            <View style={[styles.etaRow, { marginBottom: 10 }]}>
              <TouchableOpacity
                style={styles.etaChip}
                onPress={() =>
                  setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
                }
              >
                <Text style={styles.etaChipText}>Mark All Read</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.etaChip}
                onPress={() => setNotifications([])}
              >
                <Text style={styles.etaChipText}>Clear All</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 340 }}>
              {notifications.length === 0 ? (
                <Text style={styles.mutedText}>No order notifications yet.</Text>
              ) : (
                notifications.map((item) => (
                  <TouchableOpacity
                    key={item.id}
                    onPress={() => {
                      setNotifications((prev) =>
                        prev.map((n) =>
                          n.id === item.id ? { ...n, read: true } : n,
                        ),
                      );
                      setTab('orders');
                      setOrderView('current');
                      setNotifCenterOpen(false);
                    }}
                    style={[
                      styles.card,
                      {
                        marginBottom: 8,
                        backgroundColor: item.read ? '#fafaf9' : '#fffbeb',
                      },
                    ]}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={{ fontWeight: '800', fontSize: 13 }}>
                        {item.title}
                      </Text>
                      <Text style={styles.mutedText}>{item.time}</Text>
                    </View>
                    <Text style={styles.mutedText}>{item.body}</Text>
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* On-Screen Incoming Order Popup Modal */}
      <Modal
        visible={Boolean(popupOrder)}
        transparent
        animationType="fade"
        onRequestClose={() => setPopupOrder(null)}
      >
        {popupOrder && (
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={styles.rowBetween}>
                <Text style={styles.badgeDark}>
                  NEW ORDER • TABLE #{popupOrder.tableNumber}
                </Text>
                <TouchableOpacity onPress={() => setPopupOrder(null)}>
                  <Text style={styles.etaChipText}>Dismiss</Text>
                </TouchableOpacity>
              </View>

              <Text style={[styles.title, { marginTop: 10 }]}>
                {popupOrder.customerName} • {popupOrder.customerMobile}
              </Text>
              <Text style={styles.mutedText}>
                Adults: {popupOrder.adultsCount} • Children:{' '}
                {popupOrder.childrenCount}
              </Text>
              <Text
                style={[
                  popupOrder.paymentSource === 'CASH'
                    ? styles.badgeCash
                    : styles.badgeOnline,
                  { alignSelf: 'flex-start', marginTop: 8 },
                ]}
              >
                {popupOrder.paymentSource === 'CASH'
                  ? 'CASH • COLLECT AT TABLE'
                  : 'ONLINE • PAID'}
              </Text>

              <View style={styles.divider} />
              {popupOrder.items.map((item) => (
                <Text key={item.id} style={styles.itemLine}>
                  {item.quantity} × {item.name} —{' '}
                  {formatCurrency(
                    item.unitPrice * item.quantity,
                    restaurant.currencySymbol,
                  )}
                </Text>
              ))}
              <Text style={styles.totalLine}>
                Total:{' '}
                {formatCurrency(
                  popupOrder.totalAmount,
                  restaurant.currencySymbol,
                )}
              </Text>

              <Text style={[styles.label, { marginTop: 12 }]}>
                Accept & Send Prep Time (ETA):
              </Text>
              <View style={styles.etaRow}>
                {[10, 15, 20, 30].map((mins) => (
                  <TouchableOpacity
                    key={mins}
                    style={styles.etaChip}
                    onPress={() =>
                      void mobileApi
                        .sendEta(baseUrl, token, popupOrder.id, mins)
                        .then((res) => {
                          setOrders((prev) =>
                            prev.map((o) =>
                              o.id === popupOrder.id ? res.order : o,
                            ),
                          );
                          setPopupOrder(null);
                        })
                    }
                  >
                    <Text style={styles.etaChipText}>{mins} min</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TouchableOpacity
                style={styles.greenBtn}
                onPress={() => {
                  setTab('orders');
                  setOrderView('current');
                  setPopupOrder(null);
                }}
              >
                <Text style={styles.greenBtnText}>View in Current Orders</Text>
              </TouchableOpacity>

              {popupOrder.paymentStatus === 'PAID' && (
                <View style={[styles.etaRow, { marginTop: 10 }]}>
                  <TouchableOpacity
                    style={styles.etaChip}
                    onPress={() => {
                      const cleanApi = baseUrl.trim().replace(/\/+$/, '');
                      const url = `${cleanApi}/api/owner/orders/${popupOrder.id}/receipt?download=1&token=${encodeURIComponent(token)}`;
                      void Linking.openURL(url);
                    }}
                  >
                    <Text style={styles.etaChipText}>Download Receipt</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.etaChip}
                    onPress={() => {
                      setReceiptOrder(popupOrder);
                      setPopupOrder(null);
                    }}
                  >
                    <Text style={styles.etaChipText}>View Receipt</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        )}
      </Modal>

      {/* Paid Order Receipt Modal */}
      <Modal
        visible={Boolean(receiptOrder)}
        transparent
        animationType="fade"
        onRequestClose={() => setReceiptOrder(null)}
      >
        {receiptOrder && (
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={styles.rowBetween}>
                <Text style={styles.badgeOnline}>ORDER RECEIPT • PAID</Text>
                <TouchableOpacity onPress={() => setReceiptOrder(null)}>
                  <Text style={styles.etaChipText}>Close</Text>
                </TouchableOpacity>
              </View>
              <Text style={[styles.title, { marginTop: 10 }]}>
                {restaurant.name}
              </Text>
              <Text style={styles.mutedText}>
                Invoice No. {getOrderInvoiceNumber(receiptOrder, restaurant.name)} • Table #
                {receiptOrder.tableNumber}
              </Text>
              <Text style={styles.mutedText}>
                {receiptOrder.customerName} ({receiptOrder.customerMobile}) •{' '}
                {receiptOrder.adultsCount}A, {receiptOrder.childrenCount}C
              </Text>
              <Text style={styles.mutedText}>
                Method:{' '}
                {receiptOrder.paymentMethodDetail || receiptOrder.paymentSource}
              </Text>
              {receiptOrder.razorpayPaymentId && (
                <Text style={styles.mutedText}>
                  Txn ID: {receiptOrder.razorpayPaymentId}
                </Text>
              )}
              <View style={styles.divider} />
              {receiptOrder.items.map((item) => (
                <Text key={item.id} style={styles.itemLine}>
                  {item.quantity} × {item.name} —{' '}
                  {formatCurrency(
                    item.unitPrice * item.quantity,
                    restaurant.currencySymbol,
                  )}
                </Text>
              ))}
              <Text style={styles.totalLine}>
                Total Paid:{' '}
                {formatCurrency(
                  receiptOrder.totalAmount,
                  restaurant.currencySymbol,
                )}
              </Text>

              <View style={[styles.etaRow, { marginTop: 14 }]}>
                <TouchableOpacity
                  style={styles.etaChip}
                  onPress={() => {
                    const cleanApi = baseUrl.trim().replace(/\/+$/, '');
                    const url = `${cleanApi}/api/owner/orders/${receiptOrder.id}/receipt?download=1&token=${encodeURIComponent(token)}`;
                    void Linking.openURL(url);
                  }}
                >
                  <Text style={styles.etaChipText}>Download Receipt</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.etaChip}
                  onPress={() => {
                    const lines = receiptOrder.items
                      .map(
                        (i) =>
                          `${i.quantity}x ${i.name} - ${formatCurrency(
                            i.unitPrice * i.quantity,
                            restaurant.currencySymbol,
                          )}`,
                      )
                      .join('\n');
                    void Share.share({
                      message: `${restaurant.name} (${restaurant.restaurantCode})\nInvoice No. ${getOrderInvoiceNumber(receiptOrder, restaurant.name)} • Table #${receiptOrder.tableNumber}\nGuest: ${receiptOrder.customerName} (${receiptOrder.customerMobile})\nMethod: ${receiptOrder.paymentMethodDetail || receiptOrder.paymentSource}\n${lines}\nTotal Paid: ${formatCurrency(receiptOrder.totalAmount, restaurant.currencySymbol)}`,
                    });
                  }}
                >
                  <Text style={styles.etaChipText}>Share Receipt</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}
      </Modal>

      <View style={styles.tabBar}>
        {(
          [
            ['orders', 'Orders'],
            ['tables', 'QRs'],
            ['menu', 'Menu'],
            ['analytics', 'Stats'],
            ['streaks', 'Streaks'],
          ] as Array<[MobileTab, string]>
        ).map(([key, label]) => (
          <TouchableOpacity
            key={key}
            onPress={() => setTab(key)}
            style={[styles.tabBtn, tab === key && styles.tabBtnActive]}
          >
            <Text
              style={[styles.tabText, tab === key && styles.tabTextActive]}
            >
              {label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView contentContainerStyle={styles.scrollBody}>
        {tab === 'orders' && (
          <View style={styles.card}>
            <Text style={styles.label}>Order Status View</Text>
            <View style={[styles.etaRow, { marginBottom: 8 }]}>
              {(
                [
                  ['current', `Current (${currentOrders.length})`],
                  ['completed', `Completed (${completedOrders.length})`],
                  ['all', `All (${orders.length})`],
                ] as Array<[OrderViewFilter, string]>
              ).map(([key, label]) => (
                <TouchableOpacity
                  key={key}
                  style={[
                    styles.tabBtn,
                    orderView === key && styles.tabBtnActive,
                  ]}
                  onPress={() => setOrderView(key)}
                >
                  <Text
                    style={[
                      styles.tabText,
                      orderView === key && styles.tabTextActive,
                    ]}
                  >
                    {label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.label}>Filter Orders by Date</Text>
            <View style={styles.etaRow}>
              <TouchableOpacity
                style={styles.etaChip}
                onPress={() => {
                  setOrderDate('');
                  setOrderDateInput('');
                }}
              >
                <Text style={styles.etaChipText}>All</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.etaChip}
                onPress={() => {
                  const t = isoDateOffset(0);
                  setOrderDate(t);
                  setOrderDateInput(t);
                }}
              >
                <Text style={styles.etaChipText}>Today</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.etaChip}
                onPress={() => {
                  const y = isoDateOffset(-1);
                  setOrderDate(y);
                  setOrderDateInput(y);
                }}
              >
                <Text style={styles.etaChipText}>Yesterday</Text>
              </TouchableOpacity>
            </View>
            <View style={[styles.etaRow, { alignItems: 'center' }]}>
              <TextInput
                value={orderDateInput}
                onChangeText={setOrderDateInput}
                placeholder="YYYY-MM-DD"
                style={[styles.input, { flex: 1, marginTop: 0 }]}
              />
              <TouchableOpacity
                style={styles.etaChip}
                onPress={() => setOrderDate(orderDateInput.trim())}
              >
                <Text style={styles.etaChipText}>Apply</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {tab === 'orders' && visibleOrders.length === 0 && (
          <View style={styles.card}>
            <Text style={styles.mutedText}>
              {orderView === 'current'
                ? 'No current active orders right now. New table QR orders will pop up on screen automatically.'
                : 'No orders match this filter.'}
            </Text>
          </View>
        )}

        {tab === 'orders' &&
          visibleOrders.map((order) => (
            <View key={order.id} style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.badgeDark}>Table #{order.tableNumber}</Text>
                <Text
                  style={
                    order.paymentSource === 'CASH'
                      ? styles.badgeCash
                      : styles.badgeOnline
                  }
                >
                  {order.paymentSource === 'CASH'
                    ? order.paymentStatus === 'PAID'
                      ? 'CASH PAID'
                      : 'CASH (COLLECT)'
                    : order.paymentStatus === 'PAID'
                      ? `${order.paymentMethodDetail || 'UPI (Razorpay)'} PAID`
                      : `${order.paymentMethodDetail || 'UPI QR'} VERIFY`}
                </Text>
              </View>

              <Text style={styles.cardTitle}>
                {order.customerName} • {order.customerMobile}
              </Text>
              <Text style={styles.mutedText}>
                Adults: {order.adultsCount} • Children: {order.childrenCount} •{' '}
                {order.orderStatus}
                {order.etaMinutes ? ` • ETA ${order.etaMinutes}m` : ''}
              </Text>

              <View style={styles.divider} />
              {order.items.map((item) => (
                <Text key={item.id} style={styles.itemLine}>
                  {item.quantity} × {item.name} —{' '}
                  {formatCurrency(
                    item.unitPrice * item.quantity,
                    restaurant.currencySymbol,
                  )}
                </Text>
              ))}
              <Text style={styles.totalLine}>
                Total: {formatCurrency(order.totalAmount, restaurant.currencySymbol)}
              </Text>

              {order.orderStatus !== 'COMPLETED' && (
                <>
                  <View style={styles.etaRow}>
                    {[10, 15, 20, 30].map((mins) => (
                      <TouchableOpacity
                        key={mins}
                        style={styles.etaChip}
                        onPress={() =>
                          void mobileApi
                            .sendEta(baseUrl, token, order.id, mins)
                            .then((res) =>
                              setOrders((prev) =>
                                prev.map((o) =>
                                  o.id === order.id ? res.order : o,
                                ),
                              ),
                            )
                        }
                      >
                        <Text style={styles.etaChipText}>ETA {mins}m</Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <TouchableOpacity
                    style={styles.greenBtn}
                    onPress={() => {
                      const action =
                        order.paymentStatus === 'PENDING'
                          ? mobileApi.markCashPaid(baseUrl, token, order.id)
                          : mobileApi.updateStatus(
                              baseUrl,
                              token,
                              order.id,
                              'COMPLETED',
                            );
                      void action.then((res) =>
                        setOrders((prev) =>
                          prev.map((o) => (o.id === order.id ? res.order : o)),
                        ),
                      );
                    }}
                  >
                    <Text style={styles.greenBtnText}>
                      {order.paymentStatus === 'PENDING'
                        ? 'Cash Collected & Free Table'
                        : 'Complete & Free Table'}
                    </Text>
                  </TouchableOpacity>
                </>
              )}

              {order.paymentStatus === 'PAID' && (
                <View style={[styles.etaRow, { marginTop: 8 }]}>
                  <TouchableOpacity
                    style={styles.etaChip}
                    onPress={() => setReceiptOrder(order)}
                  >
                    <Text style={styles.etaChipText}>View Paid Receipt</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.etaChip}
                    onPress={() => {
                      const cleanApi = baseUrl.trim().replace(/\/+$/, '');
                      const url = `${cleanApi}/api/owner/orders/${order.id}/receipt?download=1&token=${encodeURIComponent(token)}`;
                      void Linking.openURL(url);
                    }}
                  >
                    <Text style={styles.etaChipText}>Download Receipt</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ))}

        {tab === 'menu' && (
          <View style={{ gap: 12 }}>
            <View style={styles.card}>
              <Text style={styles.title}>Add Category</Text>
              <View style={[styles.etaRow, { alignItems: 'center' }]}>
                <TextInput
                  value={newCategoryName}
                  onChangeText={setNewCategoryName}
                  placeholder="e.g. Shakes & Desserts"
                  style={[styles.input, { flex: 1, marginTop: 0 }]}
                />
                <TouchableOpacity
                  style={styles.etaChip}
                  onPress={() => {
                    const cat = newCategoryName.trim();
                    if (!cat) return;
                    void mobileApi
                      .createCategory(baseUrl, token, cat)
                      .then((res) => {
                        setCategories((prev) => [...prev, res.category]);
                        setNewItemCategoryId(res.category.id);
                        setNewCategoryName('');
                      });
                  }}
                >
                  <Text style={styles.etaChipText}>+ Save</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.title}>Add Your Own Menu Item</Text>
              <Text style={styles.label}>Category</Text>
              <View style={styles.etaRow}>
                {categories.map((cat) => (
                  <TouchableOpacity
                    key={cat.id}
                    style={[
                      styles.etaChip,
                      (newItemCategoryId || categories[0]?.id) === cat.id && {
                        backgroundColor: restaurant.primaryColor,
                        borderColor: restaurant.primaryColor,
                      },
                    ]}
                    onPress={() => {
                      setNewItemCategoryId(cat.id);
                      setMenuFilterCatId(cat.id);
                    }}
                  >
                    <Text
                      style={[
                        styles.etaChipText,
                        (newItemCategoryId || categories[0]?.id) === cat.id && {
                          color: '#fff',
                        },
                      ]}
                    >
                      {cat.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.label}>Item Name *</Text>
              <TextInput
                value={newItemName}
                onChangeText={setNewItemName}
                placeholder="e.g. Oreo Cold Shake"
                style={styles.input}
              />

              <Text style={styles.label}>Price ({restaurant.currencySymbol}) *</Text>
              <TextInput
                value={newItemPrice}
                onChangeText={setNewItemPrice}
                placeholder="e.g. 180"
                keyboardType="numeric"
                style={styles.input}
              />

              <Text style={styles.label}>Description</Text>
              <TextInput
                value={newItemDesc}
                onChangeText={setNewItemDesc}
                placeholder="Short description"
                style={styles.input}
              />

              <View style={[styles.etaRow, { alignItems: 'center', marginTop: 12 }]}>
                <TouchableOpacity
                  style={[
                    styles.etaChip,
                    newItemVeg && {
                      backgroundColor: '#dcfce7',
                      borderColor: '#16a34a',
                    },
                  ]}
                  onPress={() => setNewItemVeg(true)}
                >
                  <Text style={styles.etaChipText}>Veg</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.etaChip,
                    !newItemVeg && {
                      backgroundColor: '#fee2e2',
                      borderColor: '#dc2626',
                    },
                  ]}
                  onPress={() => setNewItemVeg(false)}
                >
                  <Text style={styles.etaChipText}>Non-Veg</Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={styles.greenBtn}
                onPress={() => {
                  const chosenCat = newItemCategoryId || categories[0]?.id;
                  const priceNum = Number(newItemPrice);
                  if (!chosenCat || !newItemName.trim() || !(priceNum > 0)) {
                    Alert.alert(
                      'Missing Details',
                      'Please select a category and enter a valid item name and price.',
                    );
                    return;
                  }
                  void mobileApi
                    .createItem(baseUrl, token, {
                      categoryId: chosenCat,
                      name: newItemName.trim(),
                      description: newItemDesc.trim(),
                      price: priceNum,
                      isVeg: newItemVeg,
                    })
                    .then((res) => {
                      setItems((prev) => [...prev, res.item]);
                      setNewItemName('');
                      setNewItemDesc('');
                      setNewItemPrice('');
                    });
                }}
              >
                <Text style={styles.greenBtnText}>+ Add Item to Menu</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.card}>
              <Text style={styles.title}>Menu Items by Category</Text>
              <View style={[styles.etaRow, { marginTop: 8 }]}>
                <TouchableOpacity
                  style={[
                    styles.etaChip,
                    menuFilterCatId === 'ALL' && {
                      backgroundColor: restaurant.primaryColor,
                      borderColor: restaurant.primaryColor,
                    },
                  ]}
                  onPress={() => setMenuFilterCatId('ALL')}
                >
                  <Text
                    style={[
                      styles.etaChipText,
                      menuFilterCatId === 'ALL' && { color: '#fff' },
                    ]}
                  >
                    All ({items.length})
                  </Text>
                </TouchableOpacity>
                {categories.map((cat) => {
                  const catCount = items.filter((m) => m.categoryId === cat.id).length;
                  const active = menuFilterCatId === cat.id;
                  return (
                    <TouchableOpacity
                      key={cat.id}
                      style={[
                        styles.etaChip,
                        active && {
                          backgroundColor: restaurant.primaryColor,
                          borderColor: restaurant.primaryColor,
                        },
                      ]}
                      onPress={() => {
                        setMenuFilterCatId(cat.id);
                        setNewItemCategoryId(cat.id);
                      }}
                    >
                      <Text style={[styles.etaChipText, active && { color: '#fff' }]}>
                        {cat.name} ({catCount})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {(() => {
              const filteredItems = items.filter(
                (item) => menuFilterCatId === 'ALL' || item.categoryId === menuFilterCatId,
              );
              if (filteredItems.length === 0) {
                return (
                  <View style={styles.card}>
                    <Text style={styles.mutedText}>
                      No items in this category yet. Add one above or tap All.
                    </Text>
                  </View>
                );
              }
              return filteredItems.map((item) => (
                <View key={item.id} style={[styles.card, styles.rowBetween]}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={styles.cardTitle}>
                      {item.isVeg ? '🟢' : '🔴'} {item.name}
                    </Text>
                    <Text style={styles.mutedText}>
                      {formatCurrency(item.price, restaurant.currencySymbol)}
                      {item.description ? ` • ${item.description}` : ''}
                    </Text>
                  </View>
                  <View style={{ gap: 6, alignItems: 'flex-end' }}>
                    <TouchableOpacity
                      style={item.inStock ? styles.badgeOnline : styles.badgeCash}
                      onPress={() =>
                        void mobileApi
                          .toggleStock(baseUrl, token, item.id, !item.inStock)
                          .then((res) =>
                            setItems((prev) =>
                              prev.map((m) => (m.id === item.id ? res.item : m)),
                            ),
                          )
                      }
                    >
                      <Text style={styles.stockText}>
                        {item.inStock ? 'In Stock' : 'Out of Stock'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() =>
                        void mobileApi
                          .deleteItem(baseUrl, token, item.id)
                          .then(() =>
                            setItems((prev) => prev.filter((m) => m.id !== item.id)),
                          )
                      }
                    >
                      <Text style={{ color: '#dc2626', fontSize: 11, fontWeight: '700' }}>
                        Delete
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ));
            })()}
          </View>
        )}

        {tab === 'analytics' && (
          <View style={{ gap: 12 }}>
            <View style={styles.etaRow}>
              {(['daily', 'monthly', 'yearly'] as AnalyticsPeriod[]).map((p) => (
                <TouchableOpacity
                  key={p}
                  onPress={() => setPeriod(p)}
                  style={[styles.tabBtn, period === p && styles.tabBtnActive]}
                >
                  <Text
                    style={[
                      styles.tabText,
                      period === p && styles.tabTextActive,
                    ]}
                  >
                    {p.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.card}>
              <Text style={styles.label}>Date Filter (YYYY-MM-DD)</Text>
              <View style={styles.etaRow}>
                <TouchableOpacity
                  style={styles.etaChip}
                  onPress={() => {
                    setAnalyticsDateFilter({});
                    setAnalyticsDateInput('');
                  }}
                >
                  <Text style={styles.etaChipText}>Current</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.etaChip}
                  onPress={() => {
                    const t = isoDateOffset(0);
                    setAnalyticsDateFilter({ date: t });
                    setAnalyticsDateInput(t);
                  }}
                >
                  <Text style={styles.etaChipText}>Today</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.etaChip}
                  onPress={() => {
                    const y = isoDateOffset(-1);
                    setAnalyticsDateFilter({ date: y });
                    setAnalyticsDateInput(y);
                  }}
                >
                  <Text style={styles.etaChipText}>Yesterday</Text>
                </TouchableOpacity>
              </View>
              <View style={[styles.etaRow, { alignItems: 'center' }]}>
                <TextInput
                  value={analyticsDateInput}
                  onChangeText={setAnalyticsDateInput}
                  placeholder="YYYY-MM-DD"
                  style={[styles.input, { flex: 1, marginTop: 0 }]}
                />
                <TouchableOpacity
                  style={styles.etaChip}
                  onPress={() => {
                    const val = analyticsDateInput.trim();
                    setAnalyticsDateFilter(val ? { date: val } : {});
                  }}
                >
                  <Text style={styles.etaChipText}>Apply</Text>
                </TouchableOpacity>
              </View>
            </View>

            {analytics && (
              <MobileAnalyticsCharts
                summary={analytics}
                currencySymbol={restaurant.currencySymbol}
                primaryColor={restaurant.primaryColor}
              />
            )}
          </View>
        )}

        {tab === 'tables' && (
          <View style={{ gap: 12 }}>
            <View style={styles.card}>
              <Text style={styles.title}>Table QR Codes & Paper Print</Text>
              <Text style={styles.mutedText}>
                Print QR codes on paper so customers scan with any camera
              </Text>
              <Text style={styles.label}>Customer Website URL</Text>
              <TextInput
                value={webBaseUrl}
                onChangeText={setWebBaseUrl}
                style={styles.input}
                autoCapitalize="none"
              />
              <View style={[styles.etaRow, { marginTop: 12 }]}>
                <TouchableOpacity
                  style={styles.etaChip}
                  onPress={() => {
                    const cleanWeb = webBaseUrl.trim().replace(/\/+$/, '');
                    const cleanApi = baseUrl.trim().replace(/\/+$/, '');
                    const printUrl = `${cleanApi}/api/public/restaurants/${encodeURIComponent(
                      restaurant.slug,
                    )}/print-qrs?webBase=${encodeURIComponent(cleanWeb)}`;
                    void Linking.openURL(printUrl);
                  }}
                >
                  <Text style={styles.etaChipText}>Print All Tables on Paper</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.etaChip}
                  onPress={() =>
                    void mobileApi.addTable(baseUrl, token).then((res) =>
                      setTables((prev) => [...prev, res.table]),
                    )
                  }
                >
                  <Text style={styles.etaChipText}>+ Add Table</Text>
                </TouchableOpacity>
              </View>
            </View>

            {tables.map((t) => {
              const cleanWeb = webBaseUrl.trim().replace(/\/+$/, '');
              const cleanApi = baseUrl.trim().replace(/\/+$/, '');
              const tableUrl = `${cleanWeb}/r/${restaurant.slug}/t/${t.tableNumber}`;
              const printUrl = `${cleanApi}/api/public/restaurants/${encodeURIComponent(
                restaurant.slug,
              )}/print-qrs?webBase=${encodeURIComponent(cleanWeb)}&table=${t.tableNumber}`;
              const isReserved = t.status === 'RESERVED';

              return (
                <View key={t.id} style={styles.card}>
                  <View style={[styles.rowBetween, { marginBottom: 10 }]}>
                    <Text style={styles.badgeDark}>Table #{t.tableNumber}</Text>
                    <Text
                      style={isReserved ? styles.badgeCash : styles.badgeOnline}
                    >
                      {t.status}
                    </Text>
                  </View>

                  <QrCodeMatrix value={tableUrl} size={148} />

                  <Text
                    style={[
                      styles.mutedText,
                      { textAlign: 'center', marginTop: 8 },
                    ]}
                  >
                    {tableUrl}
                  </Text>

                  <View style={[styles.etaRow, { justifyContent: 'center' }]}>
                    <TouchableOpacity
                      style={styles.etaChip}
                      onPress={() => void Linking.openURL(printUrl)}
                    >
                      <Text style={styles.etaChipText}>Print on Paper</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.etaChip}
                      onPress={() =>
                        void Share.share({
                          message: `${restaurant.name} — Table #${t.tableNumber} QR Link:\n${tableUrl}`,
                        })
                      }
                    >
                      <Text style={styles.etaChipText}>Share Link</Text>
                    </TouchableOpacity>
                    {isReserved && (
                      <TouchableOpacity
                        style={styles.etaChip}
                        onPress={() =>
                          void mobileApi
                            .freeTable(baseUrl, token, t.id)
                            .then((res) =>
                              setTables((prev) =>
                                prev.map((x) =>
                                  x.id === t.id ? res.table : x,
                                ),
                              ),
                            )
                        }
                      >
                        <Text style={styles.etaChipText}>Free Table</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {tab === 'streaks' && (
          <View style={{ gap: 12 }}>
            <Text style={styles.sectionTitle}>Top Regular Customer Streak</Text>
            {streaks.map((s, idx) => (
              <View key={s.id} style={[styles.card, styles.rowBetween]}>
                <View>
                  <Text style={styles.cardTitle}>
                    #{idx + 1} {s.displayName}
                  </Text>
                  <Text style={styles.mutedText}>
                    {s.customerMobile || s.maskedMobile} • {s.totalVisits} visits
                  </Text>
                </View>
                <Text style={styles.badgeCash}>{s.currentStreak}d streak</Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loginContainer: {
    flex: 1,
    backgroundColor: '#1c1917',
    justifyContent: 'center',
    padding: 20,
  },
  loginCard: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 22,
  },
  title: { fontSize: 22, fontWeight: '800', color: '#1c1917' },
  subtitle: { fontSize: 13, color: '#78716c', marginTop: 4, marginBottom: 14 },
  label: { fontSize: 12, fontWeight: '700', color: '#44403c', marginTop: 10 },
  input: {
    borderWidth: 1,
    borderColor: '#d6d3d1',
    borderRadius: 10,
    padding: 10,
    marginTop: 4,
    fontSize: 14,
  },
  primaryBtn: {
    backgroundColor: '#7c2d12',
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
    marginTop: 18,
  },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  container: { flex: 1, backgroundColor: '#f5f5f4' },
  header: {
    padding: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTitle: { color: '#fff', fontSize: 18, fontWeight: '800' },
  headerSub: { color: 'rgba(255,255,255,0.85)', fontSize: 12 },
  logoutBtn: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  logoutText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    padding: 8,
    gap: 6,
    borderBottomWidth: 1,
    borderColor: '#e7e5e4',
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#f5f5f4',
    alignItems: 'center',
  },
  tabBtnActive: { backgroundColor: '#1c1917' },
  tabText: { fontSize: 12, fontWeight: '700', color: '#44403c' },
  tabTextActive: { color: '#fff' },
  scrollBody: { padding: 14, gap: 12 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e7e5e4',
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badgeDark: {
    backgroundColor: '#1c1917',
    color: '#fff',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    fontSize: 12,
    fontWeight: '800',
    overflow: 'hidden',
  },
  badgeCash: {
    backgroundColor: '#fef3c7',
    color: '#92400e',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    fontSize: 11,
    fontWeight: '800',
    overflow: 'hidden',
  },
  badgeOnline: {
    backgroundColor: '#dcfce7',
    color: '#166534',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    fontSize: 11,
    fontWeight: '800',
    overflow: 'hidden',
  },
  cardTitle: { fontSize: 15, fontWeight: '800', color: '#1c1917', marginTop: 6 },
  mutedText: { fontSize: 12, color: '#78716c', marginTop: 2 },
  divider: { height: 1, backgroundColor: '#f5f5f4', marginVertical: 8 },
  itemLine: { fontSize: 13, color: '#44403c', marginBottom: 2 },
  totalLine: { fontSize: 15, fontWeight: '800', marginTop: 6 },
  etaRow: { flexDirection: 'row', gap: 6, marginTop: 10, flexWrap: 'wrap' },
  etaChip: {
    backgroundColor: '#fffbeb',
    borderColor: '#f59e0b',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  etaChipText: { color: '#92400e', fontWeight: '700', fontSize: 12 },
  greenBtn: {
    backgroundColor: '#16a34a',
    borderRadius: 10,
    padding: 10,
    alignItems: 'center',
    marginTop: 10,
  },
  greenBtnText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  stockText: { fontSize: 12, fontWeight: '700' },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: '#1c1917' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: {
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 18,
  },
});
