# MoRe Ubuntu Server & CI/CD Setup Guide

This guide walks through setting up an unused **Ubuntu PC** as the production server for **MoRe** with automatic **CI/CD** via GitHub Actions and free HTTPS via **Cloudflare Tunnel** (no router port-forwarding required).

> **Why HTTPS is required:**
> 1. Mobile and iPad browsers block `getUserMedia` (camera access for MediaPipe pose tracking) on non-localhost HTTP.
> 2. MoRe's production session cookies set the `Secure` attribute, and POST mutations validate the `Origin` header against `AUTH_ORIGIN`.

---

## Files Prepared in This Repository

- [`.github/workflows/ci-cd.yml`](../.github/workflows/ci-cd.yml) — GitHub Actions workflow:
  - **`ci` job** (runs on GitHub cloud `ubuntu-latest` for every push & PR to `main`): runs `npm ci`, Prisma client generation, `next typegen`, `tsc --noEmit`, ESLint, 6 pose/audio unit test suites (2,018 assertions), and `npm run build`.
  - **`deploy` job** (runs on your Ubuntu self-hosted runner labeled `more-ubuntu`): runs **only** on `push` to `main` (or manual `workflow_dispatch`), **only** after `ci` passes, and **only** when GitHub repository variable `ENABLE_UBUNTU_DEPLOY=true` is enabled.
- [`scripts/deploy-ubuntu.sh`](../scripts/deploy-ubuntu.sh) — Idempotent deploy script (ensures PostgreSQL `db` is healthy, runs `npm ci`, Prisma generate/migrate/seed, MediaPipe model provisioning if missing, `npm run build`, PM2 reload, and HTTP 200 readiness check).
- [`ecosystem.config.cjs`](../ecosystem.config.cjs) — PM2 production config binding Next.js to `127.0.0.1:3000` with `MORE_DEMO_MODE=0`.
- [`scripts/backup-db.sh`](../scripts/backup-db.sh) — Daily compressed PostgreSQL backup script with 14-day rotation (`~/more-backups`).

---

## Step 1: Install Base Tools on Ubuntu (One-Time)

Recommended OS: **Ubuntu Server 24.04 LTS** (or Ubuntu Desktop 24.04 LTS). Connect via Ethernet if possible and enable *"Restore on AC Power Loss"* in BIOS.

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git curl ca-certificates gnupg

# 1. Install Node.js 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v   # verify v22.x

# 2. Install PM2 globally
sudo npm install -g pm2

# 3. Install Docker Engine + Compose plugin
sudo apt install -y docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
```

> **Log out and log back in** (or run `newgrp docker`) so your user can run `docker compose` without `sudo`.

---

## Step 2: Clone MoRe and Configure Server `.env`

Create `/srv/more` owned by your Ubuntu user (matches the default `UBUNTU_APP_DIR=/srv/more` in `.github/workflows/ci-cd.yml`):

```bash
sudo mkdir -p /srv/more
sudo chown "$USER:$USER" /srv/more
git clone https://github.com/Krittheekachon/MoRe.git /srv/more
cd /srv/more
cp .env.example .env
chmod 600 .env
```

Generate **3 independent 64-character hex keys** (run 3 times and paste each into its own field):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Edit `/srv/more/.env`:

```dotenv
POSTGRES_USER=more_prod
POSTGRES_PASSWORD=CHOOSE_A_STRONG_PASSWORD_WITHOUT_DOLLAR_SIGN
POSTGRES_DB=more
POSTGRES_PORT=5434

DATABASE_URL="postgresql://more_prod:CHOOSE_A_STRONG_PASSWORD_WITHOUT_DOLLAR_SIGN@localhost:5434/more?schema=public"

AUTH_SESSION_SECRET=<FIRST_64_HEX_KEY>
NATIONAL_ID_LOOKUP_KEY=<SECOND_64_HEX_KEY>
NATIONAL_ID_ENCRYPTION_KEY=<THIRD_64_HEX_KEY>

# Set to your exact public HTTPS URL from Step 4 (no trailing slash):
AUTH_ORIGIN=https://more.yourdomain.com

MORE_DEMO_MODE=0
DEMO_PORT=3001
```

> **Security rules:**
> - Never commit `.env` or share keys.
> - Never change `NATIONAL_ID_LOOKUP_KEY` or `NATIONAL_ID_ENCRYPTION_KEY` once real patient accounts exist.

---

## Step 3: Run the First Deploy & Create a Doctor Account

```bash
cd /srv/more
bash scripts/deploy-ubuntu.sh
```

Enable PM2 to auto-start MoRe whenever the Ubuntu PC reboots:

```bash
pm2 startup
# Copy and run the exact `sudo env PATH=...` command that PM2 prints, then:
pm2 save
```

Create your first real doctor/therapist account (interactive, never logs password):

```bash
cd /srv/more
node scripts/create-doctor.mjs
```

---

## Step 4: Expose MoRe Over Real HTTPS (Cloudflare Tunnel)

Install `cloudflared` on Ubuntu:

```bash
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
echo "deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main" | sudo tee /etc/apt/sources.list.d/cloudflared.list
sudo apt update && sudo apt install -y cloudflared
```

### Option A: Permanent Domain (Recommended for Medical Team Testing)
1. Add your domain to a free **Cloudflare** account.
2. Open **Cloudflare Zero Trust → Networks → Tunnels → Create a tunnel → Cloudflared**.
3. Copy the install command Cloudflare provides:
   ```bash
   sudo cloudflared service install <YOUR_TUNNEL_TOKEN>
   ```
4. Under **Public Hostname**, map `more.yourdomain.com` → `HTTP` → `127.0.0.1:3000`.
5. Make sure `AUTH_ORIGIN=https://more.yourdomain.com` is set in `/srv/more/.env`, then reload PM2:
   ```bash
   pm2 reload more --update-env
   ```

### Option B: Quick Temporary HTTPS Test (No Domain Needed)
```bash
cloudflared tunnel --url http://127.0.0.1:3000
```
Update `AUTH_ORIGIN` in `/srv/more/.env` to the printed `https://....trycloudflare.com` URL and run `pm2 reload more --update-env`. *(Note: the temporary URL changes whenever `cloudflared` restarts.)*

---

## Step 5: Connect the Ubuntu PC to GitHub Actions (CD)

1. On GitHub, open your repository → **Settings → Actions → Runners → New self-hosted runner → Linux (x64)**.
2. Run the download commands GitHub displays inside a dedicated directory (e.g. `~/actions-runner`, **not** inside `/srv/more`).
3. When running `./config.sh`, add the custom label **`more-ubuntu`** (this matches `runs-on: [self-hosted, linux, more-ubuntu]` in `.github/workflows/ci-cd.yml`):
   ```bash
   ./config.sh --url https://github.com/Krittheekachon/MoRe --token <TOKEN_FROM_GITHUB> --labels more-ubuntu
   ```
4. Install the runner as a persistent background service:
   ```bash
   sudo ./svc.sh install
   sudo ./svc.sh start
   sudo ./svc.sh status
   ```
5. Enable automatic CD in GitHub:
   - Go to **Settings → Secrets and variables → Actions → Variables → New repository variable**:
     - Name: `ENABLE_UBUNTU_DEPLOY` · Value: `true`
     - *(Optional, only if you cloned somewhere other than `/srv/more`)* Name: `UBUNTU_APP_DIR` · Value: `/home/youruser/MoRe`

From now on, every push to `main` automatically runs CI on GitHub and — if all checks pass — deploys straight to your Ubuntu PC!

> **Keep the repository private** when using a self-hosted runner. The workflow already blocks `pull_request` events from running on `self-hosted`.

---

## Step 6: Schedule Daily PostgreSQL Backups

Add a daily 03:00 AM backup cron job on the Ubuntu server:

```bash
crontab -e
```

Add this line:

```cron
0 3 * * * /srv/more/scripts/backup-db.sh >> /home/$USER/more-backups/backup.log 2>&1
```

Test it once manually:

```bash
bash /srv/more/scripts/backup-db.sh
```

---

## Day-to-Day Operations & Troubleshooting

- **Check app status & logs:** `pm2 status` and `pm2 logs more --lines 100`
- **Check database container:** `cd /srv/more && docker compose ps`
- **Manual redeploy:** `cd /srv/more && bash scripts/deploy-ubuntu.sh --pull`
- **Force re-download MediaPipe models:** `cd /srv/more && bash scripts/deploy-ubuntu.sh --refresh-assets`
- **403 `"ไม่อนุญาตคำขอนี้"` on login:** Confirm `AUTH_ORIGIN` in `/srv/more/.env` matches the exact browser `https://...` URL (no trailing slash) and run `pm2 reload more --update-env`.
- **Rollback to a previous commit:**
  ```bash
  cd /srv/more
  git log --oneline -n 5
  git checkout <GOOD_COMMIT_HASH>
  bash scripts/deploy-ubuntu.sh
  ```
