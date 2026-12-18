import { Router } from 'express';
import { z } from 'zod';
import { hashPassword, requireSuperAdmin } from '../lib/auth';
import { toRestaurantBranding } from '../lib/mappers';
import { prisma } from '../lib/prisma';

export const adminRouter = Router();

adminRouter.use(requireSuperAdmin);

adminRouter.get('/restaurants', async (_req, res) => {
  const restaurants = await prisma.restaurant.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      _count: {
        select: { tables: true, orders: true, menuItems: true },
      },
    },
  });

  res.json({
    restaurants: restaurants.map((r) => ({
      ...toRestaurantBranding(r),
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
  tagline: z.string().trim().max(120).optional(),
  primaryColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).default('#7c2d12'),
  accentColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).default('#f59e0b'),
  tableCount: z.number().int().min(1).max(100).default(5),
  ownerName: z.string().trim().min(2).max(80),
  ownerEmail: z.string().trim().email(),
  ownerPassword: z.string().min(6),
});

adminRouter.post('/restaurants', async (req, res) => {
  const parsed = createRestaurantSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid restaurant onboarding payload',
      details: parsed.error.flatten(),
    });
    return;
  }

  const count = await prisma.restaurant.count();
  const restaurantCode = `RST-${1001 + count}`;
  const logoText = parsed.data.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

  const created = await prisma.$transaction(async (tx) => {
    const restaurant = await tx.restaurant.create({
      data: {
        restaurantCode,
        slug: parsed.data.slug,
        name: parsed.data.name,
        tagline: parsed.data.tagline ?? 'Scan, Order & Enjoy Fresh at Your Table',
        primaryColor: parsed.data.primaryColor,
        accentColor: parsed.data.accentColor,
        logoText: logoText || 'CF',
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

    await tx.menuCategory.create({
      data: {
        restaurantId: restaurant.id,
        name: 'Signature Specials',
        sortOrder: 1,
      },
    });

    return restaurant;
  });

  res.status(201).json({
    restaurant: toRestaurantBranding(created),
    websitePath: `/r/${created.slug}/t/1`,
  });
});
