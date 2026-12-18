# CafeQR — Multi-Tenant Café & Restaurant QR Platform

Each café/restaurant gets its own **fresh branded website** (for QR scanning with **no customer login**) and its own **Restaurant ID** for **both** the **Owner Desktop App** and **Owner Mobile App** with real-time order, payment-source, ETA, and Regular Customer Streak sync.

## Workspace Structure
- `packages/shared` — Shared TypeScript contracts, socket events, and formatters
- `apps/api` — Express + Prisma (SQLite/PostgreSQL-ready) + Socket.IO real-time backend
- `apps/web` — Next.js customer fresh websites (`/r/[slug]/t/[table]`) & Super Admin (`/super-admin`)
- `apps/desktop` — Electron Desktop Owner Application (OS notifications, sound chime, QR generator, Daily/Monthly/Yearly analytics)
- `apps/mobile` — React Native (Expo) Mobile Owner Application (Push + live Socket.IO notifications)

## Quick Start
1. Install dependencies from the root:
   ```bash
   npm install
   ```
2. Build shared types, push database schema, and seed demo cafés:
   ```bash
   npm run build:shared
   npm run prisma:generate --workspace=@cafe-qr/api
   npm run prisma:push --workspace=@cafe-qr/api
   npm run prisma:seed --workspace=@cafe-qr/api
   ```
3. Run the apps:
   - API: `npm run dev:api` (`http://localhost:4000`)
   - Customer Websites & Super Admin: `npm run dev:web` (`http://localhost:3000`)
   - Owner Desktop App: `npm run dev:desktop` (or build & launch Electron)
   - Owner Mobile App: `npm run dev:mobile` (Expo Go / Android / iOS)

## Seeded Demo Restaurants
- **Brew Haven Café** — Restaurant ID: `RST-1001`
  - Fresh Website (Table 1): `http://localhost:3000/r/brew-haven/t/1`
  - Owner Login: `owner@brewhaven.cafe` / `password123`
- **Spice Garden Bistro** — Restaurant ID: `RST-1002`
  - Fresh Website (Table 1): `http://localhost:3000/r/spice-garden/t/1`
  - Owner Login: `owner@spicegarden.cafe` / `password123`
