import { StyleSheet, Text, View } from 'react-native';
import { formatCurrency, type AnalyticsSummaryDTO } from '@cafe-qr/shared';

interface MobileAnalyticsChartsProps {
  summary: AnalyticsSummaryDTO;
  currencySymbol: string;
  primaryColor: string;
}

export function MobileAnalyticsCharts({
  summary,
  currencySymbol,
  primaryColor,
}: MobileAnalyticsChartsProps) {
  const buckets = summary.buckets;
  const maxRev = Math.max(1, ...buckets.map((b) => b.revenue));
  const payTotal = Math.max(1, summary.cashRevenue + summary.onlineRevenue);
  const cashPct = Math.round((summary.cashRevenue / payTotal) * 100);
  const onlinePct = summary.totalRevenue > 0 ? 100 - cashPct : 0;

  const totalGuests = summary.totalAdults + summary.totalChildren;
  const guestTotal = Math.max(1, totalGuests);
  const adultPct = Math.round((summary.totalAdults / guestTotal) * 100);
  const childPct = totalGuests > 0 ? 100 - adultPct : 0;

  const topItems = summary.topItems ?? [];
  const topMax = Math.max(1, ...topItems.map((t) => t.revenue));

  return (
    <View style={{ gap: 12 }}>
      {/* KPI Grid */}
      <View style={styles.kpiGrid}>
        <View style={styles.kpiBox}>
          <Text style={styles.kpiLabel}>Total Revenue</Text>
          <Text style={styles.kpiValue}>
            {formatCurrency(summary.totalRevenue, currencySymbol)}
          </Text>
          <Text style={styles.kpiSub}>
            {summary.totalOrders} orders • Avg{' '}
            {formatCurrency(summary.averageOrderValue, currencySymbol)}
          </Text>
        </View>
        <View style={styles.kpiBox}>
          <Text style={styles.kpiLabel}>Total Guests</Text>
          <Text style={styles.kpiValue}>{totalGuests}</Text>
          <Text style={styles.kpiSub}>
            {summary.totalAdults} Adults • {summary.totalChildren} Children
          </Text>
        </View>
      </View>

      {/* Payment Split & Guests Pie-Bar */}
      <View style={styles.card}>
        <Text style={styles.chartTitle}>Cash vs Online Payment Split</Text>
        <View style={styles.splitBar}>
          {summary.totalRevenue > 0 && (
            <>
              <View style={{ flex: Math.max(1, cashPct), backgroundColor: '#f59e0b' }} />
              <View style={{ flex: Math.max(1, onlinePct), backgroundColor: '#16a34a' }} />
            </>
          )}
        </View>
        <View style={styles.rowBetween}>
          <Text style={styles.legendText}>
            🟡 Cash ({cashPct}%): {formatCurrency(summary.cashRevenue, currencySymbol)}
          </Text>
          <Text style={styles.legendText}>
            🟢 Online ({onlinePct}%):{' '}
            {formatCurrency(summary.onlineRevenue, currencySymbol)}
          </Text>
        </View>

        <Text style={[styles.chartTitle, { marginTop: 14 }]}>
          Adults vs Children Guest Split
        </Text>
        <View style={styles.splitBar}>
          {totalGuests > 0 && (
            <>
              <View
                style={{
                  flex: Math.max(1, adultPct),
                  backgroundColor: primaryColor,
                }}
              />
              <View style={{ flex: Math.max(1, childPct), backgroundColor: '#38bdf8' }} />
            </>
          )}
        </View>
        <View style={styles.rowBetween}>
          <Text style={styles.legendText}>
            Adults ({adultPct}%): {summary.totalAdults}
          </Text>
          <Text style={styles.legendText}>
            Children ({childPct}%): {summary.totalChildren}
          </Text>
        </View>
      </View>

      {/* Revenue Trend Column Chart */}
      <View style={styles.card}>
        <Text style={styles.chartTitle}>
          {summary.period.toUpperCase()} Revenue Trend (Chart)
        </Text>
        {buckets.length === 0 ? (
          <Text style={styles.muted}>No orders recorded in this window.</Text>
        ) : (
          <View style={styles.columnChart}>
            {buckets.map((b) => {
              const heightPct = Math.max(10, Math.round((b.revenue / maxRev) * 100));
              return (
                <View key={b.label} style={styles.colItem}>
                  <Text style={styles.colVal}>
                    {formatCurrency(b.revenue, currencySymbol)}
                  </Text>
                  <View style={styles.colTrack}>
                    <View
                      style={{
                        width: '100%',
                        height: `${heightPct}%`,
                        backgroundColor: primaryColor,
                        borderRadius: 6,
                      }}
                    />
                  </View>
                  <Text style={styles.colLabel} numberOfLines={1}>
                    {b.label}
                  </Text>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {/* Top Ordered Dishes Bar Chart */}
      <View style={styles.card}>
        <Text style={styles.chartTitle}>Top Ordered Dishes (Bar Chart)</Text>
        {topItems.length === 0 ? (
          <Text style={styles.muted}>No dish sales recorded yet.</Text>
        ) : (
          <View style={{ gap: 8 }}>
            {topItems.map((item) => {
              const widthPct = Math.max(8, Math.round((item.revenue / topMax) * 100));
              return (
                <View key={item.name}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.barLabel}>
                      {item.name} ({item.quantity})
                    </Text>
                    <Text style={styles.barLabel}>
                      {formatCurrency(item.revenue, currencySymbol)}
                    </Text>
                  </View>
                  <View style={styles.barTrack}>
                    <View
                      style={{
                        width: `${widthPct}%`,
                        height: '100%',
                        backgroundColor: primaryColor,
                        borderRadius: 999,
                      }}
                    />
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  kpiGrid: { flexDirection: 'row', gap: 10 },
  kpiBox: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e7e5e4',
  },
  kpiLabel: { fontSize: 11, fontWeight: '700', color: '#78716c' },
  kpiValue: { fontSize: 18, fontWeight: '900', color: '#1c1917', marginTop: 4 },
  kpiSub: { fontSize: 11, color: '#57534e', marginTop: 2 },
  card: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e7e5e4',
  },
  chartTitle: { fontSize: 14, fontWeight: '800', color: '#1c1917', marginBottom: 8 },
  splitBar: {
    height: 12,
    borderRadius: 999,
    backgroundColor: '#f5f5f4',
    overflow: 'hidden',
    flexDirection: 'row',
    marginBottom: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  legendText: { fontSize: 11, fontWeight: '700', color: '#44403c' },
  columnChart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    height: 130,
    paddingTop: 8,
  },
  colItem: { flex: 1, alignItems: 'center', height: '100%' },
  colVal: { fontSize: 9, fontWeight: '700', color: '#57534e', marginBottom: 4 },
  colTrack: {
    flex: 1,
    width: '100%',
    justifyContent: 'flex-end',
    backgroundColor: '#f5f5f4',
    borderRadius: 6,
    overflow: 'hidden',
  },
  colLabel: { fontSize: 10, color: '#78716c', marginTop: 4 },
  barLabel: { fontSize: 12, fontWeight: '700', color: '#1c1917' },
  barTrack: {
    height: 8,
    backgroundColor: '#f5f5f4',
    borderRadius: 999,
    overflow: 'hidden',
    marginTop: 4,
  },
  muted: { fontSize: 12, color: '#78716c' },
});
