import crypto from 'node:crypto';
import { Router } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import { calculateDistanceMeters } from '@cafe-qr/shared';
import { prisma } from '../lib/prisma';
import {
  toDiningTableDTO,
  toOrderDTO,
  toRestaurantBranding,
  toStreakDTO,
} from '../lib/mappers';
import { recordCustomerVisitStreak } from '../lib/streak';
import { generateInvoiceNumber } from '../lib/invoice';
import {
  createRazorpayOrder,
  isRazorpayConfigured,
  verifyRazorpaySignature,
} from '../lib/razorpay';
import {
  emitOrderCreated,
  emitOrderUpdated,
  emitStreaksUpdated,
  emitTableUpdated,
} from '../realtime/socket';

export const publicRouter = Router();
const SCAN_WINDOW_MS = 5 * 60 * 1000; // 5 minutes if no item added to cart
const SCAN_CART_WINDOW_MS = 24 * 60 * 60 * 1000; // Unlocked permanently once an item is added to cart

function checkCustomerGeofence(
  restaurant: {
    name: string;
    latitude: number | null;
    longitude: number | null;
    geofenceRadiusMeters: number;
  },
  rawLat: unknown,
  rawLng: unknown,
):
  | { ok: true }
  | { ok: false; status: number; code: string; error: string; distanceMeters?: number } {
  if (restaurant.latitude == null || restaurant.longitude == null) {
    return { ok: true };
  }
  const lat = typeof rawLat === 'number' ? rawLat : Number(rawLat);
  const lng = typeof rawLng === 'number' ? rawLng : Number(rawLng);
  const radius = restaurant.geofenceRadiusMeters || 30;
  if (
    rawLat === undefined ||
    rawLat === null ||
    rawLng === undefined ||
    rawLng === null ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng)
  ) {
    return {
      ok: false,
      status: 403,
      code: 'LOCATION_REQUIRED',
      error: `Location permission is required to verify you are within ${radius}m of ${restaurant.name}.`,
    };
  }
  const distanceMeters = calculateDistanceMeters(
    restaurant.latitude,
    restaurant.longitude,
    lat,
    lng,
  );
  if (distanceMeters > radius) {
    return {
      ok: false,
      status: 403,
      code: 'OUT_OF_RANGE',
      distanceMeters: Math.round(distanceMeters),
      error: `You are ${Math.round(distanceMeters)}m away from ${restaurant.name}. Ordering is only allowed within ${radius}m.`,
    };
  }
  return { ok: true };
}

const orderItemsInputSchema = z
  .array(
    z.object({
      menuItemId: z.string().min(1),
      quantity: z.number().int().min(1).max(50),
    }),
  )
  .min(1);

const placeOrderSchema = z
  .object({
    customerName: z.string().trim().min(1).max(80),
    customerMobile: z.string().trim().min(6).max(20),
    adultsCount: z.number().int().min(0).max(50),
    childrenCount: z.number().int().min(0).max(50).default(0),
    paymentSource: z.enum(['CASH', 'ONLINE']),
    upiApp: z.string().trim().max(40).optional(),
    razorpayOrderId: z.string().trim().optional(),
    razorpayPaymentId: z.string().trim().optional(),
    razorpaySignature: z.string().trim().optional(),
    items: orderItemsInputSchema,
  })
  .refine((data) => data.adultsCount + data.childrenCount >= 1, {
    message: 'At least 1 guest (adult or child) is required',
  });

publicRouter.get('/restaurants', async (_req, res) => {
  const restaurants = await prisma.restaurant.findMany({
    where: { isPaused: false },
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
    if (restaurant.isPaused) {
      res.json({
        state: 'PAUSED',
        restaurant: toRestaurantBranding(restaurant),
        message:
          'This restaurant ordering system is temporarily paused. Please contact the café staff.',
      });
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
    const scanToken =
      req.header('x-scan-token') ||
      (typeof req.query.scanToken === 'string' ? req.query.scanToken : undefined);
    const isAdminPreview = req.query.preview === 'admin';

    const [streaks, ratedOrders] = await Promise.all([
      prisma.customerStreak.findMany({
        where: { restaurantId: restaurant.id },
        orderBy: [
          { currentStreak: 'desc' },
          { totalVisits: 'desc' },
          { lastVisitDate: 'desc' },
        ],
        take: 10,
      }),
      prisma.order.findMany({
        where: {
          restaurantId: restaurant.id,
          feedbackRating: { not: null },
        },
        select: {
          id: true,
          customerName: true,
          feedbackRating: true,
          feedbackComment: true,
          feedbackSubmittedAt: true,
          updatedAt: true,
        },
        orderBy: [{ feedbackSubmittedAt: 'desc' }, { createdAt: 'desc' }],
        take: 50,
      }),
    ]);

    const publicFeedbacks = ratedOrders.map((o) => ({
      id: o.id,
      customerName: o.customerName,
      rating: Math.min(5, Math.max(1, o.feedbackRating ?? 5)),
      comment: o.feedbackComment ?? null,
      submittedAt: (o.feedbackSubmittedAt ?? o.updatedAt).toISOString(),
    }));

    if (isAdminPreview) {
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
        feedbacks: publicFeedbacks,
        scanToken: 'admin-preview',
        scanExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      });
      return;
    }

    // Keep a customer's session active for Live Order Tracking, Bill/Receipt, and 5-Star Feedback
    // even if the owner already freed the table (as long as no other guest reserved the table yet
    // and this customer hasn't finished/closed feedback).
    if (sessionToken) {
      const matchingOrder = await prisma.order.findFirst({
        where: {
          restaurantId: restaurant.id,
          tableNumber,
          sessionToken,
        },
        include: { items: true },
        orderBy: { createdAt: 'desc' },
      });

      const tableOwnedBySomeoneElse =
        table.status === 'RESERVED' &&
        table.activeOrderId !== null &&
        table.activeOrderId !== matchingOrder?.id;

      if (matchingOrder && !tableOwnedBySomeoneElse) {
        const submittedExpired =
          matchingOrder.feedbackSubmittedAt != null &&
          Date.now() - matchingOrder.feedbackSubmittedAt.getTime() >= 60_000;
        if (submittedExpired && !matchingOrder.feedbackClosedAt) {
          await prisma.order.update({
            where: { id: matchingOrder.id },
            data: { feedbackClosedAt: new Date() },
          });
        }
        if (matchingOrder.feedbackClosedAt || submittedExpired) {
          res.json({
            state: 'CLOSED',
            restaurant: toRestaurantBranding(restaurant),
            reason: matchingOrder.feedbackSubmittedAt
              ? 'FEEDBACK_SUBMITTED'
              : 'FEEDBACK_TIMEOUT',
            message: matchingOrder.feedbackSubmittedAt
              ? `Thank you for your response on ${restaurant.name}, visit again... Your session has closed.`
              : 'Feedback page closed after 1 minute of inactivity. Please scan the table QR at the café to start a new order.',
          });
          return;
        }
        res.json({
          state: 'ACTIVE_SESSION',
          restaurant: toRestaurantBranding(restaurant),
          table: toDiningTableDTO(table),
          order: toOrderDTO(matchingOrder, restaurant.name),
          streaks: streaks.map((s) => toStreakDTO(s, false)),
          feedbacks: publicFeedbacks,
        });
        return;
      }
    }

    if (table.status === 'RESERVED' && table.activeOrderId) {
      res.json({
        state: 'RESERVED',
        restaurant: toRestaurantBranding(restaurant),
        table: toDiningTableDTO(table),
        message: `Table #${table.tableNumber} is currently Reserved while an order is being processed. It will reopen once payment is completed.`,
      });
      return;
    }

    const now = new Date();
    let activeScanSession;
    if (scanToken) {
      const existingScan = await prisma.tableScanSession.findUnique({
        where: { token: scanToken },
      });
      if (
        !existingScan ||
        existingScan.restaurantId !== restaurant.id ||
        existingScan.tableNumber !== tableNumber ||
        existingScan.closedAt !== null ||
        (!existingScan.hasCartActivity && existingScan.expiresAt <= now)
      ) {
        if (
          existingScan &&
          existingScan.closedAt === null &&
          !existingScan.hasCartActivity &&
          existingScan.expiresAt <= now
        ) {
          await prisma.tableScanSession.update({
            where: { id: existingScan.id },
            data: { closedAt: now },
          });
        }
        res.json({
          state: 'CLOSED',
          restaurant: toRestaurantBranding(restaurant),
          reason: 'SCAN_EXPIRED',
          message:
            'Your QR session closed after 5 minutes without adding an item. Please scan the table QR code at the café again.',
        });
        return;
      }
      activeScanSession = existingScan;
    } else {
      activeScanSession = await prisma.tableScanSession.create({
        data: {
          restaurantId: restaurant.id,
          tableNumber,
          token: crypto.randomUUID(),
          expiresAt: new Date(now.getTime() + SCAN_WINDOW_MS),
        },
      });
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
      feedbacks: publicFeedbacks,
      scanToken: activeScanSession.token,
      scanExpiresAt: activeScanSession.expiresAt.toISOString(),
      hasCartActivity: activeScanSession.hasCartActivity,
    });
  },
);

function encodeUpiParams(entries: Array<[string, string]>): string {
  return entries
    .map(
      ([k, v]) =>
        `${encodeURIComponent(k)}=${encodeURIComponent(v).replace(/%40/g, '@')}`,
    )
    .join('&');
}

function buildUpiPaymentDetails(params: {
  ownerUpiId?: string | null;
  ownerUpiQrUrl?: string | null;
  restaurantName: string;
  tableNumber?: number;
  totalAmount?: number;
}): { upiUri: string | null; isMerchantQr: boolean; directImageDataUrl: string | null } {
  const cleanName = params.restaurantName.replace(/[#&=?+]/g, ' ').trim();
  const cleanNote = params.tableNumber
    ? `Order at ${cleanName} Table ${params.tableNumber}`
    : `Payment to ${cleanName}`;
  const rawQr = params.ownerUpiQrUrl?.trim() || '';

  // 1. If the owner uploaded an actual QR image (data:image/... or image URL), preserve it verbatim
  // while still providing the clean upi://pay link with order amount for payment app launch if ownerUpiId exists.
  if (rawQr && !rawQr.toLowerCase().startsWith('upi://pay')) {
    const cleanVpa = params.ownerUpiId?.trim();
    const uriEntries: Array<[string, string]> = cleanVpa
      ? [
          ['pa', cleanVpa],
          ['pn', cleanName],
          ...(typeof params.totalAmount === 'number' && params.totalAmount > 0
            ? ([['am', params.totalAmount.toFixed(2)]] as Array<[string, string]>)
            : []),
          ['cu', 'INR'],
          ['tn', cleanNote],
        ]
      : [];
    const fallbackUri = cleanVpa ? `upi://pay?${encodeUpiParams(uriEntries)}` : null;
    return {
      upiUri: fallbackUri,
      isMerchantQr: false,
      directImageDataUrl: rawQr,
    };
  }

  // 2. If the owner provided a decoded upi://pay QR payload
  if (rawQr.toLowerCase().startsWith('upi://pay')) {
    const qIndex = rawQr.indexOf('?');
    const search =
      qIndex >= 0 ? new URLSearchParams(rawQr.slice(qIndex + 1)) : new URLSearchParams();
    const hasSign = Boolean(search.get('sign')?.trim());
    const mc = search.get('mc')?.trim() || '';
    const hasMerchantMc = Boolean(mc && mc !== '0000');
    const isMerchantQr = hasSign || hasMerchantMc || Boolean(search.get('orgid')?.trim());

    // Never strip `sign` or alter a cryptographically signed NPCI Business QR!
    if (hasSign) {
      return {
        upiUri: rawQr,
        isMerchantQr: true,
        directImageDataUrl: null,
      };
    }

    const vpa = search.get('pa')?.trim() || params.ownerUpiId?.trim() || '';
    const payeeName = search.get('pn')?.trim() || cleanName;
    if (!vpa) {
      return { upiUri: null, isMerchantQr: false, directImageDataUrl: null };
    }

    const merged = new URLSearchParams(search);
    merged.set('pa', vpa);
    merged.set('pn', payeeName);
    if (typeof params.totalAmount === 'number' && params.totalAmount > 0) {
      merged.set('am', params.totalAmount.toFixed(2));
    }
    merged.set('cu', 'INR');
    merged.set('tn', cleanNote);
    const entries: Array<[string, string]> = [];
    merged.forEach((value, key) => entries.push([key, value]));
    return {
      upiUri: `upi://pay?${encodeUpiParams(entries)}`,
      isMerchantQr,
      directImageDataUrl: null,
    };
  }

  // 3. Only a UPI ID was configured: embed exact order amount & keep `@` unencoded in `pa`
  const cleanVpa = params.ownerUpiId?.trim();
  if (!cleanVpa) {
    return { upiUri: null, isMerchantQr: false, directImageDataUrl: null };
  }

  const entries: Array<[string, string]> = [
    ['pa', cleanVpa],
    ['pn', cleanName],
  ];
  if (typeof params.totalAmount === 'number' && params.totalAmount > 0) {
    entries.push(['am', params.totalAmount.toFixed(2)]);
  }
  entries.push(['cu', 'INR'], ['tn', cleanNote]);

  return {
    upiUri: `upi://pay?${encodeUpiParams(entries)}`,
    isMerchantQr: false,
    directImageDataUrl: null,
  };
}

publicRouter.get('/restaurants/:slug/upi-qr.png', async (req, res) => {
  const restaurant = await prisma.restaurant.findUnique({
    where: { slug: req.params.slug },
  });
  if (!restaurant) {
    res.status(404).end();
    return;
  }

  const upiDetails = buildUpiPaymentDetails({
    ownerUpiId: restaurant.ownerUpiId,
    ownerUpiQrUrl: restaurant.ownerUpiQrUrl,
    restaurantName: restaurant.name,
  });
  if (!upiDetails.upiUri) {
    res.status(404).end();
    return;
  }

  const buf = await QRCode.toBuffer(upiDetails.upiUri, { width: 240, margin: 1 });
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'no-store');
  res.send(buf);
});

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
    if (restaurant.isPaused) {
      res.status(403).json({ error: 'Ordering is temporarily paused for this restaurant' });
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

    const scanToken =
      req.header('x-scan-token') ||
      (typeof req.body?.scanToken === 'string' ? req.body.scanToken : undefined);
    const now = new Date();
    const scanSession = scanToken
      ? await prisma.tableScanSession.findUnique({ where: { token: scanToken } })
      : null;
    if (
      !scanSession ||
      scanSession.restaurantId !== restaurant.id ||
      scanSession.tableNumber !== tableNumber ||
      scanSession.closedAt !== null ||
      (!scanSession.hasCartActivity && scanSession.expiresAt <= now)
    ) {
      if (
        scanSession &&
        scanSession.closedAt === null &&
        !scanSession.hasCartActivity &&
        scanSession.expiresAt <= now
      ) {
        await prisma.tableScanSession.update({
          where: { id: scanSession.id },
          data: { closedAt: now },
        });
      }
      res.status(410).json({
        error:
          'Your 5-minute QR scan session expired without adding items. Please scan the table QR code at the café again.',
        code: 'SCAN_EXPIRED',
      });
      return;
    }

    const geoCheck = checkCustomerGeofence(
      restaurant,
      req.body?.customerLat ?? req.header('x-customer-lat'),
      req.body?.customerLng ?? req.header('x-customer-lng'),
    );
    if (!geoCheck.ok) {
      res.status(geoCheck.status).json({
        error: geoCheck.error,
        code: geoCheck.code,
        distanceMeters: geoCheck.distanceMeters,
      });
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

    const upiDetails = buildUpiPaymentDetails({
      ownerUpiId: restaurant.ownerUpiId,
      ownerUpiQrUrl: restaurant.ownerUpiQrUrl,
      restaurantName: restaurant.name,
      tableNumber,
      totalAmount,
    });

    let upiQrDataUrl: string | null = upiDetails.directImageDataUrl;
    if (!upiQrDataUrl && upiDetails.upiUri) {
      upiQrDataUrl = await QRCode.toDataURL(upiDetails.upiUri, {
        width: 260,
        margin: 1,
      });
    } else if (!upiQrDataUrl && restaurant.ownerUpiQrUrl) {
      upiQrDataUrl = restaurant.ownerUpiQrUrl;
    }

    res.json({
      ...rzpOrder,
      totalAmount,
      restaurantName: restaurant.name,
      upiQrDataUrl,
      upiUri: upiDetails.upiUri,
      isMerchantQr: upiDetails.isMerchantQr,
      ownerUpiId: restaurant.ownerUpiId ?? null,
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
    if (restaurant.isPaused) {
      res.status(403).json({ error: 'Ordering is temporarily paused for this restaurant' });
      return;
    }

    const scanToken =
      req.header('x-scan-token') ||
      (typeof req.body?.scanToken === 'string' ? req.body.scanToken : undefined);
    const now = new Date();
    const scanSession = scanToken
      ? await prisma.tableScanSession.findUnique({ where: { token: scanToken } })
      : null;
    if (
      !scanSession ||
      scanSession.restaurantId !== restaurant.id ||
      scanSession.tableNumber !== tableNumber ||
      scanSession.closedAt !== null ||
      (!scanSession.hasCartActivity && scanSession.expiresAt <= now)
    ) {
      if (
        scanSession &&
        scanSession.closedAt === null &&
        !scanSession.hasCartActivity &&
        scanSession.expiresAt <= now
      ) {
        await prisma.tableScanSession.update({
          where: { id: scanSession.id },
          data: { closedAt: now },
        });
      }
      res.status(410).json({
        error:
          'Your 5-minute QR scan session expired without adding items. Please scan the table QR code at the café again.',
        code: 'SCAN_EXPIRED',
      });
      return;
    }

    const geoCheck = checkCustomerGeofence(
      restaurant,
      req.body?.customerLat ?? req.header('x-customer-lat'),
      req.body?.customerLng ?? req.header('x-customer-lng'),
    );
    if (!geoCheck.ok) {
      res.status(geoCheck.status).json({
        error: geoCheck.error,
        code: geoCheck.code,
        distanceMeters: geoCheck.distanceMeters,
      });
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
        const razorpayConfigured = isRazorpayConfigured();
        if (isOnline && razorpayConfigured) {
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
        }

        // For direct UPI QR payments (without Razorpay server webhook/keys),
        // stay PENDING until the restaurant owner verifies receipt on their payment app.
        const paymentStatus = isOnline
          ? razorpayConfigured
            ? 'PAID'
            : 'PENDING'
          : 'PENDING';
        const paymentMethodDetail = isOnline
          ? razorpayConfigured
            ? `UPI (${parsed.data.upiApp || 'Razorpay'})`
            : `UPI QR (${parsed.data.upiApp || 'UPI'})`
          : 'CASH';
        const razorpayOrderId = isOnline
          ? parsed.data.razorpayOrderId || null
          : null;
        const razorpayPaymentId = isOnline
          ? parsed.data.razorpayPaymentId || null
          : null;
        const invoiceNumber = generateInvoiceNumber(restaurant.name);

        const createdOrder = await tx.order.create({
          data: {
            invoiceNumber,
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
            paidAt: paymentStatus === 'PAID' ? new Date() : null,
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

        await tx.tableScanSession.update({
          where: { id: scanSession.id },
          data: { closedAt: new Date() },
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

      const orderDTO = toOrderDTO(result.order, restaurant.name);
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
    if (restaurant.isPaused) {
      res.status(403).json({ error: 'This restaurant system is temporarily paused' });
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
    if (order.paymentStatus !== 'PAID' && order.paymentSource !== 'CASH') {
      res.status(400).json({ error: 'Receipt is available once payment is done' });
      return;
    }

    res.json({
      restaurant: toRestaurantBranding(restaurant),
      order: toOrderDTO(order, restaurant.name),
    });
  },
);

publicRouter.post(
  '/restaurants/:slug/tables/:tableNumber/scan/activity',
  async (req, res) => {
    const scanToken =
      req.header('x-scan-token') ||
      (typeof req.body?.scanToken === 'string' ? req.body.scanToken : undefined);
    if (!scanToken) {
      res.status(400).json({ error: 'Missing scanToken' });
      return;
    }

    const scanSession = await prisma.tableScanSession.findUnique({
      where: { token: scanToken },
      include: { restaurant: true },
    });
    const now = new Date();
    if (
      !scanSession ||
      scanSession.restaurant.slug !== req.params.slug ||
      scanSession.closedAt !== null ||
      (!scanSession.hasCartActivity && scanSession.expiresAt <= now)
    ) {
      res.status(410).json({ error: 'Scan session expired', code: 'SCAN_EXPIRED' });
      return;
    }

    const markCartActive = req.body?.hasCartActivity === true;
    const updated = await prisma.tableScanSession.update({
      where: { id: scanSession.id },
      data: markCartActive
        ? {
            hasCartActivity: true,
            expiresAt: new Date(now.getTime() + SCAN_CART_WINDOW_MS),
          }
        : {
            expiresAt: scanSession.hasCartActivity
              ? scanSession.expiresAt
              : new Date(now.getTime() + SCAN_WINDOW_MS),
          },
    });
    res.json({
      hasCartActivity: updated.hasCartActivity,
      scanExpiresAt: updated.expiresAt.toISOString(),
    });
  },
);

publicRouter.post(
  '/restaurants/:slug/tables/:tableNumber/scan/close',
  async (req, res) => {
    const scanToken =
      req.header('x-scan-token') ||
      (typeof req.body?.scanToken === 'string' ? req.body.scanToken : undefined);
    if (!scanToken) {
      res.json({ closed: true });
      return;
    }
    await prisma.tableScanSession.updateMany({
      where: { token: scanToken, closedAt: null },
      data: { closedAt: new Date() },
    });
    res.json({ closed: true });
  },
);

const feedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(400).optional(),
});

publicRouter.post(
  '/restaurants/:slug/orders/:orderId/feedback',
  async (req, res) => {
    const sessionToken =
      req.header('x-table-session') ||
      (typeof req.body?.sessionToken === 'string' ? req.body.sessionToken : undefined);

    const parsed = feedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please choose a rating between 1 and 5 stars' });
      return;
    }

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
      res.status(403).json({ error: 'Invalid session token' });
      return;
    }

    const now = new Date();
    const updated = await prisma.order.update({
      where: { id: order.id },
      data: {
        feedbackRating: parsed.data.rating,
        feedbackComment: parsed.data.comment || null,
        feedbackSubmittedAt: order.feedbackSubmittedAt ?? now,
      },
      include: { items: true },
    });

    const orderDTO = toOrderDTO(updated, restaurant.name);
    emitOrderUpdated(orderDTO);
    res.json({ closed: false, closeAfterSeconds: 60, order: orderDTO });
  },
);

publicRouter.post(
  '/restaurants/:slug/orders/:orderId/feedback/close',
  async (req, res) => {
    const sessionToken =
      req.header('x-table-session') ||
      (typeof req.body?.sessionToken === 'string' ? req.body.sessionToken : undefined);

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
    if (!order || !sessionToken || order.sessionToken !== sessionToken) {
      res.status(403).json({ error: 'Invalid session token' });
      return;
    }

    const updated = await prisma.order.update({
      where: { id: order.id },
      data: {
        feedbackClosedAt: order.feedbackClosedAt ?? new Date(),
      },
      include: { items: true },
    });
    emitOrderUpdated(toOrderDTO(updated, restaurant.name));
    res.json({ closed: true });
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
