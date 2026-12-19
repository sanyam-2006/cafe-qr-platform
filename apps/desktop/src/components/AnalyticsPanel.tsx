import {
  formatCurrency,
  type AnalyticsPeriod,
  type AnalyticsSummaryDTO,
  type RestaurantBranding,
} from '@cafe-qr/shared';
import type { DateFilterParams } from '../lib/api';

interface AnalyticsPanelProps {
  restaurant: RestaurantBranding;
  period: AnalyticsPeriod;
  dateFilter: DateFilterParams;
  summary: AnalyticsSummaryDTO | null;
  onChangePeriod: (period: AnalyticsPeriod) => void;
  onChangeDateFilter: (filter: DateFilterParams) => void;
}

export function AnalyticsPanel({
  restaurant,
  period,
  dateFilter,
  summary,
  onChangePeriod,
  onChangeDateFilter,
}: AnalyticsPanelProps) {
  const hasFilter = Boolean(dateFilter.date || dateFilter.from || dateFilter.to);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>
          Sales & Payment Dashboard
        </h2>
        <div
          style={{
            display: 'flex',
            gap: 6,
            background: '#e7e5e4',
            padding: 4,
            borderRadius: 12,
          }}
        >
          {(['daily', 'monthly', 'yearly'] as AnalyticsPeriod[]).map((p) => (
            <button
              key={p}
              onClick={() => onChangePeriod(p)}
              style={{
                padding: '6px 14px',
                borderRadius: 8,
                border: 'none',
                fontWeight: 700,
                fontSize: 12,
                textTransform: 'capitalize',
                cursor: 'pointer',
                background: period === p ? '#fff' : 'transparent',
                color: period === p ? '#1c1917' : '#57534e',
              }}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {/* Date & Custom Range Filter */}
      <div
        style={{
          background: '#fff',
          borderRadius: 14,
          padding: '12px 16px',
          border: '1px solid #e7e5e4',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <label style={{ fontSize: 12, fontWeight: 700, color: '#57534e' }}>
          Pick Date:{' '}
          <input
            type="date"
            value={dateFilter.date ?? ''}
            onChange={(e) =>
              onChangeDateFilter({ date: e.target.value || undefined })
            }
            style={dateInputStyle}
          />
        </label>

        <span style={{ fontSize: 12, color: '#a8a29e' }}>or range:</span>

        <label style={{ fontSize: 12, fontWeight: 700, color: '#57534e' }}>
          From:{' '}
          <input
            type="date"
            value={dateFilter.from ?? ''}
            onChange={(e) =>
              onChangeDateFilter({
                from: e.target.value || undefined,
                to: dateFilter.to,
              })
            }
            style={dateInputStyle}
          />
        </label>

        <label style={{ fontSize: 12, fontWeight: 700, color: '#57534e' }}>
          To:{' '}
          <input
            type="date"
            value={dateFilter.to ?? ''}
            onChange={(e) =>
              onChangeDateFilter({
                from: dateFilter.from,
                to: e.target.value || undefined,
              })
            }
            style={dateInputStyle}
          />
        </label>

        {hasFilter && (
          <button
            onClick={() => onChangeDateFilter({})}
            style={{
              padding: '6px 12px',
              borderRadius: 8,
              border: '1px solid #d6d3d1',
              background: '#fafaf9',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Reset to Current
          </button>
        )}
      </div>

      {summary && (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: 12,
            }}
          >
            <MetricCard
              label="Total Revenue"
              value={formatCurrency(summary.totalRevenue, restaurant.currencySymbol)}
              sub={`${summary.totalOrders} orders`}
            />
            <MetricCard
              label="Cash Payments"
              value={formatCurrency(summary.cashRevenue, restaurant.currencySymbol)}
              sub={`${summary.cashOrders} cash orders`}
            />
            <MetricCard
              label="Online Payments"
              value={formatCurrency(summary.onlineRevenue, restaurant.currencySymbol)}
              sub={`${summary.onlineOrders} online orders`}
            />
            <MetricCard
              label="Guests Served"
              value={`${summary.totalAdults + summary.totalChildren}`}
              sub={`${summary.totalAdults} Adults • ${summary.totalChildren} Children`}
            />
          </div>

          <div
            style={{
              background: '#fff',
              borderRadius: 16,
              padding: 18,
              border: '1px solid #e7e5e4',
            }}
          >
            <h3 style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 800 }}>
              {period.toUpperCase()} Breakdown
            </h3>
            {summary.buckets.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: '#78716c' }}>
                No orders recorded in this {period} window yet.
              </p>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {summary.buckets.map((bucket) => (
                  <div
                    key={bucket.label}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '110px 1fr 160px',
                      alignItems: 'center',
                      gap: 12,
                      fontSize: 13,
                    }}
                  >
                    <strong>{bucket.label}</strong>
                    <div
                      style={{
                        height: 10,
                        borderRadius: 999,
                        background: '#f5f5f4',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          height: '100%',
                          width: `${Math.min(
                            100,
                            summary.totalRevenue > 0
                              ? (bucket.revenue / summary.totalRevenue) * 100
                              : 0,
                          )}%`,
                          background: restaurant.primaryColor,
                        }}
                      />
                    </div>
                    <span style={{ textAlign: 'right', fontWeight: 700 }}>
                      {formatCurrency(bucket.revenue, restaurant.currencySymbol)} (
                      {bucket.orders})
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function MetricCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div
      style={{
        background: '#fff',
        borderRadius: 16,
        padding: 16,
        border: '1px solid #e7e5e4',
      }}
    >
      <p style={{ margin: 0, fontSize: 12, color: '#78716c', fontWeight: 600 }}>
        {label}
      </p>
      <p style={{ margin: '6px 0 2px', fontSize: 22, fontWeight: 900 }}>{value}</p>
      <p style={{ margin: 0, fontSize: 11, color: '#57534e' }}>{sub}</p>
    </div>
  );
}

const dateInputStyle: React.CSSProperties = {
  padding: '5px 8px',
  borderRadius: 8,
  border: '1px solid #d6d3d1',
  fontSize: 12,
  marginLeft: 4,
};
