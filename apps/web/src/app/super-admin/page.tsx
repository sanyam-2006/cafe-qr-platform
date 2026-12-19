'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { RestaurantBranding } from '@cafe-qr/shared';
import { ArrowLeft, Plus, Store } from 'lucide-react';
import { getApiBaseUrl } from '@/lib/api';

type AdminRestaurant = RestaurantBranding & {
  counts: { tables: number; orders: number; menuItems: number };
};

export default function SuperAdminPage() {
  const [adminKey, setAdminKey] = useState('super-admin-dev-key');
  const [restaurants, setRestaurants] = useState<AdminRestaurant[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [createdMsg, setCreatedMsg] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [tagline, setTagline] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#1e3a8a');
  const [accentColor, setAccentColor] = useState('#f59e0b');
  const [tableCount, setTableCount] = useState(5);
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('password123');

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
    setCreatedMsg(null);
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
        tagline: tagline || undefined,
        primaryColor,
        accentColor,
        tableCount,
        ownerName,
        ownerEmail,
        ownerPassword,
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

    setCreatedMsg(
      `Created ${data.restaurant.name} • Restaurant ID: ${data.restaurant.restaurantCode} • Fresh URL: ${data.websitePath}`,
    );
    setName('');
    setSlug('');
    setTagline('');
    setOwnerName('');
    setOwnerEmail('');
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
        Super Admin — Multi-Restaurant Onboarding
      </h1>
      <p className="mt-1 text-sm text-stone-500">
        Provision fresh branded café websites and unique Restaurant IDs for Desktop &
        Mobile owner apps.
      </p>

      {error && (
        <div className="mt-4 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">
          {error}
        </div>
      )}
      {createdMsg && (
        <div className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
          {createdMsg}
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleCreate}
          className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"
        >
          <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
            <Plus className="h-4 w-4" />
            Onboard New Café / Restaurant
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
          <input
            required
            placeholder="Website Slug (e.g. mocha-loft)"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm"
          />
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
            <p className="mb-2 text-xs font-bold text-stone-600">Owner Credentials</p>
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
                placeholder="Owner Email"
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
            </div>
          </div>

          <button
            type="submit"
            className="w-full rounded-xl bg-stone-900 py-2.5 text-sm font-bold text-white hover:bg-stone-800"
          >
            Create Fresh Website & Restaurant ID
          </button>
        </form>

        <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-base font-bold text-stone-900">
            <Store className="h-4 w-4" />
            Onboarded Restaurants ({restaurants.length})
          </h2>
          <div className="space-y-2.5">
            {restaurants.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between rounded-xl border border-stone-100 bg-stone-50 p-3"
              >
                <div>
                  <p className="text-sm font-bold text-stone-900">
                    {r.name}{' '}
                    <span className="ml-1 rounded bg-stone-200 px-1.5 py-0.5 text-[11px]">
                      {r.restaurantCode}
                    </span>
                  </p>
                  <p className="text-xs text-stone-500">
                    /r/{r.slug}/t/1 • {r.counts.tables} tables • {r.counts.orders} orders
                  </p>
                </div>
                <Link
                  href={`/r/${r.slug}/t/1`}
                  className="rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-bold text-white"
                >
                  Visit
                </Link>
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
