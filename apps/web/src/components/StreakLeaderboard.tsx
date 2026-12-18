'use client';

import type { CustomerStreakDTO } from '@cafe-qr/shared';
import { Flame, Trophy } from 'lucide-react';

interface StreakLeaderboardProps {
  streaks: CustomerStreakDTO[];
  accentColor?: string;
}

export function StreakLeaderboard({
  streaks,
  accentColor = '#f59e0b',
}: StreakLeaderboardProps) {
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-xl text-white"
            style={{ backgroundColor: accentColor }}
          >
            <Flame className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-stone-900">
              Top Regular Customer Streak
            </h2>
            <p className="text-xs text-stone-500">
              Ranked by consecutive visit days at this café
            </p>
          </div>
        </div>
        <Trophy className="h-5 w-5 text-amber-500" />
      </div>

      {streaks.length === 0 ? (
        <p className="rounded-xl bg-stone-50 p-4 text-center text-sm text-stone-500">
          Be the first regular guest to start a streak today!
        </p>
      ) : (
        <div className="space-y-2.5">
          {streaks.map((entry, idx) => (
            <div
              key={entry.id}
              className="flex items-center justify-between rounded-xl border border-stone-100 bg-stone-50/70 px-3.5 py-2.5"
            >
              <div className="flex items-center gap-3">
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                    idx === 0
                      ? 'bg-amber-500 text-white'
                      : idx === 1
                        ? 'bg-stone-300 text-stone-800'
                        : idx === 2
                          ? 'bg-orange-200 text-orange-900'
                          : 'bg-stone-200 text-stone-700'
                  }`}
                >
                  #{idx + 1}
                </span>
                <div>
                  <p className="text-sm font-semibold text-stone-900">
                    {entry.displayName}
                  </p>
                  <p className="text-xs text-stone-500">
                    {entry.maskedMobile} • {entry.totalVisits} total visits
                  </p>
                </div>
              </div>
              <div className="text-right">
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900">
                  <Flame className="h-3.5 w-3.5 text-amber-600" />
                  {entry.currentStreak} day{entry.currentStreak === 1 ? '' : 's'}
                </span>
                <p className="mt-0.5 text-[11px] text-stone-400">
                  Best: {entry.bestStreak}d
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
