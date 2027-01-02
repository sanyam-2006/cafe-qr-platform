'use client';

import { useEffect, useState } from 'react';
import {
  formatCurrency,
  type CustomerStreakDTO,
  type OrderDTO,
  type PublicFeedbackItemDTO,
  type RestaurantBranding,
  type SessionClosedReason,
} from '@cafe-qr/shared';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Flame,
  ReceiptText,
  Star,
  Users,
  Wallet,
} from 'lucide-react';
import { closeFeedbackSession, submitOrderFeedback } from '@/lib/api';
import { OrderReceiptModal } from './OrderReceiptModal';
import { PublicFeedbackList } from './PublicFeedbackList';
import { StreakLeaderboard } from './StreakLeaderboard';

interface LiveOrderTrackerProps {
  slug: string;
  restaurant: RestaurantBranding;
  order: OrderDTO;
  streaks: CustomerStreakDTO[];
  feedbacks?: PublicFeedbackItemDTO[];
  sessionToken: string;
  onSessionClosed: (reason: SessionClosedReason, message: string) => void;
}

const STEPS = ['NEW', 'PREPARING', 'READY', 'COMPLETED'] as const;
const STEP_LABELS: Record<(typeof STEPS)[number], string> = {
  NEW: 'Order Received',
  PREPARING: 'Preparing',
  READY: 'Order is being served',
  COMPLETED: 'Completed',
};

function formatRemaining(etaReadyAt: string | null, nowMs: number): string | null {
  if (!etaReadyAt) return null;
  const diff = new Date(etaReadyAt).getTime() - nowMs;
  if (diff <= 0) return 'Order is being served soon';
  const totalSeconds = Math.ceil(diff / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')} left`;
}

export function LiveOrderTracker({
  slug,
  restaurant,
  order,
  streaks,
  feedbacks = [],
  sessionToken,
  onSessionClosed,
}: LiveOrderTrackerProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [communityTab, setCommunityTab] = useState<'streaks' | 'feedback'>('streaks');

  // 5-Star Feedback Popup + 1-minute inactivity auto-close
  const [rating, setRating] = useState<number>(0);
  const [comment, setComment] = useState('');
  const [feedbackActivity, setFeedbackActivity] = useState(false);
  const [feedbackSecondsLeft, setFeedbackSecondsLeft] = useState(60);
  const [submittingFeedback, setSubmittingFeedback] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [submittedSnapshot, setSubmittedSnapshot] = useState<{
    rating: number;
    comment: string | null;
    submittedAt: string;
  } | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const effectiveSubmittedAt =
    order.feedbackSubmittedAt || submittedSnapshot?.submittedAt || null;
  const effectiveRating =
    order.feedbackRating ?? submittedSnapshot?.rating ?? null;
  const effectiveComment =
    order.feedbackComment ?? submittedSnapshot?.comment ?? null;

  const isThankYouActive =
    Boolean(effectiveSubmittedAt) && !order.feedbackClosedAt;
  const thankYouSecondsLeft = effectiveSubmittedAt
    ? Math.max(
        0,
        Math.ceil(
          (new Date(effectiveSubmittedAt).getTime() + 60_000 - nowMs) / 1000,
        ),
      )
    : 60;

  const shouldShowFeedback =
    (order.orderStatus === 'READY' || order.orderStatus === 'COMPLETED') &&
    (order.paymentSource === 'CASH' || order.paymentStatus === 'PAID') &&
    !effectiveSubmittedAt &&
    !order.feedbackClosedAt;

  // Auto-close after 1 minute when thank-you message is displayed after submitting feedback
  useEffect(() => {
    if (!isThankYouActive || !effectiveSubmittedAt) return;
    if (thankYouSecondsLeft > 0) return;

    if (sessionToken) {
      void closeFeedbackSession(slug, order.id, sessionToken);
    }
    onSessionClosed(
      'FEEDBACK_SUBMITTED',
      `Thank you for your response on ${restaurant.name}, visit again...`,
    );
  }, [
    isThankYouActive,
    effectiveSubmittedAt,
    thankYouSecondsLeft,
    sessionToken,
    slug,
    order.id,
    restaurant.name,
    onSessionClosed,
  ]);

  // Auto-close after 1 minute ONLY if no activity has been created on the feedback page
  useEffect(() => {
    if (!shouldShowFeedback || feedbackActivity || receiptOpen) return;

    setFeedbackSecondsLeft(60);
    const id = setInterval(() => {
      setFeedbackSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(id);
          if (sessionToken) {
            void closeFeedbackSession(slug, order.id, sessionToken);
          }
          onSessionClosed(
            'FEEDBACK_TIMEOUT',
            'No activity was created on the feedback page for 1 minute, so this session has closed automatically.',
          );
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(id);
  }, [
    shouldShowFeedback,
    feedbackActivity,
    receiptOpen,
    slug,
    order.id,
    sessionToken,
    onSessionClosed,
  ]);

  async function handleSubmitFeedback(e: React.FormEvent) {
    e.preventDefault();
    if (rating < 1 || rating > 5) {
      setFeedbackError('Please select a star rating (1 to 5 stars).');
      return;
    }
    setFeedbackError(null);
    setSubmittingFeedback(true);
    try {
      const res = await submitOrderFeedback(slug, order.id, sessionToken, {
        rating,
        comment: comment.trim() || undefined,
      });
      setSubmittedSnapshot({
        rating: res.order.feedbackRating ?? rating,
        comment: res.order.feedbackComment ?? (comment.trim() || null),
        submittedAt: res.order.feedbackSubmittedAt ?? new Date().toISOString(),
      });
    } catch (err) {
      setFeedbackError(
        err instanceof Error ? err.message : 'Unable to submit feedback',
      );
    } finally {
      setSubmittingFeedback(false);
    }
  }

  const currentStepIdx = STEPS.indexOf(
    order.orderStatus === 'CANCELLED' ? 'NEW' : order.orderStatus,
  );
  const remaining = formatRemaining(order.etaReadyAt, nowMs);
  const isAwaitingQrVerification =
    order.paymentSource === 'ONLINE' && order.paymentStatus === 'PENDING';

  return (
    <div className="space-y-5">
      {/* Live Status & Prep ETA Banner (hidden behind verification wait until owner confirms QR payment) */}
      {isAwaitingQrVerification ? (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950 shadow-md">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded-full bg-amber-200 px-3 py-1 text-xs font-bold uppercase tracking-wide text-amber-950">
              Table #{order.tableNumber} • Payment Verification
            </span>
            <span className="rounded-full bg-amber-900 px-3 py-1 text-xs font-bold text-white">
              AWAITING OWNER CONFIRMATION
            </span>
          </div>

          <div className="mt-4 flex items-start gap-3">
            <Clock className="mt-0.5 h-6 w-6 shrink-0 animate-pulse text-amber-700" />
            <div>
              <h2 className="text-xl font-extrabold">
                Waiting for Owner to Confirm Your Payment
              </h2>
              <p className="mt-1 text-sm text-amber-900/90">
                We notified <strong>{restaurant.name}</strong> about your{' '}
                <strong>{order.paymentMethodDetail || 'UPI QR'}</strong> payment of{' '}
                <strong>
                  {formatCurrency(order.totalAmount, restaurant.currencySymbol)}
                </strong>
                . Once the owner sees the money in their payment app and confirms
                here, your order will be received and kitchen preparation will begin.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div
          className="rounded-2xl p-5 text-white shadow-md"
          style={{ backgroundColor: restaurant.primaryColor }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-semibold uppercase tracking-wide">
              Table #{order.tableNumber} • Active Session
            </span>
            <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-semibold">
              {order.orderStatus === 'READY'
                ? 'Order is being served'
                : order.orderStatus}
            </span>
          </div>

          <div className="mt-4 flex items-start gap-3">
            <Clock className="mt-0.5 h-6 w-6 shrink-0 text-amber-300" />
            <div>
              {order.orderStatus === 'READY' ? (
                <>
                  <h2 className="text-xl font-bold">Order is being served</h2>
                  <p className="mt-1 text-sm text-white/85">
                    Your food is ready and being served to Table #{order.tableNumber}!
                  </p>
                </>
              ) : order.etaMinutes ? (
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
                  <h2 className="text-xl font-bold">Order Received — Sent to Kitchen</h2>
                  <p className="mt-1 text-sm text-white/85">
                    Your order is confirmed! Waiting for the café owner to share your prep/baking time in minutes.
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
                  <span className="block text-[10px] font-medium leading-tight text-white/90">
                    {STEP_LABELS[step]}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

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
                : order.paymentStatus === 'PAID'
                  ? `${order.paymentMethodDetail || 'UPI (Razorpay)'} • PAID`
                  : `${order.paymentMethodDetail || 'UPI QR'} • VERIFYING`}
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

        {(order.paymentStatus === 'PAID' || order.paymentSource === 'CASH') && (
          <button
            onClick={() => setReceiptOpen(true)}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-600 bg-emerald-50 py-3 text-sm font-extrabold text-emerald-800 transition hover:bg-emerald-100"
          >
            <ReceiptText className="h-4 w-4" />
            {order.paymentStatus === 'PAID'
              ? 'View / Print Paid Order Receipt'
              : 'View / Print Cash Order Bill'}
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

      {shouldShowFeedback && !receiptOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleSubmitFeedback}
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-[11px] font-extrabold text-emerald-900">
                Order is being served
              </span>
              {!feedbackActivity ? (
                <span className="rounded-full bg-amber-100 px-2.5 py-1 font-mono text-[11px] font-bold text-amber-900">
                  Auto-close in {feedbackSecondsLeft}s
                </span>
              ) : (
                <span className="rounded-full bg-stone-100 px-2.5 py-1 text-[11px] font-bold text-stone-600">
                  Tap Submit when ready
                </span>
              )}
            </div>

            <h3 className="mt-3 text-xl font-extrabold text-stone-900">
              How was your experience at {restaurant.name}?
            </h3>
            <p className="mt-1 text-xs text-stone-500">
              Select 1 to 5 stars below.{' '}
              {!feedbackActivity
                ? 'This page closes automatically after 1 minute if idle.'
                : 'Submitting closes this dining session.'}
            </p>

            <div className="mt-4 flex items-center justify-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => {
                    setFeedbackActivity(true);
                    setRating(star);
                  }}
                  aria-label={`Rate ${star} stars`}
                  className="rounded-xl p-2 transition hover:scale-110"
                >
                  <Star
                    className={`h-9 w-9 ${
                      star <= rating
                        ? 'fill-amber-400 text-amber-500'
                        : 'text-stone-300'
                    }`}
                  />
                </button>
              ))}
            </div>
            <p className="mt-1 text-center text-xs font-bold text-stone-700">
              {rating > 0 ? `${rating} / 5 Stars Selected` : 'Tap a star to rate'}
            </p>

            <textarea
              rows={3}
              value={comment}
              onFocus={() => setFeedbackActivity(true)}
              onChange={(e) => {
                setFeedbackActivity(true);
                setComment(e.target.value);
              }}
              placeholder="Optional: Share a quick review about food or service..."
              className="mt-4 w-full rounded-2xl border border-stone-300 p-3 text-sm focus:border-stone-900 focus:outline-none"
            />

            {feedbackError && (
              <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {feedbackError}
              </p>
            )}

            <div className="mt-4 flex gap-2">
              {(order.paymentStatus === 'PAID' || order.paymentSource === 'CASH') && (
                <button
                  type="button"
                  onClick={() => {
                    setFeedbackActivity(true);
                    setReceiptOpen(true);
                  }}
                  className="rounded-2xl border border-stone-300 px-3 py-3 text-xs font-bold text-stone-700"
                >
                  Bill / Receipt
                </button>
              )}
              <button
                type="submit"
                disabled={submittingFeedback || rating < 1}
                className="flex-1 rounded-2xl py-3 text-sm font-extrabold text-white shadow disabled:opacity-50"
                style={{ backgroundColor: restaurant.primaryColor }}
              >
                {submittingFeedback ? 'Submitting...' : 'Submit Feedback'}
              </button>
            </div>
          </form>
        </div>
      )}

      {isThankYouActive && !receiptOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-7 text-center shadow-2xl">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <p className="mt-3 text-xs font-extrabold uppercase tracking-wider text-emerald-700">
              Feedback Received
            </p>
            <h3 className="mt-2 text-xl font-extrabold leading-snug text-stone-900">
              Thank you for your response on {restaurant.name}, visit again...
            </h3>

            {effectiveRating != null && (
              <div className="mt-4 inline-flex items-center gap-1 rounded-full bg-amber-50 px-4 py-1.5">
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star
                    key={s}
                    className={`h-4 w-4 ${
                      s <= effectiveRating
                        ? 'fill-amber-400 text-amber-500'
                        : 'text-stone-300'
                    }`}
                  />
                ))}
                <span className="ml-1.5 text-xs font-extrabold text-amber-900">
                  {effectiveRating}/5
                </span>
              </div>
            )}

            {effectiveComment && (
              <p className="mt-3 rounded-2xl bg-stone-50 px-4 py-2.5 text-xs italic text-stone-600">
                &ldquo;{effectiveComment}&rdquo;
              </p>
            )}

            <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2 font-mono text-xs font-bold text-amber-900">
              Closing automatically in {thankYouSecondsLeft}s...
            </p>

            <div className="mt-4 flex gap-2">
              {(order.paymentStatus === 'PAID' || order.paymentSource === 'CASH') && (
                <button
                  type="button"
                  onClick={() => setReceiptOpen(true)}
                  className="flex-1 rounded-2xl border border-stone-300 py-2.5 text-xs font-bold text-stone-800"
                >
                  View Bill / Receipt
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (sessionToken) {
                    void closeFeedbackSession(slug, order.id, sessionToken);
                  }
                  onSessionClosed(
                    'FEEDBACK_SUBMITTED',
                    `Thank you for your response on ${restaurant.name}, visit again...`,
                  );
                }}
                className="flex-1 rounded-2xl py-2.5 text-xs font-extrabold text-white"
                style={{ backgroundColor: restaurant.primaryColor }}
              >
                Close Now
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-stone-200/70 p-1">
          <button
            type="button"
            onClick={() => setCommunityTab('streaks')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
              communityTab === 'streaks'
                ? 'bg-white text-stone-900 shadow-sm'
                : 'text-stone-600'
            }`}
          >
            <Flame className="h-3.5 w-3.5 text-amber-600" />
            Top Regular Streak
          </button>
          <button
            type="button"
            onClick={() => setCommunityTab('feedback')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
              communityTab === 'feedback'
                ? 'bg-white text-stone-900 shadow-sm'
                : 'text-stone-600'
            }`}
          >
            <Star className="h-3.5 w-3.5 text-amber-500" />
            Feedback{feedbacks.length > 0 ? ` (${feedbacks.length})` : ''}
          </button>
        </div>

        {communityTab === 'feedback' ? (
          <PublicFeedbackList
            feedbacks={feedbacks}
            accentColor={restaurant.accentColor}
          />
        ) : (
          <StreakLeaderboard
            streaks={streaks}
            accentColor={restaurant.accentColor}
          />
        )}
      </div>
    </div>
  );
}
