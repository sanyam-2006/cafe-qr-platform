import { cookies } from 'next/headers';
import type { TableScanState } from '@cafe-qr/shared';
import { TableOrderingView } from '@/components/TableOrderingView';
import { getSessionCookieName, scanTableQr } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function TableQrPage({
  params,
}: {
  params: Promise<{ slug: string; table: string }>;
}) {
  const { slug, table } = await params;
  const tableNumber = Math.max(1, Number.parseInt(table, 10) || 1);

  let initialScanState: TableScanState | null = null;
  try {
    const cookieStore = await cookies();
    const sessionToken =
      cookieStore.get(getSessionCookieName(slug, tableNumber))?.value ?? null;
    // Keep SSR fast (<1.8s) so Render never hits a 502 gateway timeout if API is cold-starting
    initialScanState = await scanTableQr(slug, tableNumber, sessionToken, 1800);
  } catch {
    initialScanState = null;
  }

  return (
    <TableOrderingView
      slug={slug}
      tableNumber={tableNumber}
      initialScanState={initialScanState}
    />
  );
}
