import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPassword } from '../src/lib/auth';

const prisma = new PrismaClient();

async function seed() {
  const existing = await prisma.restaurant.findUnique({
    where: { restaurantCode: 'RST-1001' },
  });

  if (existing) {
    if (!existing.ownerUpiId) {
      await prisma.restaurant.update({
        where: { restaurantCode: 'RST-1001' },
        data: {
          ownerUpiId: 'brewhaven@okaxis',
          ownerBankName: 'HDFC Bank •••• 4821',
        },
      });
      await prisma.restaurant.updateMany({
        where: { restaurantCode: 'RST-1002', ownerUpiId: null },
        data: {
          ownerUpiId: 'spicegarden@okicici',
          ownerBankName: 'ICICI Bank •••• 7710',
        },
      });
    }
    console.log('Seed already present (RST-1001 found). Skipping.');
    return;
  }

  const now = new Date();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

  // Restaurant 1: Brew Haven Cafe (RST-1001)
  const brewHaven = await prisma.restaurant.create({
    data: {
      restaurantCode: 'RST-1001',
      slug: 'brew-haven',
      name: 'Brew Haven Café',
      tagline: 'Artisanal Coffee, Fresh Bakes & Table Ordering',
      primaryColor: '#7c2d12',
      accentColor: '#f59e0b',
      currencySymbol: '₹',
      logoText: 'BH',
      address: 'MG Road, Bengaluru',
      ownerUpiId: 'brewhaven@okaxis',
      ownerBankName: 'HDFC Bank •••• 4821',
    },
  });

  await prisma.ownerUser.create({
    data: {
      restaurantId: brewHaven.id,
      name: 'Aarav Mehta',
      email: 'owner@brewhaven.cafe',
      passwordHash: hashPassword('password123'),
    },
  });

  const brewTables = await Promise.all(
    [1, 2, 3, 4, 5, 6].map((num) =>
      prisma.diningTable.create({
        data: {
          restaurantId: brewHaven.id,
          tableNumber: num,
          label: `Table ${num}`,
          status: 'AVAILABLE',
        },
      }),
    ),
  );

  const [coffeeCat, bakesCat, bowlsCat] = await Promise.all([
    prisma.menuCategory.create({
      data: { restaurantId: brewHaven.id, name: 'Coffee & Brews', sortOrder: 1 },
    }),
    prisma.menuCategory.create({
      data: { restaurantId: brewHaven.id, name: 'Fresh Bakes', sortOrder: 2 },
    }),
    prisma.menuCategory.create({
      data: { restaurantId: brewHaven.id, name: 'All-Day Plates', sortOrder: 3 },
    }),
  ]);

  const [coldCoffee, cappuccino, croissant, truffleFries, paneerPanini] =
    await Promise.all([
      prisma.menuItem.create({
        data: {
          restaurantId: brewHaven.id,
          categoryId: coffeeCat.id,
          name: 'Hazelnut Cold Coffee',
          description: 'Double-shot espresso blended with roasted hazelnut and ice',
          price: 190,
          isVeg: true,
          inStock: true,
        },
      }),
      prisma.menuItem.create({
        data: {
          restaurantId: brewHaven.id,
          categoryId: coffeeCat.id,
          name: 'Classic Cappuccino',
          description: 'Velvety micro-foam over single-origin arabica espresso',
          price: 160,
          isVeg: true,
          inStock: true,
        },
      }),
      prisma.menuItem.create({
        data: {
          restaurantId: brewHaven.id,
          categoryId: bakesCat.id,
          name: 'Butter Croissant',
          description: 'Flaky French-butter croissant baked fresh every hour',
          price: 140,
          isVeg: true,
          inStock: true,
        },
      }),
      prisma.menuItem.create({
        data: {
          restaurantId: brewHaven.id,
          categoryId: bowlsCat.id,
          name: 'Peri-Peri Loaded Fries',
          description: 'Crispy skin-on fries tossed with house peri-peri dip',
          price: 210,
          isVeg: true,
          inStock: true,
        },
      }),
      prisma.menuItem.create({
        data: {
          restaurantId: brewHaven.id,
          categoryId: bowlsCat.id,
          name: 'Smoked Paneer Panini',
          description: 'Grilled sourdough panini with spiced paneer & pesto',
          price: 260,
          isVeg: true,
          inStock: true,
        },
      }),
    ]);

  // Seed historical completed orders across today, this month, and earlier this year
  const historicalSeeds = [
    {
      table: brewTables[1],
      customerName: 'Rahul Sharma',
      customerMobile: '9876543210',
      adultsCount: 2,
      childrenCount: 1,
      paymentSource: 'ONLINE',
      totalAmount: 540,
      createdAt: now,
      items: [
        { menuItemId: coldCoffee.id, name: coldCoffee.name, quantity: 2, unitPrice: 190 },
        { menuItemId: cappuccino.id, name: cappuccino.name, quantity: 1, unitPrice: 160 },
      ],
    },
    {
      table: brewTables[2],
      customerName: 'Priya Nair',
      customerMobile: '9822011223',
      adultsCount: 3,
      childrenCount: 0,
      paymentSource: 'CASH',
      totalAmount: 610,
      createdAt: daysAgo(1),
      items: [
        { menuItemId: truffleFries.id, name: truffleFries.name, quantity: 1, unitPrice: 210 },
        { menuItemId: croissant.id, name: croissant.name, quantity: 1, unitPrice: 140 },
        { menuItemId: paneerPanini.id, name: paneerPanini.name, quantity: 1, unitPrice: 260 },
      ],
    },
    {
      table: brewTables[3],
      customerName: 'Kabir Verma',
      customerMobile: '9811122233',
      adultsCount: 2,
      childrenCount: 0,
      paymentSource: 'ONLINE',
      totalAmount: 450,
      createdAt: daysAgo(12),
      items: [
        { menuItemId: coldCoffee.id, name: coldCoffee.name, quantity: 1, unitPrice: 190 },
        { menuItemId: paneerPanini.id, name: paneerPanini.name, quantity: 1, unitPrice: 260 },
      ],
    },
  ];

  for (const seedOrder of historicalSeeds) {
    await prisma.order.create({
      data: {
        restaurantId: brewHaven.id,
        tableId: seedOrder.table.id,
        tableNumber: seedOrder.table.tableNumber,
        sessionToken: `seed-${seedOrder.customerMobile}`,
        customerName: seedOrder.customerName,
        customerMobile: seedOrder.customerMobile,
        adultsCount: seedOrder.adultsCount,
        childrenCount: seedOrder.childrenCount,
        paymentSource: seedOrder.paymentSource,
        paymentStatus: 'PAID',
        orderStatus: 'COMPLETED',
        etaMinutes: 15,
        totalAmount: seedOrder.totalAmount,
        createdAt: seedOrder.createdAt,
        items: { create: seedOrder.items },
      },
    });
  }

  await prisma.customerStreak.createMany({
    data: [
      {
        restaurantId: brewHaven.id,
        customerMobile: '9876543210',
        displayName: 'Rahul S.',
        currentStreak: 7,
        bestStreak: 9,
        totalVisits: 14,
        lastVisitDate: now,
      },
      {
        restaurantId: brewHaven.id,
        customerMobile: '9822011223',
        displayName: 'Priya N.',
        currentStreak: 5,
        bestStreak: 5,
        totalVisits: 8,
        lastVisitDate: daysAgo(1),
      },
      {
        restaurantId: brewHaven.id,
        customerMobile: '9811122233',
        displayName: 'Kabir V.',
        currentStreak: 3,
        bestStreak: 6,
        totalVisits: 11,
        lastVisitDate: daysAgo(2),
      },
    ],
  });

  // Restaurant 2: Spice Garden Bistro (RST-1002)
  const spiceGarden = await prisma.restaurant.create({
    data: {
      restaurantCode: 'RST-1002',
      slug: 'spice-garden',
      name: 'Spice Garden Bistro',
      tagline: 'Wood-Fired Kitchen & Contemporary Indian Plates',
      primaryColor: '#064e3b',
      accentColor: '#eab308',
      currencySymbol: '₹',
      logoText: 'SG',
      address: 'Bandra West, Mumbai',
      ownerUpiId: 'spicegarden@okicici',
      ownerBankName: 'ICICI Bank •••• 7710',
    },
  });

  await prisma.ownerUser.create({
    data: {
      restaurantId: spiceGarden.id,
      name: 'Neha Kapoor',
      email: 'owner@spicegarden.cafe',
      passwordHash: hashPassword('password123'),
    },
  });

  await Promise.all(
    [1, 2, 3, 4].map((num) =>
      prisma.diningTable.create({
        data: {
          restaurantId: spiceGarden.id,
          tableNumber: num,
          label: `Table ${num}`,
          status: 'AVAILABLE',
        },
      }),
    ),
  );

  const bistroCat = await prisma.menuCategory.create({
    data: { restaurantId: spiceGarden.id, name: 'Wood-Fired & Bowls', sortOrder: 1 },
  });

  await prisma.menuItem.createMany({
    data: [
      {
        restaurantId: spiceGarden.id,
        categoryId: bistroCat.id,
        name: 'Tandoori Paneer Pizza',
        description: 'Charred crust, smoky tandoori paneer, pickled onions',
        price: 390,
        isVeg: true,
        inStock: true,
      },
      {
        restaurantId: spiceGarden.id,
        categoryId: bistroCat.id,
        name: 'Masala Lemonade Cooler',
        description: 'Sparkling nimbu pani with roasted cumin & mint',
        price: 130,
        isVeg: true,
        inStock: true,
      },
    ],
  });

  console.log('Seeded Brew Haven (RST-1001) & Spice Garden (RST-1002).');
}

seed()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
