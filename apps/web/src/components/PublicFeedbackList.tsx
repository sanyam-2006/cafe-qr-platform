'use client';

import type { PublicFeedbackItemDTO } from '@cafe-qr/shared';
import { MessageSquareQuote, Star } from 'lucide-react';

interface PublicFeedbackListProps {
  feedbacks: PublicFeedbackItemDTO[];
  accentColor?: string;
}

export function PublicFeedbackList({
  feedbacks,
  accentColor = '#f59e0b',
}: PublicFeedbackListProps) {
  const avg =
    feedbacks.length > 0
      ? (
          feedbacks.reduce((sum, item) => sum + item.rating, 0) /
          feedbacks.length
        ).toFixed(1)
      : null;

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-xl text-white"
            style={{ backgroundColor: accentColor }}
          >
            <MessageSquareQuote className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-stone-900">
              Customer Feedback
            </h2>
            <p className="text-xs text-stone-500">
              Verified guest ratings &amp; reviews for this café
            </p>
          </div>
        </div>
        {avg && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 text-xs font-extrabold text-amber-900">
            <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
            {avg} ({feedbacks.length})
          </span>
        )}
      </div>

      {feedbacks.length === 0 ? (
        <p className="rounded-xl bg-stone-50 p-4 text-center text-sm text-stone-500">
          No customer feedback yet. Be the first guest to rate your visit!
        </p>
      ) : (
        <div className="space-y-2.5">
          {feedbacks.map((fb) => (
            <div
              key={fb.id}
              className="rounded-xl border border-stone-100 bg-stone-50/70 px-4 py-3"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-stone-900">
                  {fb.customerName}
                </p>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star
                      key={star}
                      className={`h-3.5 w-3.5 ${
                        star <= fb.rating
                          ? 'fill-amber-400 text-amber-500'
                          : 'text-stone-300'
                      }`}
                    />
                  ))}
                  <span className="ml-1 text-xs font-extrabold text-amber-900">
                    {fb.rating}/5
                  </span>
                </div>
              </div>
              {fb.comment && (
                <p className="mt-1.5 text-xs leading-relaxed text-stone-600">
                  &ldquo;{fb.comment}&rdquo;
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
