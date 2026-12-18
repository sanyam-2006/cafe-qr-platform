import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import {
  toDiningTableDTO,
  toOrderDTO,
  toRestaurantBranding,
  toStreakDTO,
} from '../lib/mappers';
import { recordCustomerVisitStreak } from '../lib/streak';
import {
  emitOrderCreated,
  emitStreaksUpdated,
  emitTableUpdated,
} from '../realtime/socket';

export const publicRouter = Router();

const placeOrderSchema = z.object({
  customerName: z.string().trim().min(1).max(80),
  customerMobile: z.string().trim().min(6).max(20),
  adultsCount: z.number().int().min(1).max(50),
  childrenCount: z.number().int().min(0).max(50).default(0),
  paymentSource: z.enum(['CASH', 'ONLINE']),
  items: z
    .array(
      z.object({
        menuItemId: z.string().min(1),
        quantity: z.number().int().min(1).max(50),
      }),
    )
    .min(1),
});

publicRouter.get('/restaurants', async (_req, res) => {
  const restaurants = await prisma.restaurant.findMany({
    orderBy: { createdAt: 'asc' },
  });
  res.json({ restaurants: restaurants.map(toRestaurantBranding) });
});

publicRouter.get('/restaurants/:slug/streaks', async (req, res) => {
  const restaurant = await prisma.restaurant.findUnique({
    where: { slug: req.params.slug },
  });
  if (!restaurant) {
    res.status(404).json({ error: 'Restaurant not found' });
    return;
  }

  const streaks = await prisma.customerStreak.findMany({
    where: { restaurantId: restaurant.id },
    orderBy: [
      { currentStreak: 'desc' },
      { totalVisits: 'desc' },
      { lastVisitDate: 'desc' },
    ],
    take: 10,
  });

  res.json({
    restaurant: toRestaurantBranding(restaurant),
    streaks: streaks.map((s) => toStreakDTO(s, false)),
  });
});

publicRouter.get(
  '/restaurants/:slug/tables/:tableNumber/scan',
  async (req, res) => {
    const tableNumber = Number(req.params.tableNumber);
    if (!Number.isInteger(tableNumber) || tableNumber < 1) {
      res.status(400).json({ error: 'Invalid table number' });
      return;
    }

    const restaurant = await prisma.restaurant.findUnique({
      where: { slug: req.params.slug },
    });
    if (!restaurant) {
      res.status(404).json({ error: 'Restaurant not found' });
      return;
    }

    const table = await prisma.diningTable.findUnique({
      where: {
        restaurantId_tableNumber: {
          restaurantId: restaurant.id,
          tableNumber,
        },
      },
    });
    if (!table) {
      res.status(404).json({ error: `Table #${tableNumber} not found` });
      return;
    }

    const sessionToken =
      req.header('x-table-session') ||
      (typeof req.query.session === 'string' ? req.query.session : undefined);

    const streaks = await prisma.customerStreak.findMany({
      where: { restaurantId: restaurant.id },
      orderBy: [
        { currentStreak: 'desc' },
        { totalVisits: 'desc' },
        { lastVisitDate: 'desc' },
      ],
      take: 10,
    });

    if (table.status === 'RESERVED' && table.activeOrderId) {
      if (
        sessionToken &&
        table.activeSessionToken &&
        sessionToken === table.activeSessionToken
      ) {
        const activeOrder = await prisma.order.findUnique({
          where: { id: table.activeOrderId },
          include: { items: true },
        });
        if (activeOrder) {
          res.json({
            state: 'ACTIVE_SESSION',
            restaurant: toRestaurantBranding(restaurant),
            table: toDiningTableDTO(table),
            order: toOrderDTO(activeOrder),
            streaks: streaks.map((s) => toStreakDTO(s, false)),
          });
          return;
        }
      }

      res.json({
        state: 'RESERVED',
        restaurant: toRestaurantBranding(restaurant),
        table: toDiningTableDTO(table),
        message: `Table #${table.tableNumber} is currently Reserved while an order is being processed. It will reopen once payment is completed.`,
      });
      return;
    }

    const [categories, items] = await Promise.all([
      prisma.menuCategory.findMany({
        where: { restaurantId: restaurant.id },
        orderBy: { sortOrder: 'asc' },
      }),
      prisma.menuItem.findMany({
        where: { restaurantId: restaurant.id },
        orderBy: { name: 'asc' },
      }),
    ]);

    res.json({
      state: 'AVAILABLE',
      restaurant: toRestaurantBranding(restaurant),
      table: toDiningTableDTO(table),
      categories,
      items,
      streaks: streaks.map((s) => toStreakDTO(s, false)),
    });
  },
);

publicRouter.post(
  '/restaurants/:slug/tables/:tableNumber/orders',
  async (req, res) => {
    const tableNumber = Number(req.params.tableNumber);
    if (!Number.isInteger(tableNumber) || tableNumber < 1) {
      res.status(400).json({ error: 'Invalid table number' });
      return;
    }

    const parsed = placeOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid order details',
        details: parsed.error.flatten(),
      });
      return;
    }

    const restaurant = await prisma.restaurant.findUnique({
      where: { slug: req.params.slug },
    });
    if (!restaurant) {
      res.status(404).json({ error: 'Restaurant not found' });
      return;
    }

    try {
      const result = await prisma.$transaction(async (tx) => {
        const table = await tx.diningTable.findUnique({
          where: {
            restaurantId_tableNumber: {
              restaurantId: restaurant.id,
              tableNumber,
            },
          },
        });
        if (!table) {
          throw new Error('TABLE_NOT_FOUND');
        }
        if (table.status === 'RESERVED') {
          throw new Error('TABLE_RESERVED');
        }

        const requestedIds = parsed.data.items.map((i) => i.menuItemId);
        const menuItems = await tx.menuItem.findMany({
          where: {
            restaurantId: restaurant.id,
            id: { in: requestedIds },
            inStock: true,
          },
        });

        const itemMap = new Map(menuItems.map((m) => [m.id, m]));
        let totalAmount = 0;
        const orderItemsData = parsed.data.items.map((entry) => {
          const menuItem = itemMap.get(entry.menuItemId);
          if (!menuItem) {
            throw new Error('ITEM_UNAVAILABLE');
          }
          totalAmount += menuItem.price * entry.quantity;
          return {
            menuItemId: menuItem.id,
            name: menuItem.name,
            quantity: entry.quantity,
            unitPrice: menuItem.price,
          };
        });

        const sessionToken = crypto.randomUUID();
        const paymentStatus =
          parsed.data.paymentSource === 'ONLINE' ? 'PAID' : 'PENDING';

        const createdOrder = await tx.order.create({
          data: {
            restaurantId: restaurant.id,
            tableId: table.id,
            tableNumber: table.tableNumber,
            sessionToken,
            customerName: parsed.data.customerName,
            customerMobile: parsed.data.customerMobile,
            adultsCount: parsed.data.adultsCount,
            childrenCount: parsed.data.childrenCount,
            paymentSource: parsed.data.paymentSource,
            paymentStatus,
            orderStatus: 'NEW',
            totalAmount,
            items: {
              create: orderItemsData,
            },
          },
          include: { items: true },
        });

        const updatedTable = await tx.diningTable.update({
          where: { id: table.id },
          data: {
            status: 'RESERVED',
            activeSessionToken: sessionToken,
            activeOrderId: createdOrder.id,
          },
        });

        await recordCustomerVisitStreak(tx, {
          restaurantId: restaurant.id,
          customerName: parsed.data.customerName,
          customerMobile: parsed.data.customerMobile,
        });

        const topStreaks = await tx.customerStreak.findMany({
          where: { restaurantId: restaurant.id },
          orderBy: [
            { currentStreak: 'desc' },
            { totalVisits: 'desc' },
            { lastVisitDate: 'desc' },
          ],
          take: 10,
        });

        return {
          sessionToken,
          order: createdOrder,
          table: updatedTable,
          streaks: topStreaks,
        };
      });

      const orderDTO = toOrderDTO(result.order);
      const tableDTO = toDiningTableDTO(result.table);
      const streakDTOs = result.streaks.map((s) => toStreakDTO(s, false));

      emitOrderCreated(orderDTO);
      emitTableUpdated(tableDTO);
      emitStreaksUpdated(restaurant.id, streakDTOs);

      res.status(201).json({
        sessionToken: result.sessionToken,
        order: orderDTO,
        table: tableDTO,
        streaks: streakDTOs,
      });
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'TABLE_NOT_FOUND') {
          res.status(404).json({ error: `Table #${tableNumber} not found` });
          return;
        }
        if (err.message === 'TABLE_RESERVED') {
          res.status(409).json({
            error: `Table #${tableNumber} is currently reserved`,
          });
          return;
        }
        if (err.message === 'ITEM_UNAVAILABLE') {
          res.status(400).json({
            error: 'One or more selected menu items are unavailable',
          });
          return;
        }
      }
      throw err;
    }
  },
);
