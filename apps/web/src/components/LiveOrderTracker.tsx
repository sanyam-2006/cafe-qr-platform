'use client';

import { useEffect, useState } from 'react';
import {
  formatCurrency,
  type CustomerStreakDTO,
  type OrderDTO,
  type RestaurantBranding,
} from '@cafe-qr/shared';
import { CheckCircle2, Clock, CreditCard, ReceiptText, Users, Wallet } from 'lucide-react';
import { OrderReceiptModal } from './OrderReceiptModal';
import { StreakLeaderboard } from './StreakLeaderboard';

interface LiveOrderTrackerProps {
  restaurant: RestaurantBranding;
  order: OrderDTO;
  streaks: CustomerStreakDTO[];
}

const STEPS = ['NEW', 'PREPARING', 'READY', 'COMPLETED'] as const;

function formatRemaining(etaReadyAt: string | null, nowMs: number): string | null {
  if (!etaReadyAt) return null;
  const diff = new Date(etaReadyAt).getTime() - nowMs;
  if (diff <= 0) return 'Ready any moment';
  const totalSeconds = Math.ceil(diff / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')} left`;
}

export function LiveOrderTracker({
  restaurant,
  order,
  streaks,
}: LiveOrderTrackerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [receiptOpen, setReceiptOpen] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const currentStepIdx = STEPS.indexOf(
    order.orderStatus === 'CANCELLED' ? 'NEW' : order.orderStatus,
  );
  const remaining = formatRemaining(order.etaReadyAt, nowMs);

  return (
    <div className="space-y-5">
      {/* Live Status & Prep ETA Banner */}
      <div
        className="rounded-2xl p-5 text-white shadow-md"
        style={{ backgroundColor: restaurant.primaryColor }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-semibold uppercase tracking-wide">
            Table #{order.tableNumber} • Active Session
          </span>
          <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-semibold">
            {order.orderStatus}
          </span>
        </div>

        <div className="mt-4 flex items-start gap-3">
          <Clock className="mt-0.5 h-6 w-6 shrink-0 text-amber-300" />
          <div>
            {order.etaMinutes ? (
              <>
                <h2 className="text-xl font-bold">
                  Ready in ~{order.etaMinutes} minutes
                  {remaining ? ` (${remaining})` : ''}
                </h2>
                <p className="mt-1 text-sm text-white/85">
                  {order.etaNote ||
                    'The kitchen has received your order and sent your baking/prep time.'}
                </p>
              </>
            ) : (
              <>
                <h2 className="text-xl font-bold">Order Sent to Kitchen</h2>
                <p className="mt-1 text-sm text-white/85">
                  Waiting for the café owner to confirm your prep/baking time in minutes.
                </p>
              </>
            )}
          </div>
        </div>

        {/* Progress Steps */}
        <div className="mt-5 grid grid-cols-4 gap-2">
          {STEPS.map((step, idx) => {
            const active = idx <= currentStepIdx;
            return (
              <div key={step} className="text-center">
                <div
                  className={`mx-auto mb-1.5 flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                    active
                      ? 'bg-amber-400 text-stone-950'
                      : 'bg-white/15 text-white/60'
                  }`}
                >
                  {active ? <CheckCircle2 className="h-4 w-4" /> : idx + 1}
                </div>
                <span className="block text-[11px] font-medium text-white/90">
                  {step}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Guest & Payment Summary */}
      <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-stone-400">
              Guest Details
            </p>
            <p className="mt-0.5 text-base font-bold text-stone-900">
              {order.customerName} • {order.customerMobile}
            </p>
            <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-stone-600">
              <Users className="h-3.5 w-3.5" />
              Adults: <strong>{order.adultsCount}</strong>, Children:{' '}
              <strong>{order.childrenCount}</strong>
            </p>
          </div>

          <div className="text-right">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                order.paymentSource === 'CASH'
                  ? 'bg-amber-100 text-amber-900'
                  : 'bg-emerald-100 text-emerald-900'
              }`}
            >
              {order.paymentSource === 'CASH' ? (
                <Wallet className="h-3.5 w-3.5" />
              ) : (
                <CreditCard className="h-3.5 w-3.5" />
              )}
              {order.paymentSource === 'CASH'
                ? order.paymentStatus === 'PAID'
                  ? 'CASH • PAID'
                  : 'CASH • PAY AT TABLE/COUNTER'
                : `${order.paymentMethodDetail || 'UPI (Razorpay)'} • PAID`}
            </span>
          </div>
        </div>

        <div className="mt-4 space-y-2">
          {order.items.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between text-sm text-stone-700"
            >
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

        <div className="mt-4 flex items-center justify-between border-t border-stone-100 pt-3 text-base font-bold text-stone-900">
          <span>Total</span>
          <span>{formatCurrency(order.totalAmount, restaurant.currencySymbol)}</span>
        </div>

        {order.paymentStatus === 'PAID' && (
          <button
            onClick={() => setReceiptOpen(true)}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-600 bg-emerald-50 py-3 text-sm font-extrabold text-emerald-800 transition hover:bg-emerald-100"
          >
            <ReceiptText className="h-4 w-4" />
            View / Print Paid Order Receipt
          </button>
        )}

        <p className="mt-3 text-xs text-stone-500">
          If you close this browser and re-scan Table #{order.tableNumber}&apos;s QR
          code on this phone, you will automatically return right here until payment is
          completed.
        </p>
      </div>

      {receiptOpen && (
        <OrderReceiptModal
          restaurant={restaurant}
          order={order}
          onClose={() => setReceiptOpen(false)}
        />
      )}

      <StreakLeaderboard streaks={streaks} accentColor={restaurant.accentColor} />
    </div>
  );
}
