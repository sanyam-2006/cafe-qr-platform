import { useEffect, useState } from 'react';
import type { DiningTableDTO, RestaurantBranding } from '@cafe-qr/shared';
import QRCode from 'qrcode';
import { Plus, Unlock } from 'lucide-react';
import { WEB_BASE_URL } from '../lib/api';

interface TablesQrPanelProps {
  restaurant: RestaurantBranding;
  tables: DiningTableDTO[];
  onAddTable: () => Promise<void>;
  onFreeTable: (tableId: string) => Promise<void>;
}

export function TablesQrPanel({
  restaurant,
  tables,
  onAddTable,
  onFreeTable,
}: TablesQrPanelProps) {
  const [qrMap, setQrMap] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    async function generateAll() {
      const next: Record<string, string> = {};
      for (const table of tables) {
        const url = `${WEB_BASE_URL}/r/${restaurant.slug}/t/${table.tableNumber}`;
        next[table.id] = await QRCode.toDataURL(url, { width: 180, margin: 1 });
      }
      if (!cancelled) setQrMap(next);
    }
    void generateAll();
    return () => {
      cancelled = true;
    };
  }, [restaurant.slug, tables]);

  return (
    <div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 16,
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>
            Tables & Printable QR Codes
          </h2>
          <p style={{ margin: 0, fontSize: 12, color: '#78716c' }}>
            Each table QR opens {restaurant.name}&apos;s fresh website directly
          </p>
        </div>
        <button
          onClick={() => void onAddTable()}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '9px 14px',
            borderRadius: 10,
            border: 'none',
            background: restaurant.primaryColor,
            color: '#fff',
            fontWeight: 700,
            fontSize: 13,
            cursor: 'pointer',
          }}
        >
          <Plus size={15} /> Add Table
        </button>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
          gap: 14,
        }}
      >
        {tables.map((table) => {
          const url = `${WEB_BASE_URL}/r/${restaurant.slug}/t/${table.tableNumber}`;
          const reserved = table.status === 'RESERVED';
          return (
            <div
              key={table.id}
              style={{
                background: '#fff',
                borderRadius: 16,
                padding: 16,
                border: reserved ? '2px solid #f59e0b' : '1px solid #e7e5e4',
                textAlign: 'center',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 10,
                }}
              >
                <strong style={{ fontSize: 15 }}>Table #{table.tableNumber}</strong>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    padding: '3px 8px',
                    borderRadius: 999,
                    background: reserved ? '#fef3c7' : '#dcfce7',
                    color: reserved ? '#92400e' : '#166534',
                  }}
                >
                  {table.status}
                </span>
              </div>

              {qrMap[table.id] && (
                <img
                  src={qrMap[table.id]}
                  alt={`Table ${table.tableNumber} QR`}
                  style={{ width: 150, height: 150, borderRadius: 8 }}
                />
              )}

              <p
                style={{
                  margin: '8px 0',
                  fontSize: 10,
                  color: '#78716c',
                  wordBreak: 'break-all',
                }}
              >
                {url}
              </p>

              {reserved && (
                <button
                  onClick={() => void onFreeTable(table.id)}
                  style={{
                    marginTop: 6,
                    width: '100%',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    padding: '7px 10px',
                    borderRadius: 8,
                    border: '1px solid #d6d3d1',
                    background: '#fafaf9',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  <Unlock size={13} /> Free Table Manually
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
