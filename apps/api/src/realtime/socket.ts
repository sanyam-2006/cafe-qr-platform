import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import {
  SOCKET_EVENTS,
  type CustomerStreakDTO,
  type DiningTableDTO,
  type OrderDTO,
} from '@cafe-qr/shared';
import { prisma } from '../lib/prisma';

let io: SocketIOServer | null = null;

export function restaurantRoom(restaurantId: string): string {
  return `restaurant:${restaurantId}`;
}

export function tableRoom(restaurantId: string, tableNumber: number): string {
  return `table:${restaurantId}:${tableNumber}`;
}

export function initRealtime(httpServer: HttpServer): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    },
  });

  io.on('connection', (socket) => {
    socket.on(SOCKET_EVENTS.JOIN_RESTAURANT, (restaurantId: string) => {
      if (typeof restaurantId === 'string' && restaurantId.length > 0) {
        socket.join(restaurantRoom(restaurantId));
      }
    });

    socket.on(
      SOCKET_EVENTS.JOIN_TABLE,
      (payload: { restaurantId?: string; tableNumber?: number }) => {
        if (payload?.restaurantId && typeof payload.tableNumber === 'number') {
          socket.join(tableRoom(payload.restaurantId, payload.tableNumber));
        }
      },
    );
  });

  return io;
}

export function emitOrderCreated(order: OrderDTO): void {
  if (!io) return;
  io.to(restaurantRoom(order.restaurantId)).emit(
    SOCKET_EVENTS.ORDER_CREATED,
    order,
  );
  io.to(tableRoom(order.restaurantId, order.tableNumber)).emit(
    SOCKET_EVENTS.ORDER_CREATED,
    order,
  );
  void dispatchMobilePushNotifications(order);
}

export function emitOrderUpdated(order: OrderDTO): void {
  if (!io) return;
  io.to(restaurantRoom(order.restaurantId)).emit(
    SOCKET_EVENTS.ORDER_UPDATED,
    order,
  );
  io.to(tableRoom(order.restaurantId, order.tableNumber)).emit(
    SOCKET_EVENTS.ORDER_UPDATED,
    order,
  );
}

export function emitTableUpdated(table: DiningTableDTO): void {
  if (!io) return;
  io.to(restaurantRoom(table.restaurantId)).emit(
    SOCKET_EVENTS.TABLE_UPDATED,
    table,
  );
  io.to(tableRoom(table.restaurantId, table.tableNumber)).emit(
    SOCKET_EVENTS.TABLE_UPDATED,
    table,
  );
}

export function emitMenuUpdated(restaurantId: string): void {
  if (!io) return;
  io.to(restaurantRoom(restaurantId)).emit(SOCKET_EVENTS.MENU_UPDATED, {
    restaurantId,
  });
}

export function emitStreaksUpdated(
  restaurantId: string,
  streaks: CustomerStreakDTO[],
): void {
  if (!io) return;
  io.to(restaurantRoom(restaurantId)).emit(
    SOCKET_EVENTS.STREAK_UPDATED,
    streaks,
  );
}

export function emitRestaurantStatusUpdated(
  restaurantId: string,
  isPaused: boolean,
): void {
  if (!io) return;
  io.to(restaurantRoom(restaurantId)).emit(
    SOCKET_EVENTS.RESTAURANT_STATUS_UPDATED,
    { restaurantId, isPaused },
  );
}

async function dispatchMobilePushNotifications(order: OrderDTO): Promise<void> {
  try {
    const devices = await prisma.pushDevice.findMany({
      where: {
        restaurantId: order.restaurantId,
        platform: 'MOBILE',
      },
    });
    const expoTokens = devices
      .map((d) => d.token)
      .filter((t) => t.startsWith('ExponentPushToken['));
    if (expoTokens.length === 0) return;

    const paymentTag =
      order.paymentSource === 'CASH' ? 'CASH (Collect)' : 'ONLINE (Paid)';
    const messages = expoTokens.map((to) => ({
      to,
      sound: 'default',
      title: `New Order — Table #${order.tableNumber}`,
      body: `${order.customerName} (${order.adultsCount}A, ${order.childrenCount}C) • ${paymentTag} • ₹${order.totalAmount}`,
      data: { orderId: order.id, tableNumber: order.tableNumber },
    }));

    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(messages),
    });
  } catch {
    // Push delivery failure must not block real-time Socket.IO order flow
  }
}
