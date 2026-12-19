'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { RestaurantBranding } from '@cafe-qr/shared';
import { ArrowLeft, CheckCircle2, Copy, Plus, Printer, Store } from 'lucide-react';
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
  const [ownerBankName, setOwnerBankName] = useState('');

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

  useEffect(() => {
    void loadRestaurants();
  }, [loadRestaurants]);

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
        ownerBankName: ownerBankName.trim() || undefined,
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
    setOwnerBankName('');
    await loadRestaurants();
  }

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-6 py-10">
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
        Admin Portal — Create Café &amp; Restaurant IDs
      </h1>
      <p className="mt-1 text-sm text-stone-500">
        Create new cafés/restaurants, assign unique Restaurant IDs for Desktop &amp;
        Mobile owner login, configure payout UPI/bank, and generate their fresh website.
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
                href={createdInfo.websitePath}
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
              <div className="grid grid-cols-2 gap-2">
                <input
                  placeholder="Owner UPI ID (e.g. cafe@okaxis)"
                  value={ownerUpiId}
                  onChange={(e) => setOwnerUpiId(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                />
                <input
                  placeholder="Bank Name (e.g. HDFC •••• 1234)"
                  value={ownerBankName}
                  onChange={(e) => setOwnerBankName(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
                />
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
          <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
            <Store className="h-4 w-4" />
            All Created Restaurants ({restaurants.length})
          </h2>
          <div className="space-y-2.5">
            {restaurants.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-100 bg-stone-50 p-3"
              >
                <div>
                  <p className="text-sm font-bold text-stone-900">
                    {r.name}{' '}
                    <span className="ml-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-extrabold text-amber-900">
                      {r.restaurantCode}
                    </span>
                  </p>
                  <p className="text-xs text-stone-500">
                    /r/{r.slug}/t/1 • {r.counts.tables} tables • {r.counts.orders} orders
                    {r.ownerUpiId ? ` • UPI: ${r.ownerUpiId}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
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
                    href={`/r/${r.slug}/t/1`}
                    className="rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    Visit
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
