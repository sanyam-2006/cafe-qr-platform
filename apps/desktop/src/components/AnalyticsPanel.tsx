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
  const buckets = summary?.buckets ?? [];
  const maxRevenue = Math.max(1, ...buckets.map((b) => b.revenue));

  // Line chart geometry
  const chartW = 540;
  const chartH = 180;
  const padX = 30;
  const padY = 20;
  const innerW = chartW - padX * 2;
  const innerH = chartH - padY * 2;

  const linePoints = buckets.map((b, i) => {
    const x =
      buckets.length <= 1
        ? padX + innerW / 2
        : padX + (i / (buckets.length - 1)) * innerW;
    const y = padY + innerH - (b.revenue / maxRevenue) * innerH;
    return { x, y, label: b.label, value: b.revenue };
  });

  const polylinePts = linePoints.map((p) => `${p.x},${p.y}`).join(' ');
  const areaPath =
    linePoints.length > 0
      ? `M ${linePoints[0].x},${padY + innerH} ` +
        linePoints.map((p) => `L ${p.x},${p.y}`).join(' ') +
        ` L ${linePoints[linePoints.length - 1].x},${padY + innerH} Z`
      : '';

  // Pie / Donut geometry
  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  const payTotal = summary
    ? Math.max(1, summary.cashRevenue + summary.onlineRevenue)
    : 1;
  const cashArc = summary ? (summary.cashRevenue / payTotal) * circumference : 0;
  const onlineArc = circumference - cashArc;

  const totalGuests = summary ? summary.totalAdults + summary.totalChildren : 0;
  const guestDenom = Math.max(1, totalGuests);
  const adultArc = summary
    ? (summary.totalAdults / guestDenom) * circumference
    : 0;
  const childArc = circumference - adultArc;

  const topItems = summary?.topItems ?? [];
  const topMax = Math.max(1, ...topItems.map((t) => t.revenue));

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
          Sales &amp; Payment Dashboard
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
              sub={`${summary.totalOrders} orders • Avg ${formatCurrency(
                summary.averageOrderValue,
                restaurant.currencySymbol,
              )}`}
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
              value={`${totalGuests}`}
              sub={`${summary.totalAdults} Adults • ${summary.totalChildren} Children`}
            />
          </div>

          {/* Line Chart + Pie / Donut Charts */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
              gap: 16,
            }}
          >
            <div style={cardStyle}>
              <h3 style={{ margin: '0 0 10px', fontSize: 15, fontWeight: 800 }}>
                Revenue Trend (Line Chart)
              </h3>
              {buckets.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: '#78716c' }}>
                  No orders recorded in this {period} window yet.
                </p>
              ) : (
                <svg
                  viewBox={`0 0 ${chartW} ${chartH + 24}`}
                  style={{ width: '100%', height: 'auto' }}
                >
                  <line
                    x1={padX}
                    y1={padY + innerH}
                    x2={chartW - padX}
                    y2={padY + innerH}
                    stroke="#e7e5e4"
                    strokeWidth="1"
                  />
                  {areaPath && (
                    <path
                      d={areaPath}
                      fill={restaurant.accentColor}
                      fillOpacity="0.18"
                    />
                  )}
                  {linePoints.length > 1 && (
                    <polyline
                      fill="none"
                      stroke={restaurant.primaryColor}
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={polylinePts}
                    />
                  )}
                  {linePoints.map((pt, idx) => (
                    <g key={idx}>
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r="4.5"
                        fill={restaurant.primaryColor}
                        stroke="#fff"
                        strokeWidth="2"
                      />
                      <text
                        x={pt.x}
                        y={chartH + 14}
                        textAnchor="middle"
                        fontSize="10"
                        fill="#78716c"
                      >
                        {pt.label}
                      </text>
                    </g>
                  ))}
                </svg>
              )}
            </div>

            <div
              style={{
                ...cardStyle,
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 12,
                textAlign: 'center',
              }}
            >
              <div>
                <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 800 }}>
                  Cash vs Online (Pie)
                </h4>
                <svg width="130" height="130" viewBox="0 0 130 130">
                  <circle
                    cx="65"
                    cy="65"
                    r={radius}
                    fill="none"
                    stroke="#e7e5e4"
                    strokeWidth="16"
                  />
                  {summary.totalRevenue > 0 && (
                    <>
                      <circle
                        cx="65"
                        cy="65"
                        r={radius}
                        fill="none"
                        stroke="#16a34a"
                        strokeWidth="16"
                        strokeDasharray={`${onlineArc} ${circumference}`}
                        transform="rotate(-90 65 65)"
                      />
                      <circle
                        cx="65"
                        cy="65"
                        r={radius}
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth="16"
                        strokeDasharray={`${cashArc} ${circumference}`}
                        strokeDashoffset={-onlineArc}
                        transform="rotate(-90 65 65)"
                      />
                    </>
                  )}
                  <text
                    x="65"
                    y="69"
                    textAnchor="middle"
                    fontSize="12"
                    fontWeight="800"
                    fill="#1c1917"
                  >
                    {summary.totalRevenue > 0
                      ? `${Math.round((summary.onlineRevenue / payTotal) * 100)}% UPI`
                      : '0%'}
                  </text>
                </svg>
                <div style={{ fontSize: 11, color: '#44403c', marginTop: 6 }}>
                  <span style={{ color: '#d97706', fontWeight: 800 }}>■</span> Cash:{' '}
                  {formatCurrency(summary.cashRevenue, restaurant.currencySymbol)}
                  <br />
                  <span style={{ color: '#16a34a', fontWeight: 800 }}>■</span> Online:{' '}
                  {formatCurrency(summary.onlineRevenue, restaurant.currencySymbol)}
                </div>
              </div>

              <div>
                <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 800 }}>
                  Guests Split (Pie)
                </h4>
                <svg width="130" height="130" viewBox="0 0 130 130">
                  <circle
                    cx="65"
                    cy="65"
                    r={radius}
                    fill="none"
                    stroke="#e7e5e4"
                    strokeWidth="16"
                  />
                  {totalGuests > 0 && (
                    <>
                      <circle
                        cx="65"
                        cy="65"
                        r={radius}
                        fill="none"
                        stroke={restaurant.primaryColor}
                        strokeWidth="16"
                        strokeDasharray={`${adultArc} ${circumference}`}
                        transform="rotate(-90 65 65)"
                      />
                      <circle
                        cx="65"
                        cy="65"
                        r={radius}
                        fill="none"
                        stroke="#38bdf8"
                        strokeWidth="16"
                        strokeDasharray={`${childArc} ${circumference}`}
                        strokeDashoffset={-adultArc}
                        transform="rotate(-90 65 65)"
                      />
                    </>
                  )}
                  <text
                    x="65"
                    y="69"
                    textAnchor="middle"
                    fontSize="12"
                    fontWeight="800"
                    fill="#1c1917"
                  >
                    {totalGuests} Guests
                  </text>
                </svg>
                <div style={{ fontSize: 11, color: '#44403c', marginTop: 6 }}>
                  <span style={{ color: restaurant.primaryColor, fontWeight: 800 }}>
                    ■
                  </span>{' '}
                  Adults: {summary.totalAdults}
                  <br />
                  <span style={{ color: '#38bdf8', fontWeight: 800 }}>■</span> Children:{' '}
                  {summary.totalChildren}
                </div>
              </div>
            </div>
          </div>

          {/* Bar Charts: Cash vs Online per Bucket & Top Dishes */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
              gap: 16,
            }}
          >
            <div style={cardStyle}>
              <h3 style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 800 }}>
                {period.toUpperCase()} Cash vs Online (Bar Chart)
              </h3>
              {buckets.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: '#78716c' }}>
                  No orders in this window.
                </p>
              ) : (
                <div style={{ display: 'grid', gap: 10 }}>
                  {buckets.map((bucket) => (
                    <div key={bucket.label} style={{ fontSize: 12 }}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          marginBottom: 4,
                          fontWeight: 700,
                        }}
                      >
                        <span>
                          {bucket.label} ({bucket.orders})
                        </span>
                        <span>
                          {formatCurrency(bucket.revenue, restaurant.currencySymbol)}
                        </span>
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          height: 11,
                          borderRadius: 999,
                          background: '#f5f5f4',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${(bucket.cashRevenue / maxRevenue) * 100}%`,
                            background: '#f59e0b',
                          }}
                        />
                        <div
                          style={{
                            width: `${(bucket.onlineRevenue / maxRevenue) * 100}%`,
                            background: '#16a34a',
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={cardStyle}>
              <h3 style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 800 }}>
                Top Ordered Dishes (Bar Chart)
              </h3>
              {topItems.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: '#78716c' }}>
                  No dish sales recorded yet.
                </p>
              ) : (
                <div style={{ display: 'grid', gap: 10 }}>
                  {topItems.map((item) => (
                    <div key={item.name} style={{ fontSize: 12 }}>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          marginBottom: 4,
                          fontWeight: 700,
                        }}
                      >
                        <span>
                          {item.name} ({item.quantity} sold)
                        </span>
                        <span>
                          {formatCurrency(item.revenue, restaurant.currencySymbol)}
                        </span>
                      </div>
                      <div
                        style={{
                          height: 11,
                          borderRadius: 999,
                          background: '#f5f5f4',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            height: '100%',
                            width: `${(item.revenue / topMax) * 100}%`,
                            background: restaurant.primaryColor,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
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
    <div style={cardStyle}>
      <p style={{ margin: 0, fontSize: 12, color: '#78716c', fontWeight: 600 }}>
        {label}
      </p>
      <p style={{ margin: '6px 0 2px', fontSize: 22, fontWeight: 900 }}>{value}</p>
      <p style={{ margin: 0, fontSize: 11, color: '#57534e' }}>{sub}</p>
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  background: '#fff',
  borderRadius: 16,
  padding: 16,
  border: '1px solid #e7e5e4',
};

const dateInputStyle: React.CSSProperties = {
  padding: '5px 8px',
  borderRadius: 8,
  border: '1px solid #d6d3d1',
  fontSize: 12,
  marginLeft: 4,
};
