import { TableOrderingView } from '@/components/TableOrderingView';

export default async function TableQrPage({
  params,
}: {
  params: Promise<{ slug: string; table: string }>;
}) {
  const { slug, table } = await params;
  const tableNumber = Math.max(1, Number.parseInt(table, 10) || 1);

  return <TableOrderingView slug={slug} tableNumber={tableNumber} />;
}
