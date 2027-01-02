import { Router } from 'express';
import { z } from 'zod';
import type { AnalyticsPeriod } from '@cafe-qr/shared';
import { buildAnalyticsSummary, resolveDateRange } from '../lib/analytics';
import { hashPassword, requireSuperAdmin } from '../lib/auth';
import { toRestaurantBranding } from '../lib/mappers';
import { prisma } from '../lib/prisma';
import { buildOrdersExcelBuffer } from '../lib/xlsxExport';
import { emitRestaurantStatusUpdated } from '../realtime/socket';

export const adminRouter = Router();

adminRouter.use(requireSuperAdmin);

adminRouter.get('/restaurants', async (_req, res) => {
  const [restaurants, ratingStats] = await Promise.all([
    prisma.restaurant.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          select: { tables: true, orders: true, menuItems: true },
        },
      },
    }),
    prisma.order.groupBy({
      by: ['restaurantId'],
      where: { feedbackRating: { not: null } },
      _avg: { feedbackRating: true },
      _count: { feedbackRating: true },
    }),
  ]);

  const ratingMap = new Map(
    ratingStats.map((stat) => [
      stat.restaurantId,
      {
        averageRating:
          stat._avg.feedbackRating != null
            ? Number(stat._avg.feedbackRating.toFixed(2))
            : null,
        feedbackCount: stat._count.feedbackRating,
      },
    ]),
  );

  res.json({
    restaurants: restaurants.map((r) => ({
      ...toRestaurantBranding(
        r,
        false,
        ratingMap.get(r.id) ?? { averageRating: null, feedbackCount: 0 },
      ),
      counts: r._count,
    })),
  });
});

const createRestaurantSchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(50)
    .regex(/^[a-z0-9-]+$/),
  restaurantCode: z
    .string()
    .trim()
    .min(3)
    .max(24)
    .regex(/^[A-Za-z0-9-]+$/)
    .optional(),
  tagline: z.string().trim().max(120).optional(),
  primaryColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).default('#7c2d12'),
  accentColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).default('#f59e0b'),
  tableCount: z.number().int().min(1).max(100).default(5),
  ownerName: z.string().trim().min(2).max(80),
  ownerEmail: z.string().trim().email(),
  ownerPassword: z.string().min(6),
  ownerUpiId: z.string().trim().max(80).optional(),
  ownerUpiQrUrl: z.string().trim().max(500_000).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  geofenceRadiusMeters: z.number().int().min(10).max(500).default(30),
});

async function generateUniqueRestaurantCode(): Promise<string> {
  const existing = await prisma.restaurant.findMany({
    select: { restaurantCode: true },
  });
  const used = new Set(existing.map((r) => r.restaurantCode.toUpperCase()));
  let num = 1001;
  while (used.has(`RST-${num}`)) {
    num += 1;
  }
  return `RST-${num}`;
}

adminRouter.post('/restaurants', async (req, res) => {
  const parsed = createRestaurantSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid restaurant onboarding payload',
      details: parsed.error.flatten(),
    });
    return;
  }

  const requestedCode = parsed.data.restaurantCode
    ? parsed.data.restaurantCode.toUpperCase()
    : await generateUniqueRestaurantCode();

  const duplicate = await prisma.restaurant.findFirst({
    where: {
      OR: [{ slug: parsed.data.slug }, { restaurantCode: requestedCode }],
    },
  });
  if (duplicate) {
    res.status(409).json({
      error:
        duplicate.slug === parsed.data.slug
          ? `Website slug "${parsed.data.slug}" is already taken`
          : `Restaurant ID "${requestedCode}" is already taken`,
    });
    return;
  }

  const logoText = parsed.data.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

  const created = await prisma.$transaction(async (tx) => {
    const restaurant = await tx.restaurant.create({
      data: {
        restaurantCode: requestedCode,
        slug: parsed.data.slug,
        name: parsed.data.name,
        tagline: parsed.data.tagline ?? 'Scan, Order & Enjoy Fresh at Your Table',
        primaryColor: parsed.data.primaryColor,
        accentColor: parsed.data.accentColor,
        logoText: logoText || 'CF',
        ownerUpiId: parsed.data.ownerUpiId || null,
        ownerUpiQrUrl: parsed.data.ownerUpiQrUrl || null,
        latitude: parsed.data.latitude ?? null,
        longitude: parsed.data.longitude ?? null,
        geofenceRadiusMeters: parsed.data.geofenceRadiusMeters,
      },
    });

    await tx.ownerUser.create({
      data: {
        restaurantId: restaurant.id,
        name: parsed.data.ownerName,
        email: parsed.data.ownerEmail.toLowerCase(),
        passwordHash: hashPassword(parsed.data.ownerPassword),
      },
    });

    await tx.diningTable.createMany({
      data: Array.from({ length: parsed.data.tableCount }, (_, idx) => ({
        restaurantId: restaurant.id,
        tableNumber: idx + 1,
        label: `Table ${idx + 1}`,
        status: 'AVAILABLE',
      })),
    });

    const category = await tx.menuCategory.create({
      data: {
        restaurantId: restaurant.id,
        name: 'Signature Specials',
        sortOrder: 1,
      },
    });

    await tx.menuItem.createMany({
      data: [
        {
          restaurantId: restaurant.id,
          categoryId: category.id,
          name: 'House Special Coffee',
          description: 'Freshly brewed signature house blend',
          price: 150,
          isVeg: true,
          inStock: true,
        },
        {
          restaurantId: restaurant.id,
          categoryId: category.id,
          name: 'Classic Café Sandwich',
          description: 'Toasted sourdough with fresh herbs & cheese',
          price: 220,
          isVeg: true,
          inStock: true,
        },
      ],
    });

    return restaurant;
  });

  res.status(201).json({
    restaurant: toRestaurantBranding(created),
    websitePath: `/r/${created.slug}/t/1`,
    ownerLogin: {
      restaurantCode: created.restaurantCode,
      email: parsed.data.ownerEmail.toLowerCase(),
    },
  });
});

adminRouter.get('/restaurants/:restaurantId/analytics', async (req, res) => {
  const restaurantId = String(req.params.restaurantId);
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
  });
  if (!restaurant) {
    res.status(404).json({ error: 'Restaurant not found' });
    return;
  }

  const rawPeriod = req.query.period;
  const period: AnalyticsPeriod =
    rawPeriod === 'monthly' || rawPeriod === 'yearly' ? rawPeriod : 'daily';

  const { start, end } = resolveDateRange({
    period,
    date: typeof req.query.date === 'string' ? req.query.date : undefined,
    from: typeof req.query.from === 'string' ? req.query.from : undefined,
    to: typeof req.query.to === 'string' ? req.query.to : undefined,
    all: req.query.all === '1' || req.query.all === 'true',
  });

  const orders = await prisma.order.findMany({
    where: {
      restaurantId: restaurant.id,
      createdAt: end ? { gte: start, lte: end } : { gte: start },
    },
    include: { items: true },
    orderBy: { createdAt: 'asc' },
  });

  res.json({
    restaurant: toRestaurantBranding(restaurant, true),
    summary: buildAnalyticsSummary(orders, period),
  });
});

adminRouter.delete('/restaurants/:restaurantId', async (req, res) => {
  const restaurantId = String(req.params.restaurantId);
  const existing = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
  });
  if (!existing) {
    res.status(404).json({ error: 'Restaurant not found' });
    return;
  }

  await prisma.$transaction(async (tx) => {
    const orderIds = (
      await tx.order.findMany({
        where: { restaurantId },
        select: { id: true },
      })
    ).map((o) => o.id);

    if (orderIds.length > 0) {
      await tx.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
      await tx.order.deleteMany({ where: { id: { in: orderIds } } });
    }

    await tx.diningTable.deleteMany({ where: { restaurantId } });
    await tx.menuItem.deleteMany({ where: { restaurantId } });
    await tx.menuCategory.deleteMany({ where: { restaurantId } });
    await tx.customerStreak.deleteMany({ where: { restaurantId } });
    await tx.pushDevice.deleteMany({ where: { restaurantId } });
    await tx.ownerUser.deleteMany({ where: { restaurantId } });
    await tx.restaurant.delete({ where: { id: restaurantId } });
  });

  res.json({ deleted: true, restaurantCode: existing.restaurantCode });
});

adminRouter.patch('/restaurants/:restaurantId/pause', async (req, res) => {
  const restaurantId = String(req.params.restaurantId);
  const parsed = z.object({ isPaused: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid pause payload' });
    return;
  }

  const existing = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
  });
  if (!existing) {
    res.status(404).json({ error: 'Restaurant not found' });
    return;
  }

  const updated = await prisma.restaurant.update({
    where: { id: restaurantId },
    data: {
      isPaused: parsed.data.isPaused,
      pausedAt: parsed.data.isPaused ? new Date() : null,
    },
    include: {
      _count: {
        select: { tables: true, orders: true, menuItems: true },
      },
    },
  });

  emitRestaurantStatusUpdated(updated.id, updated.isPaused);

  res.json({
    restaurant: {
      ...toRestaurantBranding(updated),
      counts: updated._count,
    },
  });
});

adminRouter.get('/restaurants/:restaurantId/export/excel', async (req, res) => {
  const restaurantId = String(req.params.restaurantId);
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
  });
  if (!restaurant) {
    res.status(404).json({ error: 'Restaurant not found' });
    return;
  }

  const rawPeriod = req.query.period;
  const period: AnalyticsPeriod =
    rawPeriod === 'monthly' || rawPeriod === 'yearly' ? rawPeriod : 'daily';

  const dateStr = typeof req.query.date === 'string' ? req.query.date : undefined;
  const fromStr = typeof req.query.from === 'string' ? req.query.from : undefined;
  const toStr = typeof req.query.to === 'string' ? req.query.to : undefined;
  const allFlag = req.query.all === '1' || req.query.all === 'true';

  const { start, end } = resolveDateRange({
    period,
    date: dateStr,
    from: fromStr,
    to: toStr,
    all: allFlag,
  });

  const [orders, streaks] = await Promise.all([
    prisma.order.findMany({
      where: {
        restaurantId: restaurant.id,
        createdAt: end ? { gte: start, lte: end } : { gte: start },
      },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.customerStreak.findMany({
      where: { restaurantId: restaurant.id },
    }),
  ]);

  const buffer = buildOrdersExcelBuffer({
    reportTitle: `Admin Report — ${restaurant.name} (${restaurant.restaurantCode})`,
    period,
    dateFilterLabel: allFlag
      ? 'All Time'
      : fromStr || toStr
        ? `${fromStr || '...'} to ${toStr || '...'}`
        : dateStr || '',
    orders,
    streaks,
    defaultRestaurantName: restaurant.name,
    defaultRestaurantCode: restaurant.restaurantCode,
  });

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="admin-${restaurant.restaurantCode}-${period}-report.xlsx"`,
  );
  res.send(buffer);
});

adminRouter.get('/export/excel', async (req, res) => {
  const rawPeriod = req.query.period;
  const period: AnalyticsPeriod =
    rawPeriod === 'monthly' || rawPeriod === 'yearly' ? rawPeriod : 'daily';

  const dateStr = typeof req.query.date === 'string' ? req.query.date : undefined;
  const fromStr = typeof req.query.from === 'string' ? req.query.from : undefined;
  const toStr = typeof req.query.to === 'string' ? req.query.to : undefined;
  const allFlag = req.query.all === '1' || req.query.all === 'true';

  const { start, end } = resolveDateRange({
    period,
    date: dateStr,
    from: fromStr,
    to: toStr,
    all: allFlag,
  });

  const [orders, allRestaurants, ratingStats] = await Promise.all([
    prisma.order.findMany({
      where: {
        createdAt: end ? { gte: start, lte: end } : { gte: start },
      },
      include: {
        items: true,
        restaurant: {
          select: { name: true, restaurantCode: true, currencySymbol: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.restaurant.findMany({
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, restaurantCode: true },
    }),
    prisma.order.groupBy({
      by: ['restaurantId'],
      where: { feedbackRating: { not: null } },
      _avg: { feedbackRating: true },
      _count: { feedbackRating: true },
    }),
  ]);

  const ratingMap = new Map(
    ratingStats.map((stat) => [
      stat.restaurantId,
      {
        averageRating:
          stat._avg.feedbackRating != null
            ? Number(stat._avg.feedbackRating.toFixed(2))
            : null,
        feedbackCount: stat._count.feedbackRating,
      },
    ]),
  );

  const restaurantPeriodStats = new Map<
    string,
    { ordersCount: number; revenue: number }
  >();
  for (const order of orders) {
    if (order.orderStatus === 'CANCELLED') continue;
    const prev = restaurantPeriodStats.get(order.restaurantId) ?? {
      ordersCount: 0,
      revenue: 0,
    };
    prev.ordersCount += 1;
    prev.revenue += order.totalAmount;
    restaurantPeriodStats.set(order.restaurantId, prev);
  }

  const restaurantRatingsSummary = allRestaurants.map((r) => {
    const pStats = restaurantPeriodStats.get(r.id) ?? {
      ordersCount: 0,
      revenue: 0,
    };
    const rStats = ratingMap.get(r.id) ?? {
      averageRating: null,
      feedbackCount: 0,
    };
    return {
      name: r.name,
      restaurantCode: r.restaurantCode,
      ordersCount: pStats.ordersCount,
      revenue: pStats.revenue,
      averageRating: rStats.averageRating,
      feedbackCount: rStats.feedbackCount,
    };
  });

  const buffer = buildOrdersExcelBuffer({
    reportTitle: 'Super Admin — All Restaurants Report',
    period,
    dateFilterLabel: allFlag
      ? 'All Time'
      : fromStr || toStr
        ? `${fromStr || '...'} to ${toStr || '...'}`
        : dateStr || '',
    orders,
    restaurantRatingsSummary,
  });

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="admin-all-restaurants-${period}-report.xlsx"`,
  );
  res.send(buffer);
});

adminRouter.patch('/restaurants/:restaurantId/location', async (req, res) => {
  const restaurantId = String(req.params.restaurantId);
  const parsed = z
    .object({
      latitude: z.number().min(-90).max(90).nullable(),
      longitude: z.number().min(-180).max(180).nullable(),
      geofenceRadiusMeters: z.number().int().min(10).max(500).default(30),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid location payload' });
    return;
  }
  const existing = await prisma.restaurant.findUnique({ where: { id: restaurantId } });
  if (!existing) {
    res.status(404).json({ error: 'Restaurant not found' });
    return;
  }
  const updated = await prisma.restaurant.update({
    where: { id: restaurantId },
    data: {
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      geofenceRadiusMeters: parsed.data.geofenceRadiusMeters,
    },
  });
  res.json({ restaurant: toRestaurantBranding(updated) });
});
