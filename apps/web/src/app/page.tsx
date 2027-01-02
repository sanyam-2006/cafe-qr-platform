import Link from 'next/link';
import type { RestaurantBranding } from '@cafe-qr/shared';
import { Monitor, QrCode, ShieldCheck, Store } from 'lucide-react';
import { fetchPublicRestaurants } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  let restaurants: RestaurantBranding[] = [];
  let apiError = false;
  try {
    restaurants = await fetchPublicRestaurants();
  } catch {
    apiError = true;
  }

  return (
    <main className="mx-auto min-h-screen max-w-4xl px-6 py-12">
      <div className="rounded-3xl bg-stone-900 p-8 text-white shadow-xl">
        <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-amber-300">
          <QrCode className="h-4 w-4" />
          Multi-Tenant Café & Restaurant QR Platform
        </div>
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-4xl">
          Every Café Gets Its Own Fresh Website & Restaurant ID
        </h1>
        <p className="mt-3 max-w-2xl text-sm text-stone-300">
          Customers scan a table QR code from any scanner to view the fresh menu,
          enter guest details (no login), pay via Cash or Online, track live owner prep
          ETA, and climb the Top Regular Customer Streak—while owners get live alerts on
          both Desktop and Mobile apps.
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/owner"
            className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-bold text-stone-950 transition hover:bg-amber-400"
          >
            <Monitor className="h-4 w-4" />
            Owner PC / Web Portal
          </Link>
          <Link
            href="/super-admin"
            className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-white/20"
          >
            <ShieldCheck className="h-4 w-4" />
            Super Admin Onboarding
          </Link>
        </div>
      </div>

      <section className="mt-10">
        <div className="mb-4 flex items-center gap-2">
          <Store className="h-5 w-5 text-stone-700" />
          <h2 className="text-xl font-bold text-stone-900">
            Live Fresh Café Websites
          </h2>
        </div>

        {apiError ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
            Start the backend API on <code>http://localhost:4000</code> to load the
            seeded cafés and table QR links.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {restaurants.map((rest) => (
              <div
                key={rest.id}
                className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span
                      className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl text-sm font-black text-white"
                      style={{ backgroundColor: rest.primaryColor }}
                    >
                      {rest.logoImageUrl ? (
                        <img
                          src={rest.logoImageUrl}
                          alt={rest.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        rest.logoText
                      )}
                    </span>
                    <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-bold text-stone-700">
                      ID: {rest.restaurantCode}
                    </span>
                  </div>
                  <h3 className="mt-3 text-lg font-extrabold text-stone-900">
                    {rest.name}
                  </h3>
                  <p className="mt-1 text-xs text-stone-500">{rest.tagline}</p>
                </div>

                <div className="mt-5 flex flex-wrap gap-2">
                  {[1, 2, 3].map((tableNum) => (
                    <Link
                      key={tableNum}
                      href={`/r/${rest.slug}/t/${tableNum}`}
                      className="rounded-xl px-3 py-2 text-xs font-bold text-white transition hover:opacity-90"
                      style={{ backgroundColor: rest.primaryColor }}
                    >
                      Open Table #{tableNum} QR
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
