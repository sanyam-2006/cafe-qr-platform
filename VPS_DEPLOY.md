# Ubuntu Linux VPS Deployment Guide (24/7 Commercial Hosting)

This runs **PostgreSQL + API (`cafe-qr-api`) + Website (`cafe-qr-web`) + Automatic HTTPS (Caddy)** together on **one Ubuntu 22.04/24.04 VPS**, with automatic restart if the server reboots.

---

## 1. Choose Your Ubuntu Server
- **Paid (Recommended once clients pay):** Any **2 GB RAM Ubuntu 22.04 / 24.04** VPS in **Mumbai / Bengaluru / Singapore** (Hostinger ~₹400–₹500/mo, DigitalOcean $6/mo, AWS Lightsail $5–$7/mo).
- **Free Trials:** AWS Lightsail (3-month free trial on select bundles) or AWS EC2 Free Tier / new-account credits on DigitalOcean.
- Open firewall ports **`22` (SSH)**, **`80` (HTTP)**, and **`443` (HTTPS)** in your VPS dashboard.

---

## 2. Clone & Configure on Ubuntu
SSH into your Ubuntu server from Windows PowerShell (`ssh root@YOUR_VPS_IP`), then run:

```bash
git clone https://github.com/sanyam-2006/cafe-qr-platform.git
cd cafe-qr-platform
cp .env.vps.example .env.vps
nano .env.vps
```

Inside `.env.vps`:
- **If testing on raw IP first:**
  ```env
  SITE_ADDRESS=:80
  NEXT_PUBLIC_API_URL=http://YOUR_VPS_IP
  ```
- **Once your domain DNS `A` record points to `YOUR_VPS_IP` (recommended for real cafés):**
  ```env
  SITE_ADDRESS=order.yourbrand.in
  NEXT_PUBLIC_API_URL=https://order.yourbrand.in
  ```
- Set strong random passwords for `POSTGRES_PASSWORD`, `JWT_SECRET`, and `SUPER_ADMIN_KEY`.

---

## 3. Launch Everything 24×7 (1 Command)
```bash
bash scripts/vps-setup.sh
```
This automatically:
1. Adds a **2 GB swap file** if the VPS has <3 GB RAM (protects 1 GB free-tier VMs during builds).
2. Installs Docker & Docker Compose.
3. Builds and starts `postgres`, `api`, `web`, and `caddy` with `restart: unless-stopped`.

Open **`https://order.yourbrand.in/super-admin`** (or `http://YOUR_VPS_IP/super-admin`) and paste your `SUPER_ADMIN_KEY`!

---

## 4. Connect Mobile APKs & Desktop App to Your VPS
Update the API & Web URL to `https://order.yourbrand.in` (same URL for both `API` and `WEB`, since Caddy routes `/api/*` and `/socket.io/*` to the backend automatically!) in:
- `apps/mobile/eas.json` (`EXPO_PUBLIC_API_URL` & `EXPO_PUBLIC_WEB_URL`)
- `apps/admin-mobile/eas.json` (`EXPO_PUBLIC_API_URL` & `EXPO_PUBLIC_WEB_URL`)
- `apps/desktop/.env.production` (`VITE_API_URL` & `VITE_WEB_URL`)

---

## 5. Daily Database Backup (Optional Cron)
Test a backup anytime:
```bash
bash scripts/backup-db.sh
```
Schedule daily at 3:00 AM (`crontab -e`):
```cron
0 3 * * * cd /root/cafe-qr-platform && bash scripts/backup-db.sh >> /var/log/cafeqr-backup.log 2>&1
```
