import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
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
import type {
  AnalyticsPeriod,
  AnalyticsSummaryDTO,
  RestaurantBranding,
} from '@cafe-qr/shared';
import { MobileAnalyticsCharts } from './src/components/MobileAnalyticsCharts';

type AdminRestaurant = RestaurantBranding & {
  counts: { tables: number; orders: number; menuItems: number };
};

interface CreatedResult {
  restaurant: RestaurantBranding;
  websitePath: string;
  ownerEmail: string;
  ownerPassword: string;
}

const THEME_PRESETS = [
  { label: 'Espresso', primary: '#7c2d12', accent: '#f59e0b' },
  { label: 'Emerald', primary: '#064e3b', accent: '#eab308' },
  { label: 'Royal Blue', primary: '#1e3a8a', accent: '#f59e0b' },
  { label: 'Berry', primary: '#881337', accent: '#fbbf24' },
  { label: 'Charcoal', primary: '#1c1917', accent: '#f59e0b' },
];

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
  const [apiUrl] = useState(getDefaultApiUrl);
  const [adminKey, setAdminKey] = useState('super-admin-dev-key');
  const [unlocked, setUnlocked] = useState(false);
  const [tab, setTab] = useState<'create' | 'list'>('create');

  const [restaurants, setRestaurants] = useState<AdminRestaurant[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [createdResult, setCreatedResult] = useState<CreatedResult | null>(null);
  const [dashRest, setDashRest] = useState<AdminRestaurant | null>(null);
  const [dashPeriod, setDashPeriod] = useState<AnalyticsPeriod>('daily');
  const [dashSummary, setDashSummary] = useState<AnalyticsSummaryDTO | null>(null);

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [restaurantCode, setRestaurantCode] = useState('');
  const [tagline, setTagline] = useState('');
  const [themeIdx, setThemeIdx] = useState(0);
  const [tableCount, setTableCount] = useState('5');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('password123');
  const [ownerUpiId, setOwnerUpiId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const webBaseUrl =
    process.env.EXPO_PUBLIC_WEB_URL?.replace(/\/+$/, '') ||
    (__DEV__ ? apiUrl.replace(':4000', ':3000') : PRODUCTION_WEB_URL);

  const loadRestaurants = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch(`${apiUrl}/api/admin/restaurants`, {
        headers: { 'x-super-admin-key': adminKey.trim() },
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        restaurants?: AdminRestaurant[];
      };
      if (!res.ok || !data.restaurants) {
        throw new Error(data.error || 'Invalid Admin Key');
      }
      setRestaurants(data.restaurants);
      setUnlocked(true);
    } catch (err) {
      Alert.alert(
        'Admin Connection Failed',
        err instanceof Error ? err.message : 'Check Admin Key & API server',
      );
    } finally {
      setLoadingList(false);
    }
  }, [apiUrl, adminKey]);

  useEffect(() => {
    if (unlocked) {
      void loadRestaurants();
    }
  }, [unlocked, loadRestaurants]);

  useEffect(() => {
    if (!dashRest) return;
    void fetch(
      `${apiUrl}/api/admin/restaurants/${encodeURIComponent(dashRest.id)}/analytics?period=${dashPeriod}`,
      { headers: { 'x-super-admin-key': adminKey.trim() } },
    )
      .then((res) => res.json())
      .then((data: { summary?: AnalyticsSummaryDTO }) => {
        if (data.summary) setDashSummary(data.summary);
      })
      .catch(() => {
        // Keep previous state on transient network failure
      });
  }, [dashRest, dashPeriod, apiUrl, adminKey]);

  function handleTogglePause(r: AdminRestaurant) {
    const nextPaused = !r.isPaused;
    Alert.alert(
      nextPaused ? 'Pause Restaurant System' : 'Resume Restaurant System',
      nextPaused
        ? `Pause "${r.name}" (${r.restaurantCode})? Customers and the Owner will see a paused lock screen until you resume (all data stays safe).`
        : `Resume "${r.name}" (${r.restaurantCode})? It will immediately work as usual.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: nextPaused ? 'Pause' : 'Resume',
          onPress: () => {
            void fetch(
              `${apiUrl}/api/admin/restaurants/${encodeURIComponent(r.id)}/pause`,
              {
                method: 'PATCH',
                headers: {
                  'Content-Type': 'application/json',
                  'x-super-admin-key': adminKey.trim(),
                },
                body: JSON.stringify({ isPaused: nextPaused }),
              },
            ).then((res) => {
              if (res.ok) {
                void loadRestaurants();
              } else {
                Alert.alert('Error', 'Could not update pause status');
              }
            });
          },
        },
      ],
    );
  }

  function handleDeleteRestaurant(r: AdminRestaurant) {
    Alert.alert(
      'Delete Restaurant',
      `Remove "${r.name}" (${r.restaurantCode}) and all its tables/orders?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void fetch(
              `${apiUrl}/api/admin/restaurants/${encodeURIComponent(r.id)}`,
              {
                method: 'DELETE',
                headers: { 'x-super-admin-key': adminKey.trim() },
              },
            ).then((res) => {
              if (res.ok) {
                if (dashRest?.id === r.id) setDashRest(null);
                void loadRestaurants();
              } else {
                Alert.alert('Error', 'Could not delete restaurant');
              }
            });
          },
        },
      ],
    );
  }

  async function handleCreateRestaurant() {
    if (!name.trim() || !slug.trim() || !ownerName.trim() || !ownerEmail.trim()) {
      Alert.alert(
        'Missing Fields',
        'Please fill Restaurant Name, Slug, Owner Name, and Gmail / Email ID.',
      );
      return;
    }

    const theme = THEME_PRESETS[themeIdx] ?? THEME_PRESETS[0];
    setSubmitting(true);
    setCreatedResult(null);

    try {
      const res = await fetch(`${apiUrl}/api/admin/restaurants`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-super-admin-key': adminKey.trim(),
        },
        body: JSON.stringify({
          name: name.trim(),
          slug: slug.trim(),
          restaurantCode: restaurantCode.trim() || undefined,
          tagline: tagline.trim() || undefined,
          primaryColor: theme.primary,
          accentColor: theme.accent,
          tableCount: Math.max(1, Number.parseInt(tableCount, 10) || 5),
          ownerName: ownerName.trim(),
          ownerEmail: ownerEmail.trim().toLowerCase(),
          ownerPassword,
          ownerUpiId: ownerUpiId.trim() || undefined,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        restaurant?: RestaurantBranding;
        websitePath?: string;
      };
      if (!res.ok || !data.restaurant) {
        throw new Error(data.error || 'Could not create restaurant');
      }

      setCreatedResult({
        restaurant: data.restaurant,
        websitePath: data.websitePath || `/r/${data.restaurant.slug}/t/1`,
        ownerEmail: ownerEmail.trim().toLowerCase(),
        ownerPassword,
      });
      setName('');
      setSlug('');
      setRestaurantCode('');
      setTagline('');
      setOwnerName('');
      setOwnerEmail('');
      setOwnerUpiId('');
      await loadRestaurants();
    } catch (err) {
      Alert.alert(
        'Creation Failed',
        err instanceof Error ? err.message : 'Unable to create restaurant',
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (!unlocked) {
    return (
      <SafeAreaView style={styles.authContainer}>
        <StatusBar style="light" />
        <View style={styles.authCard}>
          <Text style={styles.title}>CafeQR Super Admin</Text>
          <Text style={styles.subtitle}>
            Create &amp; manage Café / Restaurant IDs from Expo Go
          </Text>

          <Text style={styles.label}>Super Admin Key</Text>
          <TextInput
            value={adminKey}
            onChangeText={setAdminKey}
            secureTextEntry
            style={styles.input}
            autoCapitalize="none"
          />

          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={() => void loadRestaurants()}
          >
            <Text style={styles.primaryBtnText}>
              {loadingList ? 'Connecting...' : 'Open Admin App'}
            </Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>CafeQR Admin Mobile</Text>
          <Text style={styles.headerSub}>
            {restaurants.length} Restaurant{restaurants.length === 1 ? '' : 's'} Active
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => setUnlocked(false)}
          style={styles.lockBtn}
        >
          <Text style={styles.lockBtnText}>Lock</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'create' && styles.tabBtnActive]}
          onPress={() => setTab('create')}
        >
          <Text
            style={[styles.tabText, tab === 'create' && styles.tabTextActive]}
          >
            + Create Restaurant ID
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabBtn, tab === 'list' && styles.tabBtnActive]}
          onPress={() => {
            setTab('list');
            void loadRestaurants();
          }}
        >
          <Text style={[styles.tabText, tab === 'list' && styles.tabTextActive]}>
            All Restaurants ({restaurants.length})
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollBody}>
        {tab === 'create' && (
          <View style={{ gap: 12 }}>
            {createdResult && (
              <View style={styles.successCard}>
                <Text style={styles.successTitle}>
                  {createdResult.restaurant.name} Ready!
                </Text>
                <Text style={styles.successLine}>
                  User ID (Restaurant ID):{' '}
                  <Text style={{ fontWeight: '900' }}>
                    {createdResult.restaurant.restaurantCode}
                  </Text>
                </Text>
                <Text style={styles.successLine}>
                  Gmail / Email: {createdResult.ownerEmail}
                </Text>
                <Text style={styles.successLine}>
                  Password: {createdResult.ownerPassword}
                </Text>
                <Text style={styles.successLine}>
                  Fresh Website: {webBaseUrl}
                  {createdResult.websitePath}
                </Text>

                <View style={styles.chipRow}>
                  <TouchableOpacity
                    style={styles.chip}
                    onPress={() =>
                      void Share.share({
                        message: `${createdResult.restaurant.name} — CafeQR Owner Login\nUser ID: ${createdResult.restaurant.restaurantCode}\nEmail: ${createdResult.ownerEmail}\nPassword: ${createdResult.ownerPassword}\nCustomer QR Site: ${webBaseUrl}${createdResult.websitePath}`,
                      })
                    }
                  >
                    <Text style={styles.chipText}>Share Credentials</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.chip}
                    onPress={() =>
                      void Linking.openURL(
                        `${apiUrl}/api/public/restaurants/${encodeURIComponent(
                          createdResult.restaurant.slug,
                        )}/print-qrs?webBase=${encodeURIComponent(webBaseUrl)}`,
                      )
                    }
                  >
                    <Text style={styles.chipText}>Print Table QRs</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Café / Restaurant Details</Text>
              <Text style={styles.label}>Restaurant Name *</Text>
              <TextInput
                value={name}
                onChangeText={(val) => {
                  setName(val);
                  setSlug(
                    val
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/^-|-$/g, ''),
                  );
                }}
                placeholder="e.g. Mocha Loft"
                style={styles.input}
              />

              <Text style={styles.label}>Website Slug *</Text>
              <TextInput
                value={slug}
                onChangeText={setSlug}
                placeholder="e.g. mocha-loft"
                autoCapitalize="none"
                style={styles.input}
              />

              <Text style={styles.label}>
                Custom Restaurant ID (optional, auto RST-XXXX if blank)
              </Text>
              <TextInput
                value={restaurantCode}
                onChangeText={(v) => setRestaurantCode(v.toUpperCase())}
                placeholder="e.g. RST-1003"
                autoCapitalize="characters"
                style={styles.input}
              />

              <Text style={styles.label}>Tagline</Text>
              <TextInput
                value={tagline}
                onChangeText={setTagline}
                placeholder="Fresh coffee & dining at your table"
                style={styles.input}
              />

              <Text style={styles.label}>Number of Tables</Text>
              <TextInput
                value={tableCount}
                onChangeText={setTableCount}
                keyboardType="numeric"
                style={styles.input}
              />

              <Text style={styles.label}>Brand Theme Color</Text>
              <View style={styles.chipRow}>
                {THEME_PRESETS.map((preset, idx) => (
                  <TouchableOpacity
                    key={preset.label}
                    onPress={() => setThemeIdx(idx)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor:
                          themeIdx === idx ? preset.primary : '#fafaf9',
                        borderColor: preset.primary,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        { color: themeIdx === idx ? '#fff' : preset.primary },
                      ]}
                    >
                      {preset.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Owner Login &amp; UPI Payout</Text>
              <Text style={styles.label}>Owner Name *</Text>
              <TextInput
                value={ownerName}
                onChangeText={setOwnerName}
                placeholder="e.g. Rohan Verma"
                style={styles.input}
              />

              <Text style={styles.label}>Owner Gmail / Email ID *</Text>
              <TextInput
                value={ownerEmail}
                onChangeText={setOwnerEmail}
                placeholder="e.g. rohan@gmail.com"
                keyboardType="email-address"
                autoCapitalize="none"
                style={styles.input}
              />

              <Text style={styles.label}>Initial Password *</Text>
              <TextInput
                value={ownerPassword}
                onChangeText={setOwnerPassword}
                style={styles.input}
              />

              <Text style={styles.label}>Owner UPI ID (for online UPI &amp; QR payouts)</Text>
              <TextInput
                value={ownerUpiId}
                onChangeText={setOwnerUpiId}
                placeholder="e.g. mochaloft@okbizaxis"
                autoCapitalize="none"
                style={styles.input}
              />

              <TouchableOpacity
                disabled={submitting}
                style={styles.primaryBtn}
                onPress={() => void handleCreateRestaurant()}
              >
                <Text style={styles.primaryBtnText}>
                  {submitting ? 'Creating...' : 'Create Restaurant ID & Website'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {tab === 'list' &&
          restaurants.map((r) => (
            <View key={r.id} style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.sectionTitle}>{r.name}</Text>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Text
                    style={[
                      styles.codeBadge,
                      r.isPaused
                        ? { backgroundColor: '#fee2e2', color: '#b91c1c' }
                        : { backgroundColor: '#dcfce7', color: '#166534' },
                    ]}
                  >
                    {r.isPaused ? 'PAUSED' : 'ACTIVE'}
                  </Text>
                  <Text style={styles.codeBadge}>{r.restaurantCode}</Text>
                </View>
              </View>
              <Text style={styles.muted}>
                /r/{r.slug}/t/1 • {r.counts.tables} tables • {r.counts.orders} orders
              </Text>
              {r.ownerUpiId && (
                <Text style={styles.muted}>UPI: {r.ownerUpiId}</Text>
              )}
              <View style={styles.chipRow}>
                <TouchableOpacity
                  style={[styles.chip, { backgroundColor: '#fef3c7', borderColor: '#f59e0b' }]}
                  onPress={() => {
                    setDashSummary(null);
                    setDashRest(r);
                  }}
                >
                  <Text style={styles.chipText}>Dashboard</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.chip}
                  onPress={() =>
                    void Linking.openURL(
                      `${apiUrl}/api/public/restaurants/${encodeURIComponent(
                        r.slug,
                      )}/print-qrs?webBase=${encodeURIComponent(webBaseUrl)}`,
                    )
                  }
                >
                  <Text style={styles.chipText}>Print QRs</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.chip}
                  onPress={() =>
                    void Linking.openURL(`${webBaseUrl}/r/${r.slug}/t/1`)
                  }
                >
                  <Text style={styles.chipText}>Open Site</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.chip}
                  onPress={() =>
                    void Share.share({
                      message: `${r.name}\nRestaurant ID: ${r.restaurantCode}\nCustomer QR URL: ${webBaseUrl}/r/${r.slug}/t/1`,
                    })
                  }
                >
                  <Text style={styles.chipText}>Share</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.chip,
                    r.isPaused
                      ? { backgroundColor: '#dcfce7', borderColor: '#16a34a' }
                      : { backgroundColor: '#ffedd5', borderColor: '#fb923c' },
                  ]}
                  onPress={() => handleTogglePause(r)}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: r.isPaused ? '#166534' : '#9a3412' },
                    ]}
                  >
                    {r.isPaused ? 'Resume' : 'Pause'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.chip, { backgroundColor: '#fef2f2', borderColor: '#fca5a5' }]}
                  onPress={() => handleDeleteRestaurant(r)}
                >
                  <Text style={[styles.chipText, { color: '#b91c1c' }]}>Delete</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}
      </ScrollView>

      {/* Restaurant Visual Analytics Dashboard Modal */}
      <Modal
        visible={Boolean(dashRest)}
        animationType="slide"
        onRequestClose={() => setDashRest(null)}
      >
        <SafeAreaView style={styles.container}>
          <View style={styles.header}>
            <View>
              <Text style={styles.headerTitle}>{dashRest?.name}</Text>
              <Text style={styles.headerSub}>
                {dashRest?.restaurantCode} • Visual Dashboard
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setDashRest(null)}
              style={styles.lockBtn}
            >
              <Text style={styles.lockBtnText}>Close</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.tabBar}>
            {(['daily', 'monthly', 'yearly'] as AnalyticsPeriod[]).map((p) => (
              <TouchableOpacity
                key={p}
                onPress={() => setDashPeriod(p)}
                style={[styles.tabBtn, dashPeriod === p && styles.tabBtnActive]}
              >
                <Text
                  style={[
                    styles.tabText,
                    dashPeriod === p && styles.tabTextActive,
                  ]}
                >
                  {p.toUpperCase()}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <ScrollView contentContainerStyle={styles.scrollBody}>
            {dashRest && dashSummary ? (
              <MobileAnalyticsCharts
                summary={dashSummary}
                currencySymbol={dashRest.currencySymbol}
                primaryColor={dashRest.primaryColor}
              />
            ) : (
              <Text style={styles.muted}>Loading restaurant charts...</Text>
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  authContainer: {
    flex: 1,
    backgroundColor: '#1c1917',
    justifyContent: 'center',
    padding: 20,
  },
  authCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 22,
  },
  title: { fontSize: 22, fontWeight: '800', color: '#1c1917' },
  subtitle: { fontSize: 13, color: '#78716c', marginTop: 4, marginBottom: 14 },
  container: { flex: 1, backgroundColor: '#f5f5f4' },
  header: {
    backgroundColor: '#1c1917',
    padding: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTitle: { color: '#fff', fontSize: 18, fontWeight: '800' },
  headerSub: { color: '#d6d3d1', fontSize: 12 },
  lockBtn: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  lockBtnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    padding: 8,
    gap: 8,
    borderBottomWidth: 1,
    borderColor: '#e7e5e4',
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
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
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e7e5e4',
  },
  successCard: {
    backgroundColor: '#ecfdf5',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#6ee7b7',
  },
  successTitle: { fontSize: 16, fontWeight: '800', color: '#065f46', marginBottom: 6 },
  successLine: { fontSize: 12, color: '#064e3b', marginBottom: 3 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: '#1c1917' },
  label: { fontSize: 12, fontWeight: '700', color: '#44403c', marginTop: 10 },
  input: {
    borderWidth: 1,
    borderColor: '#d6d3d1',
    borderRadius: 10,
    padding: 10,
    marginTop: 4,
    fontSize: 14,
    backgroundColor: '#fff',
  },
  primaryBtn: {
    backgroundColor: '#1c1917',
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
    marginTop: 16,
  },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  codeBadge: {
    backgroundColor: '#fef3c7',
    color: '#92400e',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    fontSize: 12,
    fontWeight: '800',
    overflow: 'hidden',
  },
  muted: { fontSize: 12, color: '#78716c', marginTop: 4 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  chip: {
    borderWidth: 1,
    borderColor: '#d6d3d1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#fafaf9',
  },
  chipText: { fontSize: 12, fontWeight: '700', color: '#1c1917' },
});
