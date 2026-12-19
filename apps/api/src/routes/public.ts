import crypto from 'node:crypto';
import { Router } from 'express';
import QRCode from 'qrcode';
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
  createRazorpayOrder,
  isRazorpayConfigured,
  verifyRazorpaySignature,
} from '../lib/razorpay';
import {
  emitOrderCreated,
  emitStreaksUpdated,
  emitTableUpdated,
} from '../realtime/socket';

export const publicRouter = Router();

const orderItemsInputSchema = z
  .array(
    z.object({
      menuItemId: z.string().min(1),
      quantity: z.number().int().min(1).max(50),
    }),
  )
  .min(1);

const placeOrderSchema = z.object({
  customerName: z.string().trim().min(1).max(80),
  customerMobile: z.string().trim().min(6).max(20),
  adultsCount: z.number().int().min(1).max(50),
  childrenCount: z.number().int().min(0).max(50).default(0),
  paymentSource: z.enum(['CASH', 'ONLINE']),
  upiApp: z.string().trim().max(40).optional(),
  upiTransactionRef: z.string().trim().min(6).max(64).optional(),
  razorpayOrderId: z.string().trim().optional(),
  razorpayPaymentId: z.string().trim().optional(),
  razorpaySignature: z.string().trim().optional(),
  items: orderItemsInputSchema,
});

publicRouter.get('/restaurants', async (_req, res) => {
  const restaurants = await prisma.restaurant.findMany({
    orderBy: { createdAt: 'asc' },
  });
  res.json({ restaurants: restaurants.map((restaurant) => toRestaurantBranding(restaurant)) });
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
  '/restaurants/:slug/tables/:tableNumber/razorpay-order',
  async (req, res) => {
    const tableNumber = Number(req.params.tableNumber);
    if (!Number.isInteger(tableNumber) || tableNumber < 1) {
      res.status(400).json({ error: 'Invalid table number' });
      return;
    }

    const parsed = z.object({ items: orderItemsInputSchema }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid cart items' });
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
    if (table.status === 'RESERVED') {
      res.status(409).json({ error: `Table #${tableNumber} is currently reserved` });
      return;
    }

    const requestedIds = parsed.data.items.map((i) => i.menuItemId);
    const menuItems = await prisma.menuItem.findMany({
      where: { restaurantId: restaurant.id, id: { in: requestedIds }, inStock: true },
    });
    const itemMap = new Map(menuItems.map((m) => [m.id, m]));
    let totalAmount = 0;
    for (const entry of parsed.data.items) {
      const m = itemMap.get(entry.menuItemId);
      if (!m) {
        res.status(400).json({ error: 'One or more menu items are unavailable' });
        return;
      }
      totalAmount += m.price * entry.quantity;
    }

    const rzpOrder = await createRazorpayOrder({
      amountRupees: totalAmount,
      receiptRef: `${restaurant.restaurantCode}-T${tableNumber}-${Date.now()}`,
      razorpayAccountId: restaurant.razorpayAccountId,
    });

    let upiQrDataUrl: string | null = null;
    if (restaurant.ownerUpiId) {
      const cleanName = restaurant.name.replace(/[#&=?+]/g, ' ').trim();
      const upiQrPayload =
        `upi://pay?pa=${encodeURIComponent(restaurant.ownerUpiId)}` +
        `&pn=${encodeURIComponent(cleanName)}` +
        `&tn=${encodeURIComponent(`Order at ${cleanName} Table ${tableNumber}`)}` +
        `&cu=INR`;
      upiQrDataUrl = await QRCode.toDataURL(upiQrPayload, {
        width: 220,
        margin: 1,
      });
    }

    res.json({
      ...rzpOrder,
      totalAmount,
      restaurantName: restaurant.name,
      ownerUpiId: restaurant.ownerUpiId,
      ownerBankName: restaurant.ownerBankName,
      upiQrDataUrl,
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
        const isOnline = parsed.data.paymentSource === 'ONLINE';
        if (isOnline && isRazorpayConfigured()) {
          const validSig =
            parsed.data.razorpayOrderId &&
            parsed.data.razorpayPaymentId &&
            parsed.data.razorpaySignature &&
            verifyRazorpaySignature({
              razorpayOrderId: parsed.data.razorpayOrderId,
              razorpayPaymentId: parsed.data.razorpayPaymentId,
              razorpaySignature: parsed.data.razorpaySignature,
            });
          if (!validSig) {
            throw new Error('RAZORPAY_VERIFICATION_FAILED');
          }
        } else if (isOnline && !parsed.data.upiTransactionRef) {
          throw new Error('UPI_REF_REQUIRED');
        }

        const paymentStatus = isOnline ? 'PAID' : 'PENDING';
        const paymentMethodDetail = isOnline
          ? `UPI (${parsed.data.upiApp || 'Razorpay'})`
          : 'CASH';
        const razorpayOrderId = isOnline
          ? parsed.data.razorpayOrderId || null
          : null;
        const razorpayPaymentId = isOnline
          ? parsed.data.razorpayPaymentId ||
            (parsed.data.upiTransactionRef
              ? `UTR:${parsed.data.upiTransactionRef}`
              : null)
          : null;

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
            paymentMethodDetail,
            razorpayOrderId,
            razorpayPaymentId,
            paidAt: isOnline ? new Date() : null,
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
        if (err.message === 'RAZORPAY_VERIFICATION_FAILED') {
          res.status(400).json({
            error: 'Razorpay payment verification failed',
          });
          return;
        }
        if (err.message === 'UPI_REF_REQUIRED') {
          res.status(400).json({
            error: 'Enter the UPI Transaction / UTR Reference ID after paying in your UPI app',
          });
          return;
        }
      }
      throw err;
    }
  },
);

publicRouter.get(
  '/restaurants/:slug/orders/:orderId/receipt',
  async (req, res) => {
    const sessionToken =
      req.header('x-table-session') ||
      (typeof req.query.session === 'string' ? req.query.session : undefined);

    const restaurant = await prisma.restaurant.findUnique({
      where: { slug: String(req.params.slug) },
    });
    if (!restaurant) {
      res.status(404).json({ error: 'Restaurant not found' });
      return;
    }

    const order = await prisma.order.findFirst({
      where: {
        id: String(req.params.orderId),
        restaurantId: restaurant.id,
      },
      include: { items: true },
    });
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    if (!sessionToken || order.sessionToken !== sessionToken) {
      res.status(403).json({ error: 'Invalid receipt session token' });
      return;
    }
    if (order.paymentStatus !== 'PAID') {
      res.status(400).json({ error: 'Receipt is available once payment is done' });
      return;
    }

    res.json({
      restaurant: toRestaurantBranding(restaurant),
      order: toOrderDTO(order),
    });
  },
);

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

publicRouter.get('/restaurants/:slug/print-qrs', async (req, res) => {
  const restaurant = await prisma.restaurant.findUnique({
    where: { slug: String(req.params.slug) },
  });
  if (!restaurant) {
    res.status(404).send('Restaurant not found');
    return;
  }

  const singleTableNum =
    typeof req.query.table === 'string'
      ? Number.parseInt(req.query.table, 10)
      : NaN;

  const tables = await prisma.diningTable.findMany({
    where: {
      restaurantId: restaurant.id,
      ...(Number.isInteger(singleTableNum) && singleTableNum > 0
        ? { tableNumber: singleTableNum }
        : {}),
    },
    orderBy: { tableNumber: 'asc' },
  });

  if (tables.length === 0) {
    res.status(404).send('No tables found to print');
    return;
  }

  const rawWebBase =
    typeof req.query.webBase === 'string' && req.query.webBase.trim()
      ? req.query.webBase.trim().replace(/\/+$/, '')
      : process.env.CLIENT_ORIGIN || 'http://localhost:3000';

  const cardsHtml = (
    await Promise.all(
      tables.map(async (table) => {
        const tableUrl = `${rawWebBase}/r/${restaurant.slug}/t/${table.tableNumber}`;
        const svg = await QRCode.toString(tableUrl, {
          type: 'svg',
          width: 210,
          margin: 1,
        });
        return `
          <div class="qr-card">
            <div class="brand-pill">${escapeHtml(restaurant.name)}</div>
            <h2>Table #${table.tableNumber}</h2>
            <p class="subtitle">Scan with any camera to view menu, order & pay</p>
            <div class="qr-wrap">${svg}</div>
            <p class="url">${escapeHtml(tableUrl)}</p>
            <div class="footer">ID: ${escapeHtml(restaurant.restaurantCode)}</div>
          </div>
        `;
      }),
    )
  ).join('');

  res.type('html').send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(restaurant.name)} — Printable Table QR Codes</title>
    <style>
      * { box-sizing: border-box; }
      body { font-family: Inter, system-ui, sans-serif; margin: 0; padding: 24px; background: #f5f5f4; color: #1c1917; }
      .toolbar { max-width: 960px; margin: 0 auto 20px; display: flex; justify-content: space-between; align-items: center; gap: 12px; background: #fff; padding: 14px 18px; border-radius: 14px; border: 1px solid #e7e5e4; }
      .print-btn { background: ${escapeHtml(restaurant.primaryColor)}; color: #fff; border: none; border-radius: 10px; padding: 10px 18px; font-weight: 800; font-size: 14px; cursor: pointer; }
      .grid { max-width: 960px; margin: 0 auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 18px; }
      .qr-card { background: #fff; border: 2px dashed #d6d3d1; border-radius: 18px; padding: 20px 16px; text-align: center; break-inside: avoid; page-break-inside: avoid; }
      .brand-pill { display: inline-block; background: ${escapeHtml(restaurant.primaryColor)}; color: #fff; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 800; }
      h2 { margin: 10px 0 4px; font-size: 24px; font-weight: 900; }
      .subtitle { margin: 0 0 12px; font-size: 12px; color: #57534e; }
      .qr-wrap { display: inline-block; padding: 8px; background: #fff; border: 1px solid #e7e5e4; border-radius: 12px; }
      .qr-wrap svg { display: block; width: 190px; height: 190px; }
      .url { margin: 10px 0 4px; font-size: 10px; color: #78716c; word-break: break-all; }
      .footer { font-size: 11px; font-weight: 700; color: #44403c; }
      @media print {
        body { background: #fff; padding: 8mm; }
        .toolbar { display: none; }
        .grid { grid-template-columns: repeat(2, 1fr); gap: 10mm; }
      }
    </style>
  </head>
  <body>
    <div class="toolbar">
      <div>
        <strong>${escapeHtml(restaurant.name)} — Printable Paper QR Sheet</strong>
        <div style="font-size:12px; color:#57534e;">Ready to print on A4/Letter paper and place on tables</div>
      </div>
      <button class="print-btn" onclick="window.print()">Print on Paper</button>
    </div>
    <div class="grid">${cardsHtml}</div>
  </body>
</html>`);
});
