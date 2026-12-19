import { Router } from 'express';
import { z } from 'zod';
import type { AnalyticsPeriod } from '@cafe-qr/shared';
import {
  requireOwnerAuth,
  signOwnerToken,
  verifyPassword,
  type AuthedRequest,
} from '../lib/auth';
import {
  buildAnalyticsSummary,
  resolveDateRange,
  resolveOrdersDateRange,
} from '../lib/analytics';
import {
  toDiningTableDTO,
  toOrderDTO,
  toRestaurantBranding,
  toStreakDTO,
} from '../lib/mappers';
import { prisma } from '../lib/prisma';
import {
  emitMenuUpdated,
  emitOrderUpdated,
  emitTableUpdated,
} from '../realtime/socket';

export const ownerRouter = Router();

const loginSchema = z.object({
  restaurantCode: z.string().trim().min(2),
  email: z.string().trim().email(),
  password: z.string().min(4),
});

ownerRouter.post('/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid login payload' });
    return;
  }

  const restaurant = await prisma.restaurant.findUnique({
    where: { restaurantCode: parsed.data.restaurantCode.toUpperCase() },
  });
  if (!restaurant) {
    res.status(401).json({ error: 'Invalid Restaurant ID or credentials' });
    return;
  }

  const owner = await prisma.ownerUser.findUnique({
    where: {
      restaurantId_email: {
        restaurantId: restaurant.id,
        email: parsed.data.email.toLowerCase(),
      },
    },
  });

  if (!owner || !verifyPassword(parsed.data.password, owner.passwordHash)) {
    res.status(401).json({ error: 'Invalid Restaurant ID or credentials' });
    return;
  }

  const token = signOwnerToken({
    userId: owner.id,
    restaurantId: restaurant.id,
    restaurantCode: restaurant.restaurantCode,
    email: owner.email,
  });

  res.json({
    token,
    restaurant: toRestaurantBranding(restaurant),
    owner: {
      id: owner.id,
      name: owner.name,
      email: owner.email,
    },
  });
});

ownerRouter.use(requireOwnerAuth);

ownerRouter.get('/me', async (req: AuthedRequest, res) => {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: req.owner!.restaurantId },
  });
  if (!restaurant) {
    res.status(404).json({ error: 'Restaurant not found' });
    return;
  }
  res.json({
    restaurant: toRestaurantBranding(restaurant),
    owner: req.owner,
  });
});

const deviceSchema = z.object({
  platform: z.enum(['MOBILE', 'DESKTOP']),
  token: z.string().trim().min(4),
  deviceLabel: z.string().trim().max(80).optional(),
});

ownerRouter.post('/devices/register', async (req: AuthedRequest, res) => {
  const parsed = deviceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid device registration payload' });
    return;
  }

  const device = await prisma.pushDevice.upsert({
    where: {
      restaurantId_token: {
        restaurantId: req.owner!.restaurantId,
        token: parsed.data.token,
      },
    },
    update: {
      platform: parsed.data.platform,
      deviceLabel: parsed.data.deviceLabel,
    },
    create: {
      restaurantId: req.owner!.restaurantId,
      platform: parsed.data.platform,
      token: parsed.data.token,
      deviceLabel: parsed.data.deviceLabel,
    },
  });

  res.json({ device });
});

ownerRouter.get('/orders', async (req: AuthedRequest, res) => {
  const filter = req.query.status;
  const dateFilter = resolveOrdersDateRange({
    date: typeof req.query.date === 'string' ? req.query.date : undefined,
    from: typeof req.query.from === 'string' ? req.query.from : undefined,
    to: typeof req.query.to === 'string' ? req.query.to : undefined,
  });

  const whereClause: Record<string, unknown> = {
    restaurantId: req.owner!.restaurantId,
  };
  if (filter === 'active') {
    whereClause.orderStatus = { in: ['NEW', 'PREPARING', 'READY'] };
  } else if (filter === 'completed') {
    whereClause.orderStatus = { in: ['COMPLETED', 'CANCELLED'] };
  }
  if (dateFilter) {
    whereClause.createdAt = dateFilter;
  }

  const orders = await prisma.order.findMany({
    where: whereClause,
    include: { items: true },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  res.json({ orders: orders.map(toOrderDTO) });
});

const etaSchema = z.object({
  etaMinutes: z.number().int().min(1).max(180),
  etaNote: z.string().trim().max(160).optional(),
});

ownerRouter.patch('/orders/:orderId/eta', async (req: AuthedRequest, res) => {
  const parsed = etaSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid ETA minutes (must be 1-180)' });
    return;
  }

  const existing = await prisma.order.findFirst({
    where: {
      id: String(req.params.orderId),
      restaurantId: req.owner!.restaurantId,
    },
  });
  if (!existing) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }

  const etaReadyAt = new Date(Date.now() + parsed.data.etaMinutes * 60_000);
  const updated = await prisma.order.update({
    where: { id: existing.id },
    data: {
      etaMinutes: parsed.data.etaMinutes,
      etaReadyAt,
      etaNote:
        parsed.data.etaNote ??
        `Preparing your order — ready in ~${parsed.data.etaMinutes} minutes`,
      orderStatus:
        existing.orderStatus === 'NEW' ? 'PREPARING' : existing.orderStatus,
    },
    include: { items: true },
  });

  const orderDTO = toOrderDTO(updated);
  emitOrderUpdated(orderDTO);
  res.json({ order: orderDTO });
});

const statusSchema = z.object({
  orderStatus: z.enum(['NEW', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED']),
});

ownerRouter.patch(
  '/orders/:orderId/status',
  async (req: AuthedRequest, res) => {
    const parsed = statusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid order status' });
      return;
    }

    const existing = await prisma.order.findFirst({
      where: {
        id: String(req.params.orderId),
        restaurantId: req.owner!.restaurantId,
      },
    });
    if (!existing) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    const shouldFreeTable =
      parsed.data.orderStatus === 'CANCELLED' ||
      (parsed.data.orderStatus === 'COMPLETED' &&
        existing.paymentStatus === 'PAID');

    const { updatedOrder, freedTable } = await prisma.$transaction(async (tx) => {
      const updatedOrder = await tx.order.update({
        where: { id: existing.id },
        data: { orderStatus: parsed.data.orderStatus },
        include: { items: true },
      });

      let freedTable = null;
      if (shouldFreeTable) {
        const table = await tx.diningTable.findUnique({
          where: { id: existing.tableId },
        });
        if (table && table.activeOrderId === existing.id) {
          freedTable = await tx.diningTable.update({
            where: { id: table.id },
            data: {
              status: 'AVAILABLE',
              activeSessionToken: null,
              activeOrderId: null,
            },
          });
        }
      }
      return { updatedOrder, freedTable };
    });

    const orderDTO = toOrderDTO(updatedOrder);
    emitOrderUpdated(orderDTO);
    if (freedTable) {
      emitTableUpdated(toDiningTableDTO(freedTable));
    }

    res.json({
      order: orderDTO,
      table: freedTable ? toDiningTableDTO(freedTable) : null,
    });
  },
);

const paymentSchema = z.object({
  paymentStatus: z.enum(['PAID']),
  completeAndFreeTable: z.boolean().default(true),
});

ownerRouter.patch(
  '/orders/:orderId/payment',
  async (req: AuthedRequest, res) => {
    const parsed = paymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid payment payload' });
      return;
    }

    const existing = await prisma.order.findFirst({
      where: {
        id: String(req.params.orderId),
        restaurantId: req.owner!.restaurantId,
      },
    });
    if (!existing) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    const shouldFreeTable =
      parsed.data.completeAndFreeTable || existing.orderStatus === 'COMPLETED';

    const { updatedOrder, freedTable } = await prisma.$transaction(async (tx) => {
      const updatedOrder = await tx.order.update({
        where: { id: existing.id },
        data: {
          paymentStatus: 'PAID',
          paidAt: existing.paidAt ?? new Date(),
          paymentMethodDetail: existing.paymentMethodDetail ?? existing.paymentSource,
          orderStatus: parsed.data.completeAndFreeTable
            ? 'COMPLETED'
            : existing.orderStatus,
        },
        include: { items: true },
      });

      let freedTable = null;
      if (shouldFreeTable) {
        const table = await tx.diningTable.findUnique({
          where: { id: existing.tableId },
        });
        if (table && table.activeOrderId === existing.id) {
          freedTable = await tx.diningTable.update({
            where: { id: table.id },
            data: {
              status: 'AVAILABLE',
              activeSessionToken: null,
              activeOrderId: null,
            },
          });
        }
      }
      return { updatedOrder, freedTable };
    });

    const orderDTO = toOrderDTO(updatedOrder);
    emitOrderUpdated(orderDTO);
    if (freedTable) {
      emitTableUpdated(toDiningTableDTO(freedTable));
    }

    res.json({
      order: orderDTO,
      table: freedTable ? toDiningTableDTO(freedTable) : null,
    });
  },
);

ownerRouter.get('/tables', async (req: AuthedRequest, res) => {
  const tables = await prisma.diningTable.findMany({
    where: { restaurantId: req.owner!.restaurantId },
    orderBy: { tableNumber: 'asc' },
  });
  res.json({ tables: tables.map(toDiningTableDTO) });
});

ownerRouter.post('/tables', async (req: AuthedRequest, res) => {
  const existing = await prisma.diningTable.findMany({
    where: { restaurantId: req.owner!.restaurantId },
    orderBy: { tableNumber: 'desc' },
    take: 1,
  });
  const nextNum =
    typeof req.body?.tableNumber === 'number'
      ? req.body.tableNumber
      : (existing[0]?.tableNumber ?? 0) + 1;

  const table = await prisma.diningTable.create({
    data: {
      restaurantId: req.owner!.restaurantId,
      tableNumber: nextNum,
      label:
        typeof req.body?.label === 'string' && req.body.label.trim()
          ? req.body.label.trim()
          : `Table ${nextNum}`,
      status: 'AVAILABLE',
    },
  });

  const dto = toDiningTableDTO(table);
  emitTableUpdated(dto);
  res.status(201).json({ table: dto });
});

ownerRouter.patch('/tables/:tableId/free', async (req: AuthedRequest, res) => {
  const table = await prisma.diningTable.findFirst({
    where: {
      id: String(req.params.tableId),
      restaurantId: req.owner!.restaurantId,
    },
  });
  if (!table) {
    res.status(404).json({ error: 'Table not found' });
    return;
  }

  const updated = await prisma.diningTable.update({
    where: { id: table.id },
    data: {
      status: 'AVAILABLE',
      activeSessionToken: null,
      activeOrderId: null,
    },
  });

  const dto = toDiningTableDTO(updated);
  emitTableUpdated(dto);
  res.json({ table: dto });
});

ownerRouter.get('/menu', async (req: AuthedRequest, res) => {
  const [categories, items] = await Promise.all([
    prisma.menuCategory.findMany({
      where: { restaurantId: req.owner!.restaurantId },
      orderBy: { sortOrder: 'asc' },
    }),
    prisma.menuItem.findMany({
      where: { restaurantId: req.owner!.restaurantId },
      orderBy: { name: 'asc' },
    }),
  ]);
  res.json({ categories, items });
});

ownerRouter.post('/menu/categories', async (req: AuthedRequest, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    res.status(400).json({ error: 'Category name is required' });
    return;
  }
  const category = await prisma.menuCategory.create({
    data: {
      restaurantId: req.owner!.restaurantId,
      name,
      sortOrder: Number(req.body?.sortOrder) || 0,
    },
  });
  emitMenuUpdated(req.owner!.restaurantId);
  res.status(201).json({ category });
});

const menuItemSchema = z.object({
  categoryId: z.string().min(1),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(240).default(''),
  price: z.number().positive(),
  isVeg: z.boolean().default(true),
  inStock: z.boolean().default(true),
});

ownerRouter.post('/menu/items', async (req: AuthedRequest, res) => {
  const parsed = menuItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid menu item payload' });
    return;
  }

  const category = await prisma.menuCategory.findFirst({
    where: {
      id: parsed.data.categoryId,
      restaurantId: req.owner!.restaurantId,
    },
  });
  if (!category) {
    res.status(404).json({ error: 'Menu category not found' });
    return;
  }

  const item = await prisma.menuItem.create({
    data: {
      restaurantId: req.owner!.restaurantId,
      ...parsed.data,
    },
  });
  emitMenuUpdated(req.owner!.restaurantId);
  res.status(201).json({ item });
});

ownerRouter.patch('/menu/items/:itemId', async (req: AuthedRequest, res) => {
  const existing = await prisma.menuItem.findFirst({
    where: {
      id: String(req.params.itemId),
      restaurantId: req.owner!.restaurantId,
    },
  });
  if (!existing) {
    res.status(404).json({ error: 'Menu item not found' });
    return;
  }

  const item = await prisma.menuItem.update({
    where: { id: existing.id },
    data: {
      name: typeof req.body?.name === 'string' ? req.body.name.trim() : existing.name,
      description:
        typeof req.body?.description === 'string'
          ? req.body.description.trim()
          : existing.description,
      price: typeof req.body?.price === 'number' ? req.body.price : existing.price,
      isVeg: typeof req.body?.isVeg === 'boolean' ? req.body.isVeg : existing.isVeg,
      inStock:
        typeof req.body?.inStock === 'boolean' ? req.body.inStock : existing.inStock,
    },
  });
  emitMenuUpdated(req.owner!.restaurantId);
  res.json({ item });
});

ownerRouter.delete('/menu/items/:itemId', async (req: AuthedRequest, res) => {
  const existing = await prisma.menuItem.findFirst({
    where: {
      id: String(req.params.itemId),
      restaurantId: req.owner!.restaurantId,
    },
  });
  if (!existing) {
    res.status(404).json({ error: 'Menu item not found' });
    return;
  }
  await prisma.menuItem.delete({ where: { id: existing.id } });
  emitMenuUpdated(req.owner!.restaurantId);
  res.json({ deleted: true });
});

ownerRouter.get('/analytics', async (req: AuthedRequest, res) => {
  const rawPeriod = req.query.period;
  const period: AnalyticsPeriod =
    rawPeriod === 'monthly' || rawPeriod === 'yearly' ? rawPeriod : 'daily';

  const { start, end } = resolveDateRange({
    period,
    date: typeof req.query.date === 'string' ? req.query.date : undefined,
    from: typeof req.query.from === 'string' ? req.query.from : undefined,
    to: typeof req.query.to === 'string' ? req.query.to : undefined,
  });

  const orders = await prisma.order.findMany({
    where: {
      restaurantId: req.owner!.restaurantId,
      createdAt: end ? { gte: start, lte: end } : { gte: start },
    },
    orderBy: { createdAt: 'asc' },
  });

  res.json(buildAnalyticsSummary(orders, period));
});

ownerRouter.get('/streaks', async (req: AuthedRequest, res) => {
  const streaks = await prisma.customerStreak.findMany({
    where: { restaurantId: req.owner!.restaurantId },
    orderBy: [
      { currentStreak: 'desc' },
      { totalVisits: 'desc' },
      { lastVisitDate: 'desc' },
    ],
    take: 25,
  });

  res.json({ streaks: streaks.map((s) => toStreakDTO(s, true)) });
});

const payoutSchema = z.object({
  ownerUpiId: z.string().trim().max(80).optional(),
  ownerBankName: z.string().trim().max(100).optional(),
  razorpayAccountId: z.string().trim().max(80).optional(),
});

ownerRouter.patch('/payout-settings', async (req: AuthedRequest, res) => {
  const parsed = payoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid payout settings' });
    return;
  }

  const updated = await prisma.restaurant.update({
    where: { id: req.owner!.restaurantId },
    data: {
      ownerUpiId: parsed.data.ownerUpiId || null,
      ownerBankName: parsed.data.ownerBankName || null,
      razorpayAccountId: parsed.data.razorpayAccountId || null,
    },
  });

  res.json({ restaurant: toRestaurantBranding(updated) });
});
