'use client';

import {
  formatCurrency,
  getOrderInvoiceNumber,
  type OrderDTO,
  type RestaurantBranding,
} from '@cafe-qr/shared';
import { CheckCircle2, Printer, X } from 'lucide-react';

interface OrderReceiptModalProps {
  restaurant: RestaurantBranding;
  order: OrderDTO;
  onClose: () => void;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function OrderReceiptModal({
  restaurant,
  order,
  onClose,
}: OrderReceiptModalProps) {
  const isPaid = order.paymentStatus === 'PAID';
  const invoiceNo = getOrderInvoiceNumber(order, restaurant.name);
  const billTime = new Date(
    order.paidAt || order.createdAt || order.updatedAt,
  ).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const paymentLabel =
    order.paymentMethodDetail ||
    (order.paymentSource === 'CASH' ? 'CASH' : 'UPI (Razorpay)');

  function handlePrintReceipt() {
    const win = window.open('', '_blank', 'width=460,height=680');
    if (!win) {
      window.print();
      return;
    }

    const rowsHtml = order.items
      .map(
        (item) => `
        <tr>
          <td>${escapeHtml(item.name)} × ${item.quantity}</td>
          <td style="text-align:right; font-weight:700;">${escapeHtml(
            formatCurrency(item.unitPrice * item.quantity, restaurant.currencySymbol),
          )}</td>
        </tr>`,
      )
      .join('');

    win.document.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Invoice No. ${escapeHtml(invoiceNo)}</title>
    <style>
      body { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; margin: 24px; color: #1c1917; }
      .box { max-width: 380px; margin: 0 auto; border: 1px dashed #a8a29e; border-radius: 12px; padding: 20px; }
      h1 { margin: 0; font-size: 18px; text-align: center; }
      .sub { text-align: center; font-size: 11px; color: #57534e; margin-top: 4px; }
      .hr { border-top: 1px dashed #d6d3d1; margin: 12px 0; }
      table { width: 100%; font-size: 12px; border-collapse: collapse; }
      td { padding: 4px 0; }
      .total { font-size: 15px; font-weight: 900; display: flex; justify-content: space-between; }
      .paid { text-align: center; margin-top: 12px; padding: 6px; background: ${isPaid ? '#dcfce7' : '#fef3c7'}; color: ${isPaid ? '#166534' : '#92400e'}; font-weight: 800; border-radius: 8px; font-size: 12px; }
      @media print { .no-print { display: none; } }
    </style>
  </head>
  <body>
    <div class="box">
      <h1>${escapeHtml(restaurant.name)}</h1>
      <div class="sub">${escapeHtml(restaurant.address || '')} • ID: ${escapeHtml(restaurant.restaurantCode)}</div>
      <div class="hr"></div>
      <div style="font-size:12px; line-height:1.6;">
        <div><strong>Invoice No.:</strong> ${escapeHtml(invoiceNo)}</div>
        <div><strong>Table:</strong> #${order.tableNumber}</div>
        <div><strong>Customer:</strong> ${escapeHtml(order.customerName)} (${escapeHtml(order.customerMobile)})</div>
        <div><strong>Guests:</strong> ${order.adultsCount} Adults, ${order.childrenCount} Children</div>
        <div><strong>${isPaid ? 'Paid At' : 'Order Time'}:</strong> ${escapeHtml(billTime)}</div>
        <div><strong>Method:</strong> ${escapeHtml(paymentLabel)}</div>
        ${
          order.razorpayPaymentId
            ? `<div><strong>Txn ID:</strong> ${escapeHtml(order.razorpayPaymentId)}</div>`
            : ''
        }
        ${
          order.paymentSource === 'ONLINE' && restaurant.ownerUpiId
            ? `<div><strong>Paid To:</strong> ${escapeHtml(restaurant.ownerUpiId)}</div>`
            : ''
        }
      </div>
      <div class="hr"></div>
      <table>${rowsHtml}</table>
      <div class="hr"></div>
      <div class="total">
        <span>${isPaid ? 'TOTAL PAID' : 'TOTAL BILL (CASH)'}</span>
        <span>${escapeHtml(formatCurrency(order.totalAmount, restaurant.currencySymbol))}</span>
      </div>
      <div class="paid">${isPaid ? 'PAYMENT COMPLETED • PAID' : 'CASH BILL • PAY AT TABLE / COUNTER'}</div>
    </div>
    <div class="no-print" style="text-align:center; margin-top:16px;">
      <button onclick="window.print()" style="padding:10px 18px; font-weight:800; cursor:pointer;">Print / Save PDF</button>
    </div>
  </body>
</html>`);
    win.document.close();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-100 pb-3">
          <div className={`flex items-center gap-2 ${isPaid ? 'text-emerald-700' : 'text-amber-700'}`}>
            <CheckCircle2 className="h-5 w-5" />
            <span className="text-sm font-extrabold uppercase tracking-wide">
              {isPaid ? 'Payment Receipt • PAID' : 'Cash Bill • PAY AT TABLE'}
            </span>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg bg-stone-100 p-1.5 text-stone-600"
            aria-label="Close receipt"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-4">
          <div className="text-center">
            <h3 className="text-lg font-extrabold text-stone-900">
              {restaurant.name}
            </h3>
            <p className="text-xs text-stone-500">
              {restaurant.address ? `${restaurant.address} • ` : ''}
              ID: {restaurant.restaurantCode}
            </p>
          </div>

          <div className="my-3 border-t border-dashed border-stone-300" />

          <div className="space-y-1 text-xs text-stone-700">
            <div className="flex justify-between">
              <span className="text-stone-500">Invoice No.</span>
              <span className="font-mono font-bold">{invoiceNo}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-500">Table</span>
              <span className="font-bold">Table #{order.tableNumber}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-500">Customer</span>
              <span className="font-bold">
                {order.customerName} ({order.customerMobile})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-500">Party</span>
              <span className="font-bold">
                {order.adultsCount} Adults, {order.childrenCount} Children
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-500">{isPaid ? 'Paid At' : 'Order Time'}</span>
              <span className="font-bold">{billTime}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-500">Payment</span>
              <span className="font-bold">{paymentLabel}</span>
            </div>
            {order.razorpayPaymentId && (
              <div className="flex justify-between">
                <span className="text-stone-500">Razorpay Txn ID</span>
                <span className="font-mono text-[11px] font-bold">
                  {order.razorpayPaymentId}
                </span>
              </div>
            )}
            {order.paymentSource === 'ONLINE' && restaurant.ownerUpiId && (
              <div className="flex justify-between">
                <span className="text-stone-500">Credited To</span>
                <span className="font-bold">{restaurant.ownerUpiId}</span>
              </div>
            )}
          </div>

          <div className="my-3 border-t border-dashed border-stone-300" />

          <div className="space-y-1.5 text-sm">
            {order.items.map((item) => (
              <div key={item.id} className="flex justify-between text-stone-800">
                <span>
                  {item.quantity} × {item.name}
                </span>
                <span className="font-semibold">
                  {formatCurrency(
                    item.unitPrice * item.quantity,
                    restaurant.currencySymbol,
                  )}
                </span>
              </div>
            ))}
          </div>

          <div className="my-3 border-t border-dashed border-stone-300" />

          <div className="flex items-center justify-between text-base font-black text-stone-900">
            <span>{isPaid ? 'Total Paid' : 'Total Cash Bill'}</span>
            <span>{formatCurrency(order.totalAmount, restaurant.currencySymbol)}</span>
          </div>
        </div>

        <button
          onClick={handlePrintReceipt}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-extrabold text-white shadow"
          style={{ backgroundColor: restaurant.primaryColor }}
        >
          <Printer className="h-4 w-4" />
          {isPaid ? 'Print / Save PDF Receipt' : 'Print / Save Cash Bill'}
        </button>
      </div>
    </div>
  );
}
