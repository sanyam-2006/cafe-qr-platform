import { useEffect, useState } from 'react';
import type { DiningTableDTO, RestaurantBranding } from '@cafe-qr/shared';
import QRCode from 'qrcode';
import { Download, Plus, Printer, Unlock } from 'lucide-react';
import { API_BASE_URL, WEB_BASE_URL } from '../lib/api';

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
  const [webBaseUrl, setWebBaseUrl] = useState(WEB_BASE_URL);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});

  const normalizedWebBase = webBaseUrl.trim().replace(/\/+$/, '') || WEB_BASE_URL;

  useEffect(() => {
    let cancelled = false;
    async function generateAll() {
      const next: Record<string, string> = {};
      for (const table of tables) {
        const url = `${normalizedWebBase}/r/${restaurant.slug}/t/${table.tableNumber}`;
        next[table.id] = await QRCode.toDataURL(url, { width: 220, margin: 1 });
      }
      if (!cancelled) setQrMap(next);
    }
    void generateAll();
    return () => {
      cancelled = true;
    };
  }, [restaurant.slug, tables, normalizedWebBase]);

  function openPrintSheet(tableNumber?: number) {
    const qs = new URLSearchParams({ webBase: normalizedWebBase });
    if (tableNumber) qs.set('table', String(tableNumber));
    const printUrl = `${API_BASE_URL}/api/public/restaurants/${encodeURIComponent(
      restaurant.slug,
    )}/print-qrs?${qs.toString()}`;
    window.open(printUrl, '_blank', 'noopener,noreferrer');
  }

  function downloadQrPng(table: DiningTableDTO) {
    const dataUrl = qrMap[table.id];
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${restaurant.slug}-table-${table.tableNumber}-qr.png`;
    link.click();
  }

  return (
    <div>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          marginBottom: 14,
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

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            onClick={() => openPrintSheet()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '9px 14px',
              borderRadius: 10,
              border: '1px solid #d6d3d1',
              background: '#fff',
              color: '#1c1917',
              fontWeight: 700,
              fontSize: 13,
              cursor: 'pointer',
            }}
          >
            <Printer size={15} /> Print All Tables (Paper)
          </button>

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
      </div>

      {/* Editable Website URL for QR codes (use Wi-Fi IP or live domain for phone scanning) */}
      <div
        style={{
          background: '#fff',
          borderRadius: 14,
          padding: '10px 14px',
          border: '1px solid #e7e5e4',
          marginBottom: 16,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <span style={{ fontSize: 12, fontWeight: 700, color: '#57534e' }}>
          Customer Website Base URL:
        </span>
        <input
          value={webBaseUrl}
          onChange={(e) => setWebBaseUrl(e.target.value)}
          placeholder="e.g. http://192.168.29.138:3000"
          style={{
            flex: 1,
            minWidth: 220,
            padding: '6px 10px',
            borderRadius: 8,
            border: '1px solid #d6d3d1',
            fontSize: 12,
          }}
        />
        <span style={{ fontSize: 11, color: '#78716c' }}>
          Use your Wi-Fi IP (e.g. http://192.168.x.x:3000) when scanning printed QRs with a phone
        </span>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))',
          gap: 14,
        }}
      >
        {tables.map((table) => {
          const url = `${normalizedWebBase}/r/${restaurant.slug}/t/${table.tableNumber}`;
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
                  style={{ width: 156, height: 156, borderRadius: 8 }}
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

              <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                <button
                  onClick={() => openPrintSheet(table.tableNumber)}
                  style={actionBtnStyle}
                >
                  <Printer size={13} /> Print Paper
                </button>
                <button
                  onClick={() => downloadQrPng(table)}
                  style={actionBtnStyle}
                >
                  <Download size={13} /> PNG
                </button>
              </div>

              {reserved && (
                <button
                  onClick={() => void onFreeTable(table.id)}
                  style={{
                    marginTop: 8,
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

const actionBtnStyle: React.CSSProperties = {
  flex: 1,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 5,
  padding: '7px 8px',
  borderRadius: 8,
  border: '1px solid #d6d3d1',
  background: '#fafaf9',
  fontSize: 12,
  fontWeight: 700,
  cursor: 'pointer',
};
