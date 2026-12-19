'use client';

import {
  formatCurrency,
  type AnalyticsSummaryDTO,
  type RestaurantBranding,
} from '@cafe-qr/shared';

interface RestaurantChartsProps {
  restaurant: RestaurantBranding;
  summary: AnalyticsSummaryDTO;
}

export function RestaurantCharts({ restaurant, summary }: RestaurantChartsProps) {
  const buckets = summary.buckets;
  const maxRevenue = Math.max(1, ...buckets.map((b) => b.revenue));
  const totalGuests = summary.totalAdults + summary.totalChildren;

  // Line chart coordinates
  const chartW = 520;
  const chartH = 180;
  const padX = 28;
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
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const payTotal = Math.max(1, summary.cashRevenue + summary.onlineRevenue);
  const cashRatio = summary.cashRevenue / payTotal;
  const cashArc = cashRatio * circumference;
  const onlineArc = circumference - cashArc;

  const guestTotal = Math.max(1, totalGuests);
  const adultRatio = summary.totalAdults / guestTotal;
  const adultArc = adultRatio * circumference;
  const childArc = circumference - adultArc;

  const topMax = Math.max(1, ...summary.topItems.map((t) => t.revenue));

  return (
    <div className="space-y-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard
          label="Total Revenue"
          value={formatCurrency(summary.totalRevenue, restaurant.currencySymbol)}
          sub={`${summary.totalOrders} orders`}
        />
        <KpiCard
          label="Avg Order Value"
          value={formatCurrency(
            summary.averageOrderValue,
            restaurant.currencySymbol,
          )}
          sub="Per active order"
        />
        <KpiCard
          label="Cash vs Online"
          value={`${summary.cashOrders} / ${summary.onlineOrders}`}
          sub={`${formatCurrency(summary.cashRevenue, restaurant.currencySymbol)} cash`}
        />
        <KpiCard
          label="Total Guests"
          value={String(totalGuests)}
          sub={`${summary.totalAdults} Adults • ${summary.totalChildren} Children`}
        />
      </div>

      {/* Line Chart + Donut Pie Charts */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <h4 className="text-sm font-extrabold text-stone-900">
            Revenue Trend (Line Chart)
          </h4>
          {buckets.length === 0 ? (
            <p className="mt-6 text-center text-xs text-stone-500">
              No orders in this date window.
            </p>
          ) : (
            <svg viewBox={`0 0 ${chartW} ${chartH + 24}`} className="mt-2 w-full">
              <line
                x1={padX}
                y1={padY + innerH}
                x2={chartW - padX}
                y2={padY + innerH}
                stroke="#e7e5e4"
                strokeWidth="1"
              />
              {areaPath && (
                <path d={areaPath} fill={restaurant.accentColor} fillOpacity="0.18" />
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

        {/* Pie / Donut Charts */}
        <div className="grid grid-cols-2 gap-3 rounded-2xl border border-stone-200 bg-white p-4">
          <div className="flex flex-col items-center">
            <h4 className="mb-2 text-xs font-extrabold text-stone-900">
              Payment Split (Pie)
            </h4>
            <svg width="136" height="136" viewBox="0 0 136 136">
              <circle
                cx="68"
                cy="68"
                r={radius}
                fill="none"
                stroke="#e7e5e4"
                strokeWidth="18"
              />
              {summary.totalRevenue > 0 && (
                <>
                  <circle
                    cx="68"
                    cy="68"
                    r={radius}
                    fill="none"
                    stroke="#16a34a"
                    strokeWidth="18"
                    strokeDasharray={`${onlineArc} ${circumference}`}
                    transform="rotate(-90 68 68)"
                  />
                  <circle
                    cx="68"
                    cy="68"
                    r={radius}
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="18"
                    strokeDasharray={`${cashArc} ${circumference}`}
                    strokeDashoffset={-onlineArc}
                    transform="rotate(-90 68 68)"
                  />
                </>
              )}
              <text
                x="68"
                y="72"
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
            <div className="mt-2 space-y-1 text-[11px]">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                Cash:{' '}
                <strong>
                  {formatCurrency(summary.cashRevenue, restaurant.currencySymbol)}
                </strong>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
                Online:{' '}
                <strong>
                  {formatCurrency(
                    summary.onlineRevenue,
                    restaurant.currencySymbol,
                  )}
                </strong>
              </div>
            </div>
          </div>

          <div className="flex flex-col items-center">
            <h4 className="mb-2 text-xs font-extrabold text-stone-900">
              Guests Split (Pie)
            </h4>
            <svg width="136" height="136" viewBox="0 0 136 136">
              <circle
                cx="68"
                cy="68"
                r={radius}
                fill="none"
                stroke="#e7e5e4"
                strokeWidth="18"
              />
              {totalGuests > 0 && (
                <>
                  <circle
                    cx="68"
                    cy="68"
                    r={radius}
                    fill="none"
                    stroke={restaurant.primaryColor}
                    strokeWidth="18"
                    strokeDasharray={`${adultArc} ${circumference}`}
                    transform="rotate(-90 68 68)"
                  />
                  <circle
                    cx="68"
                    cy="68"
                    r={radius}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="18"
                    strokeDasharray={`${childArc} ${circumference}`}
                    strokeDashoffset={-adultArc}
                    transform="rotate(-90 68 68)"
                  />
                </>
              )}
              <text
                x="68"
                y="72"
                textAnchor="middle"
                fontSize="12"
                fontWeight="800"
                fill="#1c1917"
              >
                {totalGuests} Guests
              </text>
            </svg>
            <div className="mt-2 space-y-1 text-[11px]">
              <div className="flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: restaurant.primaryColor }}
                />
                Adults: <strong>{summary.totalAdults}</strong>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
                Children: <strong>{summary.totalChildren}</strong>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bar Chart (Period Cash vs Online) + Top Dishes Bar Chart */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <h4 className="mb-3 text-sm font-extrabold text-stone-900">
            Cash vs Online by Period (Bar Chart)
          </h4>
          {buckets.length === 0 ? (
            <p className="text-xs text-stone-500">No bars to display yet.</p>
          ) : (
            <div className="space-y-2.5">
              {buckets.map((b) => (
                <div key={b.label} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span>
                      {b.label} ({b.orders} orders)
                    </span>
                    <span>
                      {formatCurrency(b.revenue, restaurant.currencySymbol)}
                    </span>
                  </div>
                  <div className="flex h-3 w-full overflow-hidden rounded-full bg-stone-100">
                    <div
                      style={{
                        width: `${(b.cashRevenue / maxRevenue) * 100}%`,
                        backgroundColor: '#f59e0b',
                      }}
                    />
                    <div
                      style={{
                        width: `${(b.onlineRevenue / maxRevenue) * 100}%`,
                        backgroundColor: '#16a34a',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <h4 className="mb-3 text-sm font-extrabold text-stone-900">
            Top Ordered Dishes (Bar Chart)
          </h4>
          {summary.topItems.length === 0 ? (
            <p className="text-xs text-stone-500">No dish sales recorded yet.</p>
          ) : (
            <div className="space-y-2.5">
              {summary.topItems.map((item) => (
                <div key={item.name} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span>
                      {item.name} ({item.quantity} sold)
                    </span>
                    <span>
                      {formatCurrency(item.revenue, restaurant.currencySymbol)}
                    </span>
                  </div>
                  <div className="h-3 w-full overflow-hidden rounded-full bg-stone-100">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${(item.revenue / topMax) * 100}%`,
                        backgroundColor: restaurant.primaryColor,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-3.5">
      <p className="text-[11px] font-bold text-stone-500">{label}</p>
      <p className="mt-1 text-lg font-black text-stone-900">{value}</p>
      <p className="text-[11px] text-stone-500">{sub}</p>
    </div>
  );
}
