import { useState } from 'react';
import {
  formatCurrency,
  getOrderInvoiceNumber,
  type OrderDTO,
  type OrderStatus,
  type RestaurantBranding,
} from '@cafe-qr/shared';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Printer,
  Users,
  Wallet,
} from 'lucide-react';

type OrderStatusFilter = 'current' | 'completed' | 'all';

interface OrdersPanelProps {
  restaurant: RestaurantBranding;
  orders: OrderDTO[];
  orderDate: string;
  onChangeOrderDate: (date: string) => void;
  onSendEta: (orderId: string, minutes: number) => Promise<void>;
  onUpdateStatus: (orderId: string, status: OrderStatus) => Promise<void>;
  onMarkPaidAndFree: (orderId: string) => Promise<void>;
}

export function OrdersPanel({
  restaurant,
  orders,
  orderDate,
  onChangeOrderDate,
  onSendEta,
  onUpdateStatus,
  onMarkPaidAndFree,
}: OrdersPanelProps) {
  const [customMins, setCustomMins] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>('current');
  const todayStr = new Date().toISOString().slice(0, 10);

  const currentOrders = orders.filter(
    (o) => o.orderStatus !== 'COMPLETED' && o.orderStatus !== 'CANCELLED',
  );
  const completedOrders = orders.filter(
    (o) => o.orderStatus === 'COMPLETED' || o.orderStatus === 'CANCELLED',
  );
  const visibleOrders =
    statusFilter === 'current'
      ? currentOrders
      : statusFilter === 'completed'
        ? completedOrders
        : orders;

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div
        style={{
          ...cardStyle,
          padding: '10px 14px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
          {(
            [
              ['current', `Current Orders (${currentOrders.length})`],
              ['completed', `Completed (${completedOrders.length})`],
              ['all', `All (${orders.length})`],
            ] as Array<[OrderStatusFilter, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setStatusFilter(key)}
              style={{
                padding: '6px 12px',
                borderRadius: 9,
                border: 'none',
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
                background:
                  statusFilter === key ? restaurant.primaryColor : '#f5f5f4',
                color: statusFilter === key ? '#fff' : '#44403c',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: '#57534e' }}>
            Date:
          </span>
          <input
            type="date"
            value={orderDate}
            onChange={(e) => onChangeOrderDate(e.target.value)}
            style={{
              padding: '5px 8px',
              borderRadius: 8,
              border: '1px solid #d6d3d1',
              fontSize: 12,
            }}
          />
          <button
            onClick={() => onChangeOrderDate(todayStr)}
            style={secondaryActionStyle}
          >
            Today
          </button>
          {orderDate && (
            <button
              onClick={() => onChangeOrderDate('')}
              style={secondaryActionStyle}
            >
              All Dates
            </button>
          )}
        </div>
      </div>

      {visibleOrders.length === 0 && (
        <div style={cardStyle}>
          <p style={{ margin: 0, color: '#78716c', fontSize: 14 }}>
            {statusFilter === 'current'
              ? 'No current active orders right now. New table QR orders will pop up on screen automatically.'
              : 'No orders match this filter.'}
          </p>
        </div>
      )}

      {visibleOrders.map((order) => {
        const isCash = order.paymentSource === 'CASH';
        const isPendingPay = order.paymentStatus === 'PENDING';
        return (
          <div
            key={order.id}
            style={{
              ...cardStyle,
              borderLeft: `6px solid ${
                order.orderStatus === 'NEW'
                  ? '#ea580c'
                  : order.orderStatus === 'COMPLETED'
                    ? '#16a34a'
                    : '#f59e0b'
              }`,
            }}
          >
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                gap: 12,
                paddingBottom: 12,
                borderBottom: '1px solid #f5f5f4',
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span
                    style={{
                      background: restaurant.primaryColor,
                      color: '#fff',
                      padding: '4px 10px',
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: 800,
                    }}
                  >
                    Table #{order.tableNumber}
                  </span>
                  <span
                    style={{
                      background: '#f5f5f4',
                      padding: '4px 10px',
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: 700,
                    }}
                  >
                    {order.orderStatus}
                  </span>
                  {order.etaMinutes && (
                    <span
                      style={{
                        background: '#fef3c7',
                        color: '#92400e',
                        padding: '4px 10px',
                        borderRadius: 999,
                        fontSize: 12,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <Clock size={12} /> ETA {order.etaMinutes} min
                    </span>
                  )}
                </div>

                <h3 style={{ margin: '8px 0 2px', fontSize: 16, fontWeight: 800 }}>
                  {order.customerName} • {order.customerMobile}
                </h3>
                <p
                  style={{
                    margin: 0,
                    fontSize: 12,
                    color: '#57534e',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Users size={13} /> Adults: <strong>{order.adultsCount}</strong>,
                  Children: <strong>{order.childrenCount}</strong>
                </p>
              </div>

              <div style={{ textAlign: 'right' }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '5px 12px',
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 800,
                    background: isCash ? '#fef3c7' : '#dcfce7',
                    color: isCash ? '#92400e' : '#166534',
                  }}
                >
                  {isCash ? <Wallet size={13} /> : <CreditCard size={13} />}
                  {isCash
                    ? isPendingPay
                      ? 'CASH • COLLECT AT TABLE'
                      : 'CASH • PAID'
                    : isPendingPay
                      ? `${order.paymentMethodDetail || 'UPI QR'} • VERIFY PAYMENT`
                      : `${order.paymentMethodDetail || 'UPI (Razorpay)'} • PAID`}
                </span>
                <p style={{ margin: '6px 0 0', fontSize: 18, fontWeight: 900 }}>
                  {formatCurrency(order.totalAmount, restaurant.currencySymbol)}
                </p>
                {order.razorpayPaymentId && (
                  <p style={{ margin: '2px 0 0', fontSize: 10, color: '#57534e' }}>
                    Txn: {order.razorpayPaymentId}
                  </p>
                )}
              </div>
            </div>

            {/* Items */}
            <div style={{ margin: '10px 0', display: 'grid', gap: 4 }}>
              {order.items.map((item) => (
                <div
                  key={item.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 13,
                  }}
                >
                  <span>
                    {item.quantity} × {item.name}
                  </span>
                  <strong>
                    {formatCurrency(
                      item.quantity * item.unitPrice,
                      restaurant.currencySymbol,
                    )}
                  </strong>
                </div>
              ))}
            </div>

            {/* Owner Actions: Send ETA + Status + Cash Collect */}
            {order.orderStatus !== 'COMPLETED' && order.orderStatus !== 'CANCELLED' && (
              <div
                style={{
                  marginTop: 12,
                  paddingTop: 12,
                  borderTop: '1px solid #f5f5f4',
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 8,
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: '#57534e' }}>
                    Send Prep ETA:
                  </span>
                  {[10, 15, 20, 30].map((mins) => (
                    <button
                      key={mins}
                      onClick={() => void onSendEta(order.id, mins)}
                      style={etaBtnStyle}
                    >
                      {mins}m
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={180}
                    placeholder="min"
                    value={customMins[order.id] ?? ''}
                    onChange={(e) =>
                      setCustomMins((prev) => ({
                        ...prev,
                        [order.id]: e.target.value,
                      }))
                    }
                    style={{
                      width: 56,
                      padding: '5px 8px',
                      borderRadius: 8,
                      border: '1px solid #d6d3d1',
                      fontSize: 12,
                    }}
                  />
                  <button
                    onClick={() => {
                      const val = Number(customMins[order.id]);
                      if (val >= 1) void onSendEta(order.id, val);
                    }}
                    style={etaBtnStyle}
                  >
                    Send
                  </button>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {order.orderStatus !== 'READY' && (
                    <button
                      onClick={() => void onUpdateStatus(order.id, 'READY')}
                      style={secondaryActionStyle}
                    >
                      Mark Ready
                    </button>
                  )}

                  {isPendingPay ? (
                    <button
                      onClick={() => void onMarkPaidAndFree(order.id)}
                      style={primaryActionStyle}
                    >
                      <CheckCircle2 size={14} />
                      Cash Collected & Free Table
                    </button>
                  ) : (
                    <button
                      onClick={() => void onUpdateStatus(order.id, 'COMPLETED')}
                      style={primaryActionStyle}
                    >
                      <CheckCircle2 size={14} />
                      Complete & Free Table
                    </button>
                  )}
                </div>
              </div>
            )}
            {order.paymentStatus === 'PAID' && (
              <div
                style={{
                  marginTop: 10,
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: 8,
                }}
              >
                <button
                  onClick={() => downloadDesktopReceipt(restaurant, order)}
                  style={{
                    ...secondaryActionStyle,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Download size={13} /> Download Receipt
                </button>
                <button
                  onClick={() => printDesktopReceipt(restaurant, order)}
                  style={{
                    ...secondaryActionStyle,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Printer size={13} /> Print Receipt
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function buildDesktopReceiptHtml(
  restaurant: RestaurantBranding,
  order: OrderDTO,
  autoPrint: boolean,
): string {
  const invoiceNo = getOrderInvoiceNumber(order, restaurant.name);
  const rows = order.items
    .map(
      (i) =>
        `<tr><td>${i.quantity} × ${i.name}</td><td style="text-align:right">${formatCurrency(
          i.unitPrice * i.quantity,
          restaurant.currencySymbol,
        )}</td></tr>`,
    )
    .join('');

  return `<!doctype html><html><body style="font-family:monospace;padding:24px;color:#1c1917;">
    <div style="max-width:380px;margin:0 auto;border:1px dashed #a8a29e;border-radius:12px;padding:18px;">
      <h2 style="margin:0;text-align:center">${restaurant.name}</h2>
      <p style="text-align:center;font-size:12px;margin:4px 0 0;">ID: ${restaurant.restaurantCode} • Table #${order.tableNumber}</p>
      <hr/>
      <p style="font-size:12px;line-height:1.6;">Invoice No.: <strong>${invoiceNo}</strong><br/>
      Guest: ${order.customerName} (${order.customerMobile})<br/>
      Party: ${order.adultsCount} Adults, ${order.childrenCount} Children<br/>
      Method: ${order.paymentMethodDetail || order.paymentSource}<br/>
      ${order.razorpayPaymentId ? `Txn ID: ${order.razorpayPaymentId}<br/>` : ''}
      ${order.paymentSource === 'ONLINE' && restaurant.ownerUpiId ? `Settled To: ${restaurant.ownerUpiId}<br/>` : ''}
      Paid At: ${new Date(order.paidAt || order.updatedAt).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'medium',
        timeStyle: 'short',
      })}</p>
      <hr/>
      <table style="width:100%;font-size:12px">${rows}</table>
      <hr/>
      <h3 style="display:flex;justify-content:space-between;margin:8px 0 0;"><span>Total Paid</span><span>${formatCurrency(order.totalAmount, restaurant.currencySymbol)}</span></h3>
      <p style="text-align:center;margin:12px 0 0;padding:6px;background:#dcfce7;color:#166534;font-weight:800;border-radius:8px;font-size:12px;">PAYMENT COMPLETED • PAID</p>
    </div>
    ${autoPrint ? '<script>window.print()</script>' : ''}
  </body></html>`;
}

export function printDesktopReceipt(
  restaurant: RestaurantBranding,
  order: OrderDTO,
): void {
  const win = window.open('', '_blank', 'width=440,height=660');
  if (!win) return;
  win.document.write(buildDesktopReceiptHtml(restaurant, order, true));
  win.document.close();
}

export function downloadDesktopReceipt(
  restaurant: RestaurantBranding,
  order: OrderDTO,
): void {
  const html = buildDesktopReceiptHtml(restaurant, order, false);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const invoiceNo = getOrderInvoiceNumber(order, restaurant.name);
  const link = document.createElement('a');
  link.href = url;
  link.download = `invoice-${restaurant.restaurantCode}-T${order.tableNumber}-${invoiceNo}.html`;
  link.click();
  URL.revokeObjectURL(url);
}

const cardStyle: React.CSSProperties = {
  background: '#ffffff',
  borderRadius: 16,
  padding: 18,
  border: '1px solid #e7e5e4',
  boxShadow: '0 2px 10px rgba(0,0,0,0.03)',
};

const etaBtnStyle: React.CSSProperties = {
  padding: '5px 10px',
  borderRadius: 8,
  border: '1px solid #f59e0b',
  background: '#fffbeb',
  color: '#92400e',
  fontWeight: 700,
  fontSize: 12,
  cursor: 'pointer',
};

const secondaryActionStyle: React.CSSProperties = {
  padding: '7px 12px',
  borderRadius: 10,
  border: '1px solid #d6d3d1',
  background: '#ffffff',
  fontWeight: 700,
  fontSize: 12,
  cursor: 'pointer',
};

const primaryActionStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '7px 14px',
  borderRadius: 10,
  border: 'none',
  background: '#16a34a',
  color: '#ffffff',
  fontWeight: 800,
  fontSize: 12,
  cursor: 'pointer',
};
