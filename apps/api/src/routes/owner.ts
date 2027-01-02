import { Router } from 'express';
import { z } from 'zod';
import { getOrderInvoiceNumber, type AnalyticsPeriod } from '@cafe-qr/shared';
import {
  requireOwnerAuth,
  signOwnerToken,
  verifyOwnerToken,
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
import { buildOrdersExcelBuffer } from '../lib/xlsxExport';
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

  if (restaurant.isPaused) {
    res.status(403).json({
      error:
        'Your restaurant system is currently paused due to pending payment. Please contact the platform admin to resume.',
      code: 'ACCOUNT_PAUSED',
    });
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
    restaurant: toRestaurantBranding(restaurant, true),
    owner: {
      id: owner.id,
      name: owner.name,
      email: owner.email,
    },
  });
});

function escapeReceiptHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Supports both Authorization header and ?token= query param for mobile browser file download
ownerRouter.get('/orders/:orderId/receipt', async (req, res) => {
  const header = req.headers.authorization;
  const rawToken = header?.startsWith('Bearer ')
    ? header.slice(7)
    : typeof req.query.token === 'string'
      ? req.query.token
      : '';

  if (!rawToken) {
    res.status(401).json({ error: 'Missing owner authorization token' });
    return;
  }

  let ownerPayload;
  try {
    ownerPayload = verifyOwnerToken(rawToken);
  } catch {
    res.status(401).json({ error: 'Invalid or expired owner token' });
    return;
  }

  const [restaurant, order] = await Promise.all([
    prisma.restaurant.findUnique({ where: { id: ownerPayload.restaurantId } }),
    prisma.order.findFirst({
      where: {
        id: String(req.params.orderId),
        restaurantId: ownerPayload.restaurantId,
      },
      include: { items: true },
    }),
  ]);

  if (!restaurant || !order) {
    res.status(404).send('Order or restaurant not found');
    return;
  }
  if (order.paymentStatus !== 'PAID' && order.paymentSource !== 'CASH') {
    res.status(400).send('Receipt is available once online payment is confirmed');
    return;
  }

  const isPaid = order.paymentStatus === 'PAID';
  const invoiceNo = getOrderInvoiceNumber(order, restaurant.name);
  const billTime = new Date(
    order.paidAt || order.createdAt || order.updatedAt,
  ).toLocaleString('en-IN', {
    timeZone: process.env.APP_TIMEZONE || 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const methodLabel =
    order.paymentMethodDetail ||
    (order.paymentSource === 'CASH' ? 'CASH' : 'UPI (Razorpay)');

  const rowsHtml = order.items
    .map(
      (i) => `
      <tr>
        <td>${escapeReceiptHtml(i.name)} × ${i.quantity}</td>
        <td style="text-align:right;font-weight:700;">${escapeReceiptHtml(
          restaurant.currencySymbol,
        )}${(i.unitPrice * i.quantity).toFixed(2).replace(/\.00$/, '')}</td>
      </tr>`,
    )
    .join('');

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Invoice No. ${escapeReceiptHtml(invoiceNo)}</title>
    <style>
      body { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; margin: 24px; color: #1c1917; }
      .box { max-width: 400px; margin: 0 auto; border: 1px dashed #a8a29e; border-radius: 12px; padding: 20px; }
      h1 { margin: 0; font-size: 18px; text-align: center; }
      .sub { text-align: center; font-size: 11px; color: #57534e; margin-top: 4px; }
      .hr { border-top: 1px dashed #d6d3d1; margin: 12px 0; }
      table { width: 100%; font-size: 12px; border-collapse: collapse; }
      td { padding: 4px 0; }
      .total { font-size: 15px; font-weight: 900; display: flex; justify-content: space-between; }
      .paid { text-align: center; margin-top: 12px; padding: 6px; background: ${isPaid ? '#dcfce7' : '#fef3c7'}; color: ${isPaid ? '#166534' : '#92400e'}; font-weight: 800; border-radius: 8px; font-size: 12px; }
      @media print { .no-print { display: none; } }
    </style>
  </head>
  <body>
    <div class="box">
      <h1>${escapeReceiptHtml(restaurant.name)}</h1>
      <div class="sub">${escapeReceiptHtml(restaurant.address || '')} • ID: ${escapeReceiptHtml(restaurant.restaurantCode)}</div>
      <div class="hr"></div>
      <div style="font-size:12px; line-height:1.6;">
        <div><strong>Invoice No.:</strong> ${escapeReceiptHtml(invoiceNo)}</div>
        <div><strong>Table:</strong> #${order.tableNumber}</div>
        <div><strong>Guest:</strong> ${escapeReceiptHtml(order.customerName)} (${escapeReceiptHtml(order.customerMobile)})</div>
        <div><strong>Party:</strong> ${order.adultsCount} Adults, ${order.childrenCount} Children</div>
        <div><strong>Method:</strong> ${escapeReceiptHtml(methodLabel)}</div>
        ${order.razorpayPaymentId ? `<div><strong>Txn ID:</strong> ${escapeReceiptHtml(order.razorpayPaymentId)}</div>` : ''}
        ${order.paymentSource === 'ONLINE' && restaurant.ownerUpiId ? `<div><strong>Settled To:</strong> ${escapeReceiptHtml(restaurant.ownerUpiId)}</div>` : ''}
        <div><strong>${isPaid ? 'Paid At' : 'Order Time'}:</strong> ${escapeReceiptHtml(billTime)}</div>
      </div>
      <div class="hr"></div>
      <table>${rowsHtml}</table>
      <div class="hr"></div>
      <div class="total">
        <span>${isPaid ? 'TOTAL PAID' : 'TOTAL BILL (CASH)'}</span>
        <span>${escapeReceiptHtml(restaurant.currencySymbol)}${order.totalAmount.toFixed(2).replace(/\.00$/, '')}</span>
      </div>
      <div class="paid">${isPaid ? 'PAYMENT COMPLETED • PAID' : 'CASH BILL • PAY AT TABLE / COUNTER'}</div>
    </div>
    <div class="no-print" style="text-align:center; margin-top:16px;">
      <button onclick="window.print()" style="padding:10px 18px;font-weight:800;cursor:pointer;">Print / Save PDF</button>
    </div>
  </body>
</html>`;

  if (req.query.download === '1') {
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="invoice-${restaurant.restaurantCode}-T${order.tableNumber}-${invoiceNo}.html"`,
    );
  }
  res.type('html').send(html);
});

ownerRouter.get('/export/excel', async (req, res) => {
  const header = req.headers.authorization;
  const rawToken = header?.startsWith('Bearer ')
    ? header.slice(7)
    : typeof req.query.token === 'string'
      ? req.query.token
      : '';

  if (!rawToken) {
    res.status(401).json({ error: 'Missing owner authorization token' });
    return;
  }

  let ownerPayload;
  try {
    ownerPayload = verifyOwnerToken(rawToken);
  } catch {
    res.status(401).json({ error: 'Invalid or expired owner token' });
    return;
  }

  const restaurant = await prisma.restaurant.findUnique({
    where: { id: ownerPayload.restaurantId },
  });
  if (!restaurant) {
    res.status(404).json({ error: 'Restaurant not found' });
    return;
  }
  if (restaurant.isPaused) {
    res.status(403).json({
      error:
        'Your restaurant system is currently paused due to pending payment. Please contact the platform admin to resume.',
      code: 'ACCOUNT_PAUSED',
    });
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
    reportTitle: `${restaurant.name} (${restaurant.restaurantCode})`,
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
    `attachment; filename="cafeqr-${restaurant.restaurantCode}-${period}-customers.xlsx"`,
  );
  res.send(buffer);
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
    restaurant: toRestaurantBranding(restaurant, true),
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

  res.json({ orders: orders.map((o) => toOrderDTO(o)) });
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

    const shouldPromptFeedback =
      parsed.data.orderStatus === 'READY' ||
      parsed.data.orderStatus === 'COMPLETED';

    const { updatedOrder, freedTable } = await prisma.$transaction(async (tx) => {
      const updatedOrder = await tx.order.update({
        where: { id: existing.id },
        data: {
          orderStatus: parsed.data.orderStatus,
          ...(shouldPromptFeedback && !existing.feedbackPromptedAt
            ? { feedbackPromptedAt: new Date() }
            : {}),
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
  imageUrl: z.string().max(1_500_000).nullable().optional(),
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
      imageUrl:
        req.body?.imageUrl !== undefined
          ? typeof req.body.imageUrl === 'string' && req.body.imageUrl.trim()
            ? req.body.imageUrl.trim()
            : null
          : existing.imageUrl,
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
    all: req.query.all === '1' || req.query.all === 'true',
  });

  const orders = await prisma.order.findMany({
    where: {
      restaurantId: req.owner!.restaurantId,
      createdAt: end ? { gte: start, lte: end } : { gte: start },
    },
    include: { items: true },
    orderBy: { createdAt: 'asc' },
  });

  res.json(buildAnalyticsSummary(orders, period));
});

ownerRouter.get('/feedback', async (req: AuthedRequest, res) => {
  const [restaurant, ratedOrders] = await Promise.all([
    prisma.restaurant.findUnique({
      where: { id: req.owner!.restaurantId },
      select: { name: true },
    }),
    prisma.order.findMany({
      where: {
        restaurantId: req.owner!.restaurantId,
        feedbackRating: { not: null },
      },
      include: { items: true },
      orderBy: [{ feedbackSubmittedAt: 'desc' }, { createdAt: 'desc' }],
    }),
  ]);

  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
  };
  let sum = 0;

  const responses = ratedOrders.map((o) => {
    const stars = Math.min(5, Math.max(1, o.feedbackRating ?? 5)) as
      | 1
      | 2
      | 3
      | 4
      | 5;
    distribution[stars] += 1;
    sum += stars;
    return {
      orderId: o.id,
      invoiceNumber: getOrderInvoiceNumber(o, restaurant?.name),
      tableNumber: o.tableNumber,
      customerName: o.customerName,
      customerMobile: o.customerMobile,
      rating: stars,
      comment: o.feedbackComment ?? null,
      submittedAt: (o.feedbackSubmittedAt ?? o.updatedAt).toISOString(),
      totalAmount: o.totalAmount,
      itemsSummary: o.items.map((it) => `${it.quantity}× ${it.name}`).join(', '),
    };
  });

  const totalResponses = responses.length;
  const averageRating =
    totalResponses > 0 ? Number((sum / totalResponses).toFixed(2)) : null;

  res.json({
    averageRating,
    totalResponses,
    distribution,
    responses,
  });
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
  ownerUpiQrUrl: z.string().trim().max(500_000).optional(),
  razorpayAccountId: z.string().trim().max(80).optional(),
});

ownerRouter.patch('/payout-settings', async (req: AuthedRequest, res) => {
  const parsed = payoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid UPI payout settings' });
    return;
  }

  const updated = await prisma.restaurant.update({
    where: { id: req.owner!.restaurantId },
    data: {
      ownerAccountHolder: null,
      ownerBankName: null,
      ownerAccountNumber: null,
      ownerIfscCode: null,
      ownerUpiId: parsed.data.ownerUpiId || null,
      ownerUpiQrUrl: parsed.data.ownerUpiQrUrl || null,
      razorpayAccountId: parsed.data.razorpayAccountId || null,
    },
  });

  res.json({ restaurant: toRestaurantBranding(updated, true) });
});

const locationSchema = z.object({
  latitude: z.number().min(-90).max(90).nullable(),
  longitude: z.number().min(-180).max(180).nullable(),
  geofenceRadiusMeters: z.number().int().min(10).max(500).default(30),
});

ownerRouter.patch('/location-settings', async (req: AuthedRequest, res) => {
  const parsed = locationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid location geofence settings' });
    return;
  }

  const updated = await prisma.restaurant.update({
    where: { id: req.owner!.restaurantId },
    data: {
      latitude: parsed.data.latitude,
      longitude: parsed.data.longitude,
      geofenceRadiusMeters: parsed.data.geofenceRadiusMeters,
    },
  });

  res.json({ restaurant: toRestaurantBranding(updated, true) });
});

ownerRouter.patch('/branding', async (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      logoImageUrl: z.string().max(1_500_000).nullable().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid restaurant profile photo' });
    return;
  }

  const updated = await prisma.restaurant.update({
    where: { id: req.owner!.restaurantId },
    data: {
      logoImageUrl: parsed.data.logoImageUrl || null,
    },
  });

  emitMenuUpdated(req.owner!.restaurantId);
  res.json({ restaurant: toRestaurantBranding(updated, true) });
});
