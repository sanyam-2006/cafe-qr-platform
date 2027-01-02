import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { hashPassword, verifyPassword } from '../src/lib/auth';
import { buildAnalyticsSummary, resolveDateRange } from '../src/lib/analytics';
import { normalizeMobile } from '../src/lib/streak';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';

describe('Core utilities', () => {
  it('hashes and verifies owner passwords with scrypt', () => {
    const hash = hashPassword('secret-pass-99');
    assert.equal(verifyPassword('secret-pass-99', hash), true);
    assert.equal(verifyPassword('wrong-pass', hash), false);
  });

  it('normalizes mobile numbers cleanly', () => {
    assert.equal(normalizeMobile('+91 98765-43210'), '9876543210');
    assert.equal(normalizeMobile('9876543210'), '9876543210');
  });

  it('aggregates daily Cash vs Online revenue and guest counts', () => {
    const now = new Date('2026-12-31T11:15:00.000Z'); // 4:45 PM IST
    const summary = buildAnalyticsSummary(
      [
        {
          id: '1',
          invoiceNumber: null,
          restaurantId: 'r1',
          tableId: 't1',
          tableNumber: 1,
          sessionToken: 's1',
          customerName: 'A',
          customerMobile: '1111111111',
          adultsCount: 2,
          childrenCount: 1,
          paymentSource: 'CASH',
          paymentStatus: 'PAID',
          paymentMethodDetail: 'CASH',
          razorpayOrderId: null,
          razorpayPaymentId: null,
          paidAt: now,
          orderStatus: 'COMPLETED',
          etaMinutes: 10,
          etaReadyAt: null,
          etaNote: null,
          totalAmount: 300,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: '2',
          invoiceNumber: null,
          restaurantId: 'r1',
          tableId: 't2',
          tableNumber: 2,
          sessionToken: 's2',
          customerName: 'B',
          customerMobile: '2222222222',
          adultsCount: 4,
          childrenCount: 2,
          paymentSource: 'ONLINE',
          paymentStatus: 'PAID',
          paymentMethodDetail: 'UPI (GPay)',
          razorpayOrderId: 'order_test_1',
          razorpayPaymentId: 'pay_test_1',
          paidAt: now,
          orderStatus: 'COMPLETED',
          etaMinutes: 15,
          etaReadyAt: null,
          etaNote: null,
          totalAmount: 700,
          createdAt: now,
          updatedAt: now,
        },
      ],
      'daily',
    );

    assert.equal(summary.totalOrders, 2);
    assert.equal(summary.totalRevenue, 1000);
    assert.equal(summary.cashRevenue, 300);
    assert.equal(summary.onlineRevenue, 700);
    assert.equal(summary.totalAdults, 6);
    assert.equal(summary.totalChildren, 3);
    assert.equal(summary.buckets[0]?.label, '4 PM');
  });

  it('resolves daily, monthly, yearly, and custom date ranges', () => {
    const daily = resolveDateRange({ period: 'daily', date: '2026-12-10' });
    assert.equal(daily.start.getFullYear(), 2026);
    assert.equal(daily.start.getMonth(), 11);
    assert.equal(daily.start.getDate(), 10);
    assert.equal(daily.end?.getDate(), 10);

    const monthly = resolveDateRange({ period: 'monthly', date: '2026-12-10' });
    assert.equal(monthly.start.getDate(), 1);
    assert.equal(monthly.end?.getDate(), 31);

    const custom = resolveDateRange({
      period: 'daily',
      from: '2026-12-01',
      to: '2026-12-05',
    });
    assert.equal(custom.start.getDate(), 1);
    assert.equal(custom.end?.getDate(), 5);
  });
});

describe('Table QR lock, guest Cash checkout, ETA, and release lifecycle', () => {
  let server: http.Server;
  let baseUrl = '';
  let ownerToken = '';
  let orderId = '';
  let sessionToken = '';
  let menuItemId = '';

  before(async () => {
    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });

    // Ensure table 6 is clean before test
    const brew = await prisma.restaurant.findUniqueOrThrow({
      where: { restaurantCode: 'RST-1001' },
    });
    await prisma.diningTable.update({
      where: { restaurantId_tableNumber: { restaurantId: brew.id, tableNumber: 6 } },
      data: { status: 'AVAILABLE', activeOrderId: null, activeSessionToken: null },
    });
  });

  after(async () => {
    if (orderId) {
      await prisma.orderItem.deleteMany({ where: { orderId } });
      await prisma.order.deleteMany({ where: { id: orderId } });
    }
    const brew = await prisma.restaurant.findUnique({
      where: { restaurantCode: 'RST-1001' },
    });
    if (brew) {
      await prisma.diningTable.updateMany({
        where: { restaurantId: brew.id, tableNumber: 6 },
        data: { status: 'AVAILABLE', activeOrderId: null, activeSessionToken: null },
      });
      await prisma.customerStreak.deleteMany({
        where: { restaurantId: brew.id, customerMobile: '9998887776' },
      });
      await prisma.tableScanSession.deleteMany({
        where: { restaurantId: brew.id, tableNumber: 6 },
      });
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  it('logs in owner with Restaurant ID and runs full table lifecycle', async () => {
    const loginRes = await fetch(`${baseUrl}/api/owner/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        restaurantCode: 'RST-1001',
        email: 'owner@brewhaven.cafe',
        password: 'password123',
      }),
    });
    assert.equal(loginRes.status, 200);
    const loginJson = (await loginRes.json()) as {
      token: string;
      restaurant: { id: string };
    };
    ownerToken = loginJson.token;
    const brewRestaurantId = loginJson.restaurant.id;

    // 1. Scan Table 6 when available -> receives 10-minute scanToken
    const scan1 = await fetch(`${baseUrl}/api/public/restaurants/brew-haven/tables/6/scan`);
    assert.equal(scan1.status, 200);
    const scan1Json = (await scan1.json()) as {
      state: string;
      items: Array<{ id: string }>;
      scanToken: string;
      scanExpiresAt: string;
    };
    assert.equal(scan1Json.state, 'AVAILABLE');
    assert.ok(scan1Json.scanToken);
    assert.ok(scan1Json.scanExpiresAt);
    menuItemId = scan1Json.items[0].id;

    // Order without valid scanToken is rejected with 410
    const missingScanOrderRes = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/tables/6/orders`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: 'Blocked Guest',
          customerMobile: '9998887776',
          adultsCount: 1,
          childrenCount: 0,
          paymentSource: 'CASH',
          items: [{ menuItemId, quantity: 1 }],
        }),
      },
    );
    assert.equal(missingScanOrderRes.status, 410);

    // 2. Customer places Cash order without login using active scanToken
    const orderRes = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/tables/6/orders`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-scan-token': scan1Json.scanToken,
        },
        body: JSON.stringify({
          customerName: 'Test Guest',
          customerMobile: '9998887776',
          adultsCount: 2,
          childrenCount: 1,
          paymentSource: 'CASH',
          items: [{ menuItemId, quantity: 2 }],
        }),
      },
    );
    assert.equal(orderRes.status, 201);
    const orderJson = (await orderRes.json()) as {
      sessionToken: string;
      order: { id: string; paymentSource: string; adultsCount: number; childrenCount: number };
    };
    sessionToken = orderJson.sessionToken;
    orderId = orderJson.order.id;
    assert.equal(orderJson.order.paymentSource, 'CASH');
    assert.equal(orderJson.order.adultsCount, 2);
    assert.equal(orderJson.order.childrenCount, 1);

    // 3. Same device scans Table 6 -> resumes ACTIVE_SESSION
    const sameDeviceScan = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/tables/6/scan`,
      { headers: { 'x-table-session': sessionToken } },
    );
    const sameDeviceJson = (await sameDeviceScan.json()) as { state: string };
    assert.equal(sameDeviceJson.state, 'ACTIVE_SESSION');

    // 4. Other device scans Table 6 -> sees RESERVED
    const otherDeviceScan = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/tables/6/scan`,
    );
    const otherDeviceJson = (await otherDeviceScan.json()) as { state: string };
    assert.equal(otherDeviceJson.state, 'RESERVED');

    // 5. Owner sends 15-minute ETA
    const etaRes = await fetch(`${baseUrl}/api/owner/orders/${orderId}/eta`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ etaMinutes: 15 }),
    });
    assert.equal(etaRes.status, 200);
    const etaJson = (await etaRes.json()) as {
      order: { etaMinutes: number; orderStatus: string };
    };
    assert.equal(etaJson.order.etaMinutes, 15);
    assert.equal(etaJson.order.orderStatus, 'PREPARING');

    // 5b. Cash order bill/receipt is immediately available even before Cash Collected
    const pendingCashCustReceipt = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/orders/${orderId}/receipt`,
      { headers: { 'x-table-session': sessionToken } },
    );
    assert.equal(pendingCashCustReceipt.status, 200);
    const pendingCashOwnerReceipt = await fetch(
      `${baseUrl}/api/owner/orders/${orderId}/receipt?token=${encodeURIComponent(ownerToken)}`,
    );
    assert.equal(pendingCashOwnerReceipt.status, 200);
    assert.ok((await pendingCashOwnerReceipt.text()).includes('CASH BILL'));

    // 6. Owner marks Cash Collected & frees table
    const payRes = await fetch(`${baseUrl}/api/owner/orders/${orderId}/payment`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ paymentStatus: 'PAID', completeAndFreeTable: true }),
    });
    assert.equal(payRes.status, 200);
    const payJson = (await payRes.json()) as { table: { status: string } };
    assert.equal(payJson.table.status, 'AVAILABLE');

    // 6a. Existing customer retains ACTIVE_SESSION after table is freed so 5-Star Feedback still shows
    const scanAfterFree = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/tables/6/scan`,
      { headers: { 'x-table-session': sessionToken } },
    );
    assert.equal(scanAfterFree.status, 200);
    const scanAfterFreeJson = (await scanAfterFree.json()) as { state: string };
    assert.equal(scanAfterFreeJson.state, 'ACTIVE_SESSION');

    // 6b. Customer can fetch paid order receipt using sessionToken
    const receiptRes = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/orders/${orderId}/receipt`,
      { headers: { 'x-table-session': sessionToken } },
    );
    assert.equal(receiptRes.status, 200);
    const receiptJson = (await receiptRes.json()) as {
      order: { paymentStatus: string };
    };
    assert.equal(receiptJson.order.paymentStatus, 'PAID');

    // 6b2. Owner can download paid invoice HTML with attachment disposition and Invoice No.
    const ownerReceiptRes = await fetch(
      `${baseUrl}/api/owner/orders/${orderId}/receipt?download=1&token=${encodeURIComponent(ownerToken)}`,
    );
    assert.equal(ownerReceiptRes.status, 200);
    assert.ok(
      ownerReceiptRes.headers
        .get('content-disposition')
        ?.includes('attachment;'),
    );
    const ownerReceiptHtml = await ownerReceiptRes.text();
    assert.ok(ownerReceiptHtml.includes('Invoice No.:'));

    // 6b3. Owner & Admin Excel (.xlsx) exports return valid Office Open XML workbooks
    const ownerExcelRes = await fetch(
      `${baseUrl}/api/owner/export/excel?period=daily&token=${encodeURIComponent(ownerToken)}`,
    );
    assert.equal(ownerExcelRes.status, 200);
    assert.ok(
      ownerExcelRes.headers
        .get('content-type')
        ?.includes('spreadsheetml.sheet'),
    );
    const ownerExcelBuf = Buffer.from(await ownerExcelRes.arrayBuffer());
    assert.equal(ownerExcelBuf[0], 0x50); // 'P'
    assert.equal(ownerExcelBuf[1], 0x4b); // 'K'

    const adminExcelRes = await fetch(
      `${baseUrl}/api/admin/export/excel?period=monthly`,
      {
        headers: {
          'x-super-admin-key': process.env.SUPER_ADMIN_KEY || 'super-admin-dev-key',
        },
      },
    );
    assert.equal(adminExcelRes.status, 200);
    const adminExcelBuf = Buffer.from(await adminExcelRes.arrayBuffer());
    assert.equal(adminExcelBuf[0], 0x50);
    assert.equal(adminExcelBuf[1], 0x4b);

    // 6c. Scan table 6 again for Online QR flow -> gets fresh scanToken
    const scan2 = await fetch(`${baseUrl}/api/public/restaurants/brew-haven/tables/6/scan`);
    assert.equal(scan2.status, 200);
    const scan2Json = (await scan2.json()) as { scanToken: string };
    assert.ok(scan2Json.scanToken);

    // Razorpay UPI order creation returns DEMO payload + upiUri when keys are unset
    const rzpRes = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/tables/6/razorpay-order`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-scan-token': scan2Json.scanToken,
        },
        body: JSON.stringify({ items: [{ menuItemId, quantity: 1 }] }),
      },
    );
    assert.equal(rzpRes.status, 200);
    const rzpJson = (await rzpRes.json()) as {
      mode: string;
      razorpayOrderId: string;
      upiQrDataUrl: string | null;
      upiUri: string | null;
    };
    assert.equal(rzpJson.mode, 'DEMO');
    assert.ok(rzpJson.razorpayOrderId.startsWith('order_demo_'));
    assert.ok(rzpJson.upiQrDataUrl?.startsWith('data:image/png;base64,'));

    // 6d. Online QR order stays PENDING verification until owner confirms receipt in their app
    const onlineOrderRes = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/tables/6/orders`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-scan-token': scan2Json.scanToken,
        },
        body: JSON.stringify({
          customerName: 'UPI Guest',
          customerMobile: '9998887776',
          adultsCount: 1,
          childrenCount: 0,
          paymentSource: 'ONLINE',
          upiApp: 'GPay',
          items: [{ menuItemId, quantity: 1 }],
        }),
      },
    );
    assert.equal(onlineOrderRes.status, 201);
    const onlineJson = (await onlineOrderRes.json()) as {
      sessionToken: string;
      order: {
        id: string;
        invoiceNumber: string;
        paymentStatus: string;
        paymentMethodDetail: string | null;
      };
      table: { status: string };
    };
    assert.match(onlineJson.order.invoiceNumber, /^[A-Z]{4,5}[0-9]{5,6}$/);
    assert.equal(onlineJson.order.invoiceNumber.length, 10);
    assert.equal(onlineJson.order.paymentStatus, 'PENDING');
    assert.equal(onlineJson.order.paymentMethodDetail, 'UPI QR (GPay)');
    assert.equal(onlineJson.table.status, 'RESERVED');

    // Customer cannot view paid receipt before owner confirms payment
    const unverifiedReceiptRes = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/orders/${onlineJson.order.id}/receipt`,
      { headers: { 'x-table-session': onlineJson.sessionToken } },
    );
    assert.equal(unverifiedReceiptRes.status, 400);

    // Owner confirms QR payment received (without completing/freeing table yet)
    const confirmQrRes = await fetch(
      `${baseUrl}/api/owner/orders/${onlineJson.order.id}/payment`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({ paymentStatus: 'PAID', completeAndFreeTable: false }),
      },
    );
    assert.equal(confirmQrRes.status, 200);
    const confirmQrJson = (await confirmQrRes.json()) as {
      order: { paymentStatus: string; orderStatus: string };
    };
    assert.equal(confirmQrJson.order.paymentStatus, 'PAID');
    assert.equal(confirmQrJson.order.orderStatus, 'NEW');

    // Now customer can access paid receipt
    const verifiedReceiptRes = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/orders/${onlineJson.order.id}/receipt`,
      { headers: { 'x-table-session': onlineJson.sessionToken } },
    );
    assert.equal(verifiedReceiptRes.status, 200);

    // 6d2. Owner sets READY ("Order is being served"), customer submits 5-star feedback, session closes, & ratings appear in Owner/Admin APIs
    const readyRes = await fetch(
      `${baseUrl}/api/owner/orders/${onlineJson.order.id}/status`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`,
        },
        body: JSON.stringify({ orderStatus: 'READY' }),
      },
    );
    assert.equal(readyRes.status, 200);

    const feedbackRes = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/orders/${onlineJson.order.id}/feedback`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-table-session': onlineJson.sessionToken,
        },
        body: JSON.stringify({ rating: 5, comment: 'Great coffee and service!' }),
      },
    );
    assert.equal(feedbackRes.status, 200);
    const feedbackJson = (await feedbackRes.json()) as {
      closed: boolean;
      closeAfterSeconds: number;
      order: { feedbackRating: number; feedbackSubmittedAt: string | null };
    };
    assert.equal(feedbackJson.closed, false);
    assert.equal(feedbackJson.closeAfterSeconds, 60);
    assert.equal(feedbackJson.order.feedbackRating, 5);
    assert.ok(feedbackJson.order.feedbackSubmittedAt);

    // Still active during 1-minute Thank-You window
    const duringThankYou = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/tables/6/scan`,
      { headers: { 'x-table-session': onlineJson.sessionToken } },
    );
    const duringThankYouJson = (await duringThankYou.json()) as { state: string };
    assert.equal(duringThankYouJson.state, 'ACTIVE_SESSION');

    // Closing after the 1-minute Thank-You countdown switches /scan to CLOSED
    const closeAfterThankYou = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/orders/${onlineJson.order.id}/feedback/close`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-table-session': onlineJson.sessionToken,
        },
        body: JSON.stringify({}),
      },
    );
    assert.equal(closeAfterThankYou.status, 200);

    const scanAfterFeedback = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/tables/6/scan`,
      { headers: { 'x-table-session': onlineJson.sessionToken } },
    );
    const scanAfterJson = (await scanAfterFeedback.json()) as {
      state: string;
      reason: string;
    };
    assert.equal(scanAfterJson.state, 'CLOSED');
    assert.equal(scanAfterJson.reason, 'FEEDBACK_SUBMITTED');

    const ownerFeedbackRes = await fetch(`${baseUrl}/api/owner/feedback`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(ownerFeedbackRes.status, 200);
    const ownerFeedbackJson = (await ownerFeedbackRes.json()) as {
      averageRating: number;
      totalResponses: number;
    };
    assert.ok(ownerFeedbackJson.totalResponses >= 1);
    assert.equal(ownerFeedbackJson.averageRating, 5);

    const adminListRes = await fetch(`${baseUrl}/api/admin/restaurants`, {
      headers: {
        'x-super-admin-key': process.env.SUPER_ADMIN_KEY || 'super-admin-dev-key',
      },
    });
    assert.equal(adminListRes.status, 200);
    const adminListJson = (await adminListRes.json()) as {
      restaurants: Array<{ restaurantCode: string; averageRating: number | null; feedbackCount: number }>;
    };
    const brewInAdmin = adminListJson.restaurants.find(
      (r) => r.restaurantCode === 'RST-1001',
    );
    assert.equal(brewInAdmin?.averageRating, 5);
    assert.ok((brewInAdmin?.feedbackCount ?? 0) >= 1);

    // Free Table 6 before customer re-scan while keeping UPI Guest's feedback order in DB
    await prisma.diningTable.updateMany({
      where: { activeOrderId: onlineJson.order.id },
      data: { status: 'AVAILABLE', activeOrderId: null, activeSessionToken: null },
    });

    // Public scan returns all restaurant feedback with ONLY customer name, rating, and description (no mobile/amount)
    const publicFeedbackScan = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/tables/6/scan`,
    );
    assert.equal(publicFeedbackScan.status, 200);
    const publicFeedbackJson = (await publicFeedbackScan.json()) as {
      state: string;
      feedbacks?: Array<Record<string, unknown>>;
    };
    assert.equal(publicFeedbackJson.state, 'AVAILABLE');
    assert.ok(Array.isArray(publicFeedbackJson.feedbacks));
    assert.ok(publicFeedbackJson.feedbacks!.length >= 1);
    const latestPublicFb = publicFeedbackJson.feedbacks![0];
    assert.equal(latestPublicFb.customerName, 'UPI Guest');
    assert.equal(latestPublicFb.rating, 5);
    assert.ok('comment' in latestPublicFb);
    assert.equal(latestPublicFb.customerMobile, undefined);
    assert.equal(latestPublicFb.totalAmount, undefined);

    // Clean up extra online test order
    await prisma.orderItem.deleteMany({ where: { orderId: onlineJson.order.id } });
    await prisma.order.deleteMany({ where: { id: onlineJson.order.id } });

    // 6d3. 30m Geofence security check blocks outside orders and allows inside orders
    const setLocRes = await fetch(`${baseUrl}/api/owner/location-settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        latitude: 28.6139,
        longitude: 77.209,
        geofenceRadiusMeters: 30,
      }),
    });
    assert.equal(setLocRes.status, 200);

    const scanGeo = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/tables/6/scan`,
    );
    const scanGeoJson = (await scanGeo.json()) as { scanToken: string };

    // Missing location -> 403 LOCATION_REQUIRED
    const noLocOrder = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/tables/6/orders`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-scan-token': scanGeoJson.scanToken,
        },
        body: JSON.stringify({
          customerName: 'Far Guest',
          customerMobile: '9998887776',
          adultsCount: 1,
          childrenCount: 0,
          paymentSource: 'CASH',
          items: [{ menuItemId, quantity: 1 }],
        }),
      },
    );
    assert.equal(noLocOrder.status, 403);

    // ~200m away -> 403 OUT_OF_RANGE
    const farOrder = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/tables/6/orders`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-scan-token': scanGeoJson.scanToken,
        },
        body: JSON.stringify({
          customerName: 'Far Guest',
          customerMobile: '9998887776',
          adultsCount: 1,
          childrenCount: 0,
          paymentSource: 'CASH',
          customerLat: 28.6159,
          customerLng: 77.209,
          items: [{ menuItemId, quantity: 1 }],
        }),
      },
    );
    assert.equal(farOrder.status, 403);

    // Clear location lock after test
    await fetch(`${baseUrl}/api/owner/location-settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        latitude: null,
        longitude: null,
        geofenceRadiusMeters: 30,
      }),
    });

    // 6e. Owner can update UPI ID & custom UPI QR details
    const bankRes = await fetch(`${baseUrl}/api/owner/payout-settings`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        ownerUpiId: 'brewhaven@okaxis',
      }),
    });
    assert.equal(bankRes.status, 200);
    const bankJson = (await bankRes.json()) as {
      restaurant: { ownerUpiId: string };
    };
    assert.equal(bankJson.restaurant.ownerUpiId, 'brewhaven@okaxis');

    // 6f. Admin can create, inspect dashboard analytics, and delete a test restaurant
    const adminCreateRes = await fetch(`${baseUrl}/api/admin/restaurants`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-super-admin-key': process.env.SUPER_ADMIN_KEY || 'super-admin-dev-key',
      },
      body: JSON.stringify({
        name: 'Temp Delete Cafe',
        slug: 'temp-delete-cafe',
        tableCount: 2,
        ownerName: 'Temp Owner',
        ownerEmail: 'temp@delete.cafe',
        ownerPassword: 'password123',
      }),
    });
    assert.equal(adminCreateRes.status, 201);
    const createdTemp = (await adminCreateRes.json()) as {
      restaurant: { id: string };
    };

    const adminDashRes = await fetch(
      `${baseUrl}/api/admin/restaurants/${createdTemp.restaurant.id}/analytics?period=daily`,
      {
        headers: {
          'x-super-admin-key':
            process.env.SUPER_ADMIN_KEY || 'super-admin-dev-key',
        },
      },
    );
    assert.equal(adminDashRes.status, 200);
    const adminDashJson = (await adminDashRes.json()) as {
      summary: { topItems: unknown[]; averageOrderValue: number };
    };
    assert.ok(Array.isArray(adminDashJson.summary.topItems));

    const adminDelRes = await fetch(
      `${baseUrl}/api/admin/restaurants/${createdTemp.restaurant.id}`,
      {
        method: 'DELETE',
        headers: {
          'x-super-admin-key':
            process.env.SUPER_ADMIN_KEY || 'super-admin-dev-key',
        },
      },
    );
    assert.equal(adminDelRes.status, 200);

    // 6g. Admin can pause and resume a restaurant without losing data
    const adminSecret = process.env.SUPER_ADMIN_KEY || 'super-admin-dev-key';
    const pauseRes = await fetch(
      `${baseUrl}/api/admin/restaurants/${brewRestaurantId}/pause`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-super-admin-key': adminSecret,
        },
        body: JSON.stringify({ isPaused: true }),
      },
    );
    assert.equal(pauseRes.status, 200);
    const pausedScan = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/tables/6/scan`,
    );
    assert.equal(pausedScan.status, 200);
    const pausedScanJson = (await pausedScan.json()) as { state: string };
    assert.equal(pausedScanJson.state, 'PAUSED');

    const pausedOwnerLogin = await fetch(`${baseUrl}/api/owner/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        restaurantCode: 'RST-1001',
        email: 'owner@brewhaven.cafe',
        password: 'password123',
      }),
    });
    assert.equal(pausedOwnerLogin.status, 403);

    const resumeRes = await fetch(
      `${baseUrl}/api/admin/restaurants/${brewRestaurantId}/pause`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-super-admin-key': adminSecret,
        },
        body: JSON.stringify({ isPaused: false }),
      },
    );
    assert.equal(resumeRes.status, 200);

    // 7. New customer scanning Table 6 sees AVAILABLE again
    const freshScan = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/tables/6/scan`,
    );
    const freshJson = (await freshScan.json()) as { state: string };
    assert.equal(freshJson.state, 'AVAILABLE');

    // 8. Date filter works on orders and analytics endpoints
    const emptyDayRes = await fetch(
      `${baseUrl}/api/owner/orders?date=2020-01-01`,
      { headers: { Authorization: `Bearer ${ownerToken}` } },
    );
    assert.equal(emptyDayRes.status, 200);
    const emptyDayJson = (await emptyDayRes.json()) as { orders: unknown[] };
    assert.equal(emptyDayJson.orders.length, 0);

    const emptyAnalyticsRes = await fetch(
      `${baseUrl}/api/owner/analytics?period=daily&from=2020-01-01&to=2020-01-02`,
      { headers: { Authorization: `Bearer ${ownerToken}` } },
    );
    assert.equal(emptyAnalyticsRes.status, 200);
    const emptyAnalyticsJson = (await emptyAnalyticsRes.json()) as {
      totalOrders: number;
    };
    assert.equal(emptyAnalyticsJson.totalOrders, 0);

    // 9. Printable paper QR sheet returns SVG QR HTML for table 1
    const printRes = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/print-qrs?table=1&webBase=http://192.168.1.50:3000`,
    );
    assert.equal(printRes.status, 200);
    const printHtml = await printRes.text();
    assert.ok(printHtml.includes('Table #1'));
    assert.ok(printHtml.includes('<svg'));
    assert.ok(printHtml.includes('http://192.168.1.50:3000/r/brew-haven/t/1'));

    // 10. Scan cart activity permanently unlocks 5m idle limit & owner can update restaurant DP
    const freshJsonWithToken = freshJson as unknown as {
      state: string;
      scanToken: string;
      hasCartActivity?: boolean;
    };
    assert.equal(freshJsonWithToken.hasCartActivity, false);

    const cartUnlockRes = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/tables/6/scan/activity`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-scan-token': freshJsonWithToken.scanToken,
        },
        body: JSON.stringify({
          scanToken: freshJsonWithToken.scanToken,
          hasCartActivity: true,
        }),
      },
    );
    assert.equal(cartUnlockRes.status, 200);
    const cartUnlockJson = (await cartUnlockRes.json()) as {
      hasCartActivity: boolean;
      scanExpiresAt: string;
    };
    assert.equal(cartUnlockJson.hasCartActivity, true);
    assert.ok(
      new Date(cartUnlockJson.scanExpiresAt).getTime() - Date.now() >
        60 * 60 * 1000,
    );

    const brandingRes = await fetch(`${baseUrl}/api/owner/branding`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        logoImageUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      }),
    });
    assert.equal(brandingRes.status, 200);
    const brandingJson = (await brandingRes.json()) as {
      restaurant: { logoImageUrl: string | null };
    };
    assert.ok(brandingJson.restaurant.logoImageUrl?.startsWith('data:image/png'));

    await fetch(`${baseUrl}/api/owner/branding`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ logoImageUrl: null }),
    });

    // 11. UPI order keeps `@` unencoded in `pa` and embeds exact order `am`
    const personalRzp = await fetch(
      `${baseUrl}/api/public/restaurants/brew-haven/tables/6/razorpay-order`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-scan-token': freshJsonWithToken.scanToken,
        },
        body: JSON.stringify({ items: [{ menuItemId, quantity: 1 }] }),
      },
    );
    assert.equal(personalRzp.status, 200);
    const personalRzpJson = (await personalRzp.json()) as {
      totalAmount: number;
      upiUri: string | null;
      ownerUpiId: string | null;
    };
    assert.equal(personalRzpJson.ownerUpiId, 'brewhaven@okaxis');
    assert.ok(personalRzpJson.upiUri?.includes('pa=brewhaven@okaxis'));
    assert.ok(
      personalRzpJson.upiUri?.includes(
        `am=${personalRzpJson.totalAmount.toFixed(2)}`,
      ),
    );
  });
});
