'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type {
  AnalyticsPeriod,
  AnalyticsSummaryDTO,
  RestaurantBranding,
} from '@cafe-qr/shared';
import {
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  MapPin,
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  Star,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { RestaurantCharts } from '@/components/RestaurantCharts';
import { getApiBaseUrl } from '@/lib/api';

type AdminRestaurant = RestaurantBranding & {
  counts: { tables: number; orders: number; menuItems: number };
};

interface CreatedCredentials {
  restaurant: RestaurantBranding;
  websitePath: string;
  ownerEmail: string;
  ownerPassword: string;
}

export default function SuperAdminPage() {
  const [adminKey, setAdminKey] = useState('super-admin-dev-key');
  const [restaurants, setRestaurants] = useState<AdminRestaurant[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [createdInfo, setCreatedInfo] = useState<CreatedCredentials | null>(null);
  const [copiedId, setCopiedId] = useState(false);

  const [selectedDashRestaurant, setSelectedDashRestaurant] =
    useState<AdminRestaurant | null>(null);
  const [dashPeriod, setDashPeriod] = useState<AnalyticsPeriod>('daily');
  const [dashDate, setDashDate] = useState('');
  const [dashAllTime, setDashAllTime] = useState(false);
  const [dashSummary, setDashSummary] = useState<AnalyticsSummaryDTO | null>(null);

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [restaurantCode, setRestaurantCode] = useState('');
  const [tagline, setTagline] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#1e3a8a');
  const [accentColor, setAccentColor] = useState('#f59e0b');
  const [tableCount, setTableCount] = useState(5);
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('password123');
  const [ownerUpiId, setOwnerUpiId] = useState('');
  const [ownerUpiQrUrl, setOwnerUpiQrUrl] = useState('');
  const [ownerUpiQrPreview, setOwnerUpiQrPreview] = useState('');

  const loadRestaurants = useCallback(async () => {
    try {
      setError(null);
      const res = await fetch(`${getApiBaseUrl()}/api/admin/restaurants`, {
        headers: { 'x-super-admin-key': adminKey },
      });
      if (!res.ok) throw new Error('Invalid Super Admin key or API offline');
      const data = (await res.json()) as { restaurants: AdminRestaurant[] };
      setRestaurants(data.restaurants);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load restaurants');
    }
  }, [adminKey]);

  const loadRestaurantDashboard = useCallback(
    async (
      restId: string,
      period: AnalyticsPeriod,
      date: string,
      allTime = false,
    ) => {
      const qs = new URLSearchParams({ period });
      if (allTime) qs.set('all', '1');
      if (date) qs.set('date', date);
      const res = await fetch(
        `${getApiBaseUrl()}/api/admin/restaurants/${encodeURIComponent(
          restId,
        )}/analytics?${qs.toString()}`,
        { headers: { 'x-super-admin-key': adminKey } },
      );
      if (res.ok) {
        const data = (await res.json()) as { summary: AnalyticsSummaryDTO };
        setDashSummary(data.summary);
      }
    },
    [adminKey],
  );

  useEffect(() => {
    void loadRestaurants();
  }, [loadRestaurants]);

  useEffect(() => {
    if (!selectedDashRestaurant) return;
    void loadRestaurantDashboard(
      selectedDashRestaurant.id,
      dashPeriod,
      dashDate,
      dashAllTime,
    );
  }, [selectedDashRestaurant, dashPeriod, dashDate, dashAllTime, loadRestaurantDashboard]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreatedInfo(null);
    setError(null);

    const res = await fetch(`${getApiBaseUrl()}/api/admin/restaurants`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-super-admin-key': adminKey,
      },
      body: JSON.stringify({
        name,
        slug,
        restaurantCode: restaurantCode.trim() || undefined,
        tagline: tagline || undefined,
        primaryColor,
        accentColor,
        tableCount,
        ownerName,
        ownerEmail,
        ownerPassword,
        ownerUpiId: ownerUpiId.trim() || undefined,
        ownerUpiQrUrl: ownerUpiQrUrl.trim() || undefined,
      }),
    });

    const data = (await res.json()) as {
      error?: string;
      restaurant?: RestaurantBranding;
      websitePath?: string;
    };
    if (!res.ok || !data.restaurant) {
      setError(data.error || 'Could not onboard restaurant');
      return;
    }

    setCreatedInfo({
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
    setOwnerUpiQrUrl('');
    setOwnerUpiQrPreview('');
    await loadRestaurants();
  }

  async function handleTogglePause(r: AdminRestaurant) {
    const nextPaused = !r.isPaused;
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        nextPaused
          ? `Pause "${r.name}" (${r.restaurantCode})? Customers and the Owner will be locked out until you resume (all data stays safe).`
          : `Resume "${r.name}" (${r.restaurantCode})? All tables, menus, and orders will work again immediately.`,
      )
    ) {
      return;
    }

    const res = await fetch(
      `${getApiBaseUrl()}/api/admin/restaurants/${encodeURIComponent(r.id)}/pause`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-super-admin-key': adminKey,
        },
        body: JSON.stringify({ isPaused: nextPaused }),
      },
    );
    if (!res.ok) {
      setError(`Failed to ${nextPaused ? 'pause' : 'resume'} restaurant`);
      return;
    }
    await loadRestaurants();
  }

  async function handleDeleteRestaurant(r: AdminRestaurant) {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(
        `Delete "${r.name}" (${r.restaurantCode}) and all its tables/orders?`,
      )
    ) {
      return;
    }

    const res = await fetch(
      `${getApiBaseUrl()}/api/admin/restaurants/${encodeURIComponent(r.id)}`,
      {
        method: 'DELETE',
        headers: { 'x-super-admin-key': adminKey },
      },
    );
    if (!res.ok) {
      setError('Failed to delete restaurant');
      return;
    }
    if (selectedDashRestaurant?.id === r.id) {
      setSelectedDashRestaurant(null);
      setDashSummary(null);
    }
    await loadRestaurants();
  }

  async function handlePinLocationHere(r: AdminRestaurant) {
    if (r.latitude != null && r.longitude != null) {
      if (
        typeof window !== 'undefined' &&
        !window.confirm(
          `"${r.name}" already has a ${r.geofenceRadiusMeters ?? 30}m location lock. Clear location lock?`,
        )
      ) {
        return;
      }
      const res = await fetch(
        `${getApiBaseUrl()}/api/admin/restaurants/${encodeURIComponent(r.id)}/location`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-super-admin-key': adminKey,
          },
          body: JSON.stringify({
            latitude: null,
            longitude: null,
            geofenceRadiusMeters: 30,
          }),
        },
      );
      if (!res.ok) {
        setError('Failed to clear restaurant location');
        return;
      }
      await loadRestaurants();
      return;
    }

    if (typeof window === 'undefined' || !navigator.geolocation) {
      setError('GPS geolocation is unavailable in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const res = await fetch(
          `${getApiBaseUrl()}/api/admin/restaurants/${encodeURIComponent(r.id)}/location`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              'x-super-admin-key': adminKey,
            },
            body: JSON.stringify({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              geofenceRadiusMeters: 30,
            }),
          },
        );
        if (!res.ok) {
          setError('Failed to save 30m restaurant location');
          return;
        }
        await loadRestaurants();
      },
      () => {
        setError('Location permission denied. Allow GPS to pin 30m lock.');
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  async function handleDownloadExcel(
    p: AnalyticsPeriod,
    rest?: AdminRestaurant,
    dateValue?: string,
    allTime = false,
  ) {
    try {
      setError(null);
      const qs = new URLSearchParams({ period: p });
      if (allTime) qs.set('all', '1');
      if (dateValue) qs.set('date', dateValue);
      const url = rest
        ? `${getApiBaseUrl()}/api/admin/restaurants/${encodeURIComponent(
            rest.id,
          )}/export/excel?${qs.toString()}`
        : `${getApiBaseUrl()}/api/admin/export/excel?${qs.toString()}`;
      const res = await fetch(url, {
        headers: { 'x-super-admin-key': adminKey },
      });
      if (!res.ok) throw new Error('Failed to export Excel sheet');
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = rest
        ? `admin-${rest.restaurantCode}-${p}-report.xlsx`
        : `admin-all-restaurants-${p}-report.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Excel export failed');
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-6 py-10">
      <div className="mb-6 flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm font-semibold text-stone-600 hover:text-stone-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Platform Home
        </Link>
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-stone-500">Admin Key:</span>
          <input
            type="password"
            value={adminKey}
            onChange={(e) => setAdminKey(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs"
          />
        </div>
      </div>

      <h1 className="text-2xl font-extrabold text-stone-900">
        Admin Portal — Cafés, Restaurant IDs &amp; Analytics
      </h1>
      <p className="mt-1 text-sm text-stone-500">
        Create or delete cafés, issue unique Restaurant IDs, and inspect any
        restaurant&apos;s Line, Pie, and Bar Chart dashboard.
      </p>

      {error && (
        <div className="mt-4 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">
          {error}
        </div>
      )}

      {createdInfo && (
        <div className="mt-4 rounded-2xl border border-emerald-300 bg-emerald-50 p-5 shadow-sm">
          <div className="flex items-center gap-2 text-emerald-800">
            <CheckCircle2 className="h-5 w-5" />
            <h2 className="text-base font-extrabold">
              {createdInfo.restaurant.name} Created &amp; Ready to Use!
            </h2>
          </div>

          <div className="mt-3 grid gap-2 rounded-xl bg-white p-4 text-xs text-stone-700 sm:grid-cols-2">
            <div>
              <span className="text-stone-500">User ID (Restaurant ID):</span>{' '}
              <strong className="text-sm text-stone-900">
                {createdInfo.restaurant.restaurantCode}
              </strong>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(
                    createdInfo.restaurant.restaurantCode,
                  );
                  setCopiedId(true);
                  setTimeout(() => setCopiedId(false), 2000);
                }}
                className="ml-2 inline-flex items-center gap-1 rounded bg-stone-100 px-2 py-0.5 text-[11px] font-bold text-stone-700"
              >
                <Copy className="h-3 w-3" />
                {copiedId ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div>
              <span className="text-stone-500">Gmail / Email ID:</span>{' '}
              <strong>{createdInfo.ownerEmail}</strong>
            </div>
            <div>
              <span className="text-stone-500">Password:</span>{' '}
              <strong>{createdInfo.ownerPassword}</strong>
            </div>
            <div>
              <span className="text-stone-500">Fresh Customer Website:</span>{' '}
              <Link
                href={`${createdInfo.websitePath}?preview=admin`}
                className="font-bold text-emerald-700 underline"
              >
                {createdInfo.websitePath}
              </Link>
            </div>
          </div>
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleCreate}
          className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"
        >
          <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
            <Plus className="h-4 w-4" />
            Create New Café / Restaurant ID
          </h2>
          <input
            required
            placeholder="Restaurant Name (e.g. Mocha Loft)"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setSlug(
                e.target.value
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/^-|-$/g, ''),
              );
            }}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              required
              placeholder="Website Slug (e.g. mocha-loft)"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
            <input
              placeholder="Custom ID (optional, e.g. RST-1003)"
              value={restaurantCode}
              onChange={(e) => setRestaurantCode(e.target.value.toUpperCase())}
              className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
            />
          </div>
          <input
            placeholder="Tagline"
            value={tagline}
            onChange={(e) => setTagline(e.target.value)}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-[11px] font-bold text-stone-500">
                Primary
              </label>
              <input
                type="color"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                className="h-9 w-full rounded-lg border border-stone-300"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-stone-500">Accent</label>
              <input
                type="color"
                value={accentColor}
                onChange={(e) => setAccentColor(e.target.value)}
                className="h-9 w-full rounded-lg border border-stone-300"
              />
            </div>
            <div>
              <label className="text-[11px] font-bold text-stone-500">Tables</label>
              <input
                type="number"
                min={1}
                max={100}
                value={tableCount}
                onChange={(e) => setTableCount(Number(e.target.value) || 1)}
                className="h-9 w-full rounded-lg border border-stone-300 px-2 text-sm"
              />
            </div>
          </div>

          <div className="border-t border-stone-100 pt-3">
            <p className="mb-2 text-xs font-bold text-stone-600">
              Owner Login &amp; UPI Payout Details
            </p>
            <div className="space-y-2">
              <input
                required
                placeholder="Owner Name"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
              <input
                required
                type="email"
                placeholder="Owner Gmail / Email ID"
                value={ownerEmail}
                onChange={(e) => setOwnerEmail(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
              <input
                required
                type="password"
                placeholder="Initial Password"
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value)}
                className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
              />
              <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-3">
                <input
                  placeholder="Owner UPI ID (e.g. cafe@okbizaxis)"
                  value={ownerUpiId}
                  onChange={(e) => setOwnerUpiId(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-stone-600">
                    Optional Owner UPI QR Image:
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
                        setOwnerUpiQrPreview(dataUrl);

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
                              if (pa) setOwnerUpiId(pa);
                            }
                          }
                        } catch {
                          // Fall back to image data URL if BarcodeDetector is unavailable
                        }
                        setOwnerUpiQrUrl(resolvedPayload);
                      }}
                      className="mt-1 block text-xs text-stone-600"
                    />
                  </label>
                  {(ownerUpiQrPreview || ownerUpiQrUrl) && (
                    <div className="flex items-center gap-2">
                      <img
                        src={ownerUpiQrPreview || ownerUpiQrUrl}
                        alt="Owner UPI QR Preview"
                        className="h-12 w-12 rounded-lg border border-stone-300 bg-white object-contain p-0.5"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setOwnerUpiQrUrl('');
                          setOwnerUpiQrPreview('');
                        }}
                        className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-[11px] font-bold text-stone-700"
                      >
                        Clear QR
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <button
            type="submit"
            className="w-full rounded-xl bg-stone-900 py-2.5 text-sm font-bold text-white hover:bg-stone-800"
          >
            Create Fresh Website &amp; Restaurant ID
          </button>
        </form>

        <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
              <Store className="h-4 w-4" />
              All Created Restaurants ({restaurants.length})
            </h2>
            <div className="flex flex-wrap items-center gap-1">
              {(['daily', 'monthly', 'yearly'] as AnalyticsPeriod[]).map((p) => (
                <button
                  key={`all-xlsx-${p}`}
                  type="button"
                  onClick={() => void handleDownloadExcel(p)}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold capitalize text-emerald-900 hover:bg-emerald-100"
                  title={`Download ${p} Excel report across all restaurants`}
                >
                  <FileSpreadsheet className="h-3 w-3" /> All {p} .xlsx
                </button>
              ))}
              <button
                type="button"
                onClick={() =>
                  void handleDownloadExcel(
                    'yearly',
                    undefined,
                    `${new Date().getFullYear() - 1}-01-01`,
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
                title="Download previous year Excel report across all restaurants"
              >
                <FileSpreadsheet className="h-3 w-3" /> {new Date().getFullYear() - 1} .xlsx
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadExcel('yearly', undefined, '', true)}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
                title="Download all-time Excel report across all restaurants"
              >
                <FileSpreadsheet className="h-3 w-3" /> All Time .xlsx
              </button>
            </div>
          </div>
          <div className="space-y-2.5">
            {restaurants.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-100 bg-stone-50 p-3"
              >
                <div className="flex items-center gap-3">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl text-xs font-black text-white"
                    style={{ backgroundColor: r.primaryColor }}
                  >
                    {r.logoImageUrl ? (
                      <img
                        src={r.logoImageUrl}
                        alt={r.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      r.logoText
                    )}
                  </span>
                  <div>
                    <p className="text-sm font-bold text-stone-900">
                    {r.name}{' '}
                    <span className="ml-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-extrabold text-amber-900">
                      {r.restaurantCode}
                    </span>
                    <span
                      className={`ml-1 rounded px-2 py-0.5 text-[10px] font-extrabold ${
                        r.isPaused
                          ? 'bg-red-100 text-red-700'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {r.isPaused ? 'PAUSED' : 'ACTIVE'}
                    </span>
                    <span className="ml-1 inline-flex items-center gap-0.5 rounded bg-amber-50 px-2 py-0.5 text-[10px] font-extrabold text-amber-900">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
                      {r.averageRating != null
                        ? `${r.averageRating.toFixed(1)} (${r.feedbackCount ?? 0})`
                        : 'No ratings'}
                    </span>
                  </p>
                  <p className="text-xs text-stone-500">
                    /r/{r.slug}/t/1 • {r.counts.tables} tables • {r.counts.orders} orders
                  </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleTogglePause(r)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                      r.isPaused
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'border border-orange-300 bg-orange-50 text-orange-800 hover:bg-orange-100'
                    }`}
                  >
                    {r.isPaused ? (
                      <>
                        <PlayCircle className="h-3.5 w-3.5" /> Resume
                      </>
                    ) : (
                      <>
                        <PauseCircle className="h-3.5 w-3.5" /> Pause
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handlePinLocationHere(r)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold ${
                      r.latitude != null && r.longitude != null
                        ? 'border border-emerald-300 bg-emerald-50 text-emerald-900'
                        : 'border border-stone-300 bg-white text-stone-700'
                    }`}
                    title="Pin or clear 30m GPS geofence lock"
                  >
                    <MapPin className="h-3 w-3" />
                    {r.latitude != null && r.longitude != null
                      ? `${r.geofenceRadiusMeters ?? 30}m Lock`
                      : 'Set 30m GPS'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedDashRestaurant(r)}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1.5 text-xs font-bold text-stone-950"
                  >
                    <BarChart3 className="h-3 w-3" /> Dashboard
                  </button>
                  <a
                    href={`${getApiBaseUrl()}/api/public/restaurants/${encodeURIComponent(
                      r.slug,
                    )}/print-qrs?webBase=${encodeURIComponent(
                      typeof window !== 'undefined'
                        ? window.location.origin
                        : 'http://localhost:3000',
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-bold text-stone-700"
                  >
                    <Printer className="h-3 w-3" /> QRs
                  </a>
                  <Link
                    href={`/r/${r.slug}/t/1?preview=admin`}
                    className="rounded-lg bg-stone-900 px-2.5 py-1.5 text-xs font-bold text-white"
                  >
                    View Menu
                  </Link>
                  <button
                    type="button"
                    onClick={() => void handleDeleteRestaurant(r)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100"
                    title="Delete restaurant"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Selected Restaurant Visual Analytics Dashboard */}
      {selectedDashRestaurant && dashSummary && (
        <section className="mt-8 rounded-3xl border border-stone-200 bg-stone-50 p-6 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold text-stone-900">
                {selectedDashRestaurant.name} (
                {selectedDashRestaurant.restaurantCode}) — Dashboard
              </h2>
              <p className="text-xs text-stone-500">
                Line Chart, Pie Charts, Bar Charts &amp; Top Ordered Dishes
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(['daily', 'monthly', 'yearly'] as AnalyticsPeriod[]).map((p) => (
                <button
                  key={p}
                  onClick={() => setDashPeriod(p)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold capitalize ${
                    dashPeriod === p
                      ? 'bg-stone-900 text-white'
                      : 'border border-stone-200 bg-white text-stone-700'
                  }`}
                >
                  {p}
                </button>
              ))}
              <input
                type="date"
                value={dashDate}
                onChange={(e) => {
                  setDashAllTime(false);
                  setDashDate(e.target.value);
                }}
                className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  setDashAllTime(false);
                  setDashPeriod('yearly');
                  setDashDate(`${new Date().getFullYear() - 1}-01-01`);
                }}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                  !dashAllTime &&
                  dashPeriod === 'yearly' &&
                  dashDate === `${new Date().getFullYear() - 1}-01-01`
                    ? 'border-stone-900 bg-stone-900 text-white'
                    : 'border-stone-300 bg-white text-stone-700'
                }`}
              >
                Last Year ({new Date().getFullYear() - 1})
              </button>
              <button
                type="button"
                onClick={() => {
                  setDashDate('');
                  setDashPeriod('yearly');
                  setDashAllTime(true);
                }}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                  dashAllTime
                    ? 'border-stone-900 bg-stone-900 text-white'
                    : 'border-stone-300 bg-white text-stone-700'
                }`}
              >
                All Time
              </button>
              {(['daily', 'monthly', 'yearly'] as AnalyticsPeriod[]).map((p) => (
                <button
                  key={`dash-xlsx-${p}`}
                  type="button"
                  onClick={() =>
                    void handleDownloadExcel(
                      p,
                      selectedDashRestaurant,
                      dashDate,
                      dashAllTime,
                    )
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold capitalize text-emerald-900 hover:bg-emerald-100"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" /> {p} .xlsx
                </button>
              ))}
              <button
                onClick={() => setSelectedDashRestaurant(null)}
                className="rounded-lg bg-white p-1.5 text-stone-600 shadow-sm"
                aria-label="Close dashboard"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <RestaurantCharts
            restaurant={selectedDashRestaurant}
            summary={dashSummary}
          />
        </section>
      )}
    </main>
  );
}
