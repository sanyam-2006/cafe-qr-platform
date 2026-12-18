import type { Prisma } from '@prisma/client';

export function normalizeMobile(mobile: string): string {
  const digits = mobile.replace(/\D/g, '');
  if (digits.length > 10) return digits.slice(-10);
  return digits || mobile.trim();
}

function dayDiff(previous: Date, current: Date): number {
  const prevUtc = Date.UTC(
    previous.getUTCFullYear(),
    previous.getUTCMonth(),
    previous.getUTCDate(),
  );
  const currUtc = Date.UTC(
    current.getUTCFullYear(),
    current.getUTCMonth(),
    current.getUTCDate(),
  );
  return Math.round((currUtc - prevUtc) / 86_400_000);
}

/**
 * Updates or creates a customer's regular visit streak for a specific restaurant.
 * Consecutive calendar-day visits increment `currentStreak`; multiple orders on the
 * same day keep the current streak intact while incrementing `totalVisits`.
 */
export async function recordCustomerVisitStreak(
  tx: Prisma.TransactionClient,
  params: {
    restaurantId: string;
    customerName: string;
    customerMobile: string;
    visitTime?: Date;
  },
) {
  const normalizedMobile = normalizeMobile(params.customerMobile);
  const now = params.visitTime ?? new Date();
  const displayName = formatPublicDisplayName(params.customerName);

  const existing = await tx.customerStreak.findUnique({
    where: {
      restaurantId_customerMobile: {
        restaurantId: params.restaurantId,
        customerMobile: normalizedMobile,
      },
    },
  });

  if (!existing) {
    return tx.customerStreak.create({
      data: {
        restaurantId: params.restaurantId,
        customerMobile: normalizedMobile,
        displayName,
        currentStreak: 1,
        bestStreak: 1,
        totalVisits: 1,
        lastVisitDate: now,
      },
    });
  }

  const diffDays = dayDiff(existing.lastVisitDate, now);
  let nextStreak = existing.currentStreak;
  if (diffDays === 1) {
    nextStreak = existing.currentStreak + 1;
  } else if (diffDays > 1) {
    nextStreak = 1;
  }

  return tx.customerStreak.update({
    where: { id: existing.id },
    data: {
      displayName,
      currentStreak: nextStreak,
      bestStreak: Math.max(existing.bestStreak, nextStreak),
      totalVisits: existing.totalVisits + 1,
      lastVisitDate: now,
    },
  });
}

function formatPublicDisplayName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Guest';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[1][0].toUpperCase()}.`;
}
