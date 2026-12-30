#!/usr/bin/env bash
set -euo pipefail

# Ubuntu 22.04 / 24.04 one-command bootstrap for Cafe QR Platform

if [ "$(id -u)" -ne 0 ]; then
  SUDO="sudo"
else
  SUDO=""
fi

# 1. Add 2 GB swap on small (1-2 GB RAM) VPS instances so Docker builds never run out of RAM
if [ ! -f /swapfile ] && [ "$(free -m | awk '/Mem:/ {print $2}')" -lt 3000 ]; then
  echo "Adding 2 GB swapfile for safe Next.js & Prisma builds..."
  $SUDO fallocate -l 2G /swapfile || $SUDO dd if=/dev/zero of=/swapfile bs=1M count=2048
  $SUDO chmod 600 /swapfile
  $SUDO mkswap /swapfile
  $SUDO swapon /swapfile
  echo '/swapfile none swap sw 0 0' | $SUDO tee -a /etc/fstab >/dev/null
fi

# 2. Install Docker & Docker Compose plugin if missing
if ! command -v docker >/dev/null 2>&1; then
  echo "Installing Docker..."
  $SUDO apt-get update
  $SUDO apt-get install -y ca-certificates curl
  curl -fsSL https://get.docker.com | $SUDO sh
fi

# 3. Ensure .env.vps exists
if [ ! -f .env.vps ]; then
  cp .env.vps.example .env.vps
  echo "Created .env.vps from .env.vps.example."
  echo "Edit .env.vps with your VPS IP/domain and secrets, then re-run this script."
  exit 1
fi

# 4. Build and launch PostgreSQL + API + Web + Caddy 24/7
$SUDO docker compose -f docker-compose.vps.yml --env-file .env.vps up -d --build
echo ""
echo "Cafe QR Platform is running 24/7!"
$SUDO docker compose -f docker-compose.vps.yml ps
