import type { CustomerStreakDTO } from '@cafe-qr/shared';
import { Flame } from 'lucide-react';

export function StreaksPanel({ streaks }: { streaks: CustomerStreakDTO[] }) {
  return (
    <div
      style={{
        background: '#fff',
        borderRadius: 16,
        padding: 18,
        border: '1px solid #e7e5e4',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
        <Flame size={20} color="#d97706" />
        <div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>
            Top Regular Customer Streak
          </h2>
          <p style={{ margin: 0, fontSize: 12, color: '#78716c' }}>
            Automatically tracked by mobile number (no customer login required)
          </p>
        </div>
      </div>

      <div style={{ display: 'grid', gap: 8 }}>
        {streaks.map((s, idx) => (
          <div
            key={s.id}
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '10px 14px',
              borderRadius: 12,
              background: '#fafaf9',
              border: '1px solid #f5f5f4',
            }}
          >
            <div>
              <strong>
                #{idx + 1} {s.displayName}
              </strong>{' '}
              <span style={{ fontSize: 12, color: '#78716c' }}>
                • {s.customerMobile || s.maskedMobile} • {s.totalVisits} visits
              </span>
            </div>
            <span
              style={{
                background: '#fef3c7',
                color: '#92400e',
                padding: '4px 10px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 800,
              }}
            >
              {s.currentStreak} day streak (Best: {s.bestStreak}d)
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
