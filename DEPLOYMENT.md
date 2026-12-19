# 24/7 Cloud Deployment Guide (Real Restaurants)

Running inside VS Code only works while your Windows PC stays awake on local Wi-Fi.
This guide puts your database, API, customer website, and owner/admin apps online **24/7** over **HTTPS** so customers can scan QRs on 4G/5G even when your laptop is turned off.

---

## Step 1 — Push Latest Code to GitHub
```powershell
git push origin main
```

---

## Step 2 — Deploy PostgreSQL + API + Web 24/7 on Render
The repository includes a ready-to-use `render.yaml` Blueprint:

1. Sign in at **https://render.com** (connect your GitHub account `sanyam-2006`).
2. Click **New +** → **Blueprint** → select `cafe-qr-platform`.
3. Render automatically creates:
   - **`cafe-qr-db`** — Managed PostgreSQL database (cloud persistent storage)
   - **`cafe-qr-api`** — Express + Socket.IO API (`https://cafe-qr-api.onrender.com`)
   - **`cafe-qr-web`** — Customer QR Website + Super Admin (`https://cafe-qr-web.onrender.com`)
4. Once deployed:
   - Open **`cafe-qr-api` → Environment** in Render and copy your auto-generated **`SUPER_ADMIN_KEY`** (you will use this to log into Web Super Admin & Admin Mobile).
   - Visit **`https://cafe-qr-web.onrender.com/super-admin`** (paste your `SUPER_ADMIN_KEY`), create your restaurant, and download/print Table QRs.

> **Important for Live Cafés:** Render's `free` plan sleeps after 15 minutes of inactivity (~30s wake delay on first QR scan) and expires free Postgres databases after 30 days. Before onboarding real paying cafés, switch `cafe-qr-api`, `cafe-qr-web`, and `cafe-qr-db` in Render from `free` to **Starter ($7/mo)** so they stay awake 24/7 with zero delay.

---

## Step 3 — Build Standalone Android APKs (Owner & Admin Apps)
No Expo Go or VS Code needed after building APKs:

1. Create a free Expo account at **https://expo.dev**.
2. If your Render URLs differ from `https://cafe-qr-api.onrender.com` or `https://cafe-qr-web.onrender.com`, update them in:
   - `apps/mobile/eas.json`
   - `apps/admin-mobile/eas.json`
3. Log in once:
   ```powershell
   npx eas login
   ```
4. Build the **Owner Mobile APK**:
   ```powershell
   cd apps/mobile
   npx eas build --platform android --profile preview
   ```
5. Build the **Admin Mobile APK**:
   ```powershell
   cd apps/admin-mobile
   npx eas build --platform android --profile preview
   ```
6. Open the download link printed by EAS on your Android phones and install the `.apk` files.

---

## Step 4 — Build Owner Desktop App Against Cloud API
1. Copy `apps/desktop/.env.production.example` to `apps/desktop/.env.production` and set your live `VITE_API_URL` and `VITE_WEB_URL`.
2. Build and launch the Desktop app:
   ```powershell
   npm run build:desktop
   npm run start --workspace=@cafe-qr/desktop
   ```

---

## Step 5 — Verify 24/7 Independence
1. Close VS Code completely.
2. Disconnect your phone from Wi-Fi so it uses mobile data (4G/5G).
3. Scan a printed Table QR or visit `https://cafe-qr-web.onrender.com/r/<your-slug>/t/1` and place a Cash or QR order — your Owner Android APK receives the real-time order notification immediately.
