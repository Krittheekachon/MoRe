# MoRe Ubuntu Server & Docker CI/CD Setup Guide (GHCR)

This guide walks through deploying **MoRe** on an **Ubuntu PC** (including behind a university network / KKU VPN) using a modern containerized workflow: **Multi-stage Docker + GitHub Container Registry (GHCR) + GitHub Actions Self-Hosted Runner + Cloudflare Tunnel HTTPS**.

> For day-to-day operations, rollback, backup/restore, and troubleshooting after setup is live, see [`docs/operations-runbook.md`](operations-runbook.md).

> **Why HTTPS is mandatory for MoRe:**
> 1. Mobile, iPad, and desktop browsers block `getUserMedia` (camera access for MediaPipe pose tracking) on non-localhost HTTP (`http://<IP>:3000`).
> 2. Production session cookies set `Secure` (`src/lib/account-session.ts`), so browsers drop login/registration sessions over plain HTTP.
> 3. POST mutations validate the `Origin` header against `AUTH_ORIGIN` (`src/lib/account-http.ts`).

---

## Architecture Overview

```text
Developer Laptop (anywhere, no VPN needed)
  └─ git push origin main
       ▼
GitHub (Cloud)
  ├─ Job 1 (ci)             : tsc, eslint, 2,018 pose/audio unit tests, next build
  ├─ Job 2 (build-and-push) : build Docker images (runner + migrator) → push to GHCR
  │                           ghcr.io/<owner>/more:sha-<commit> & :latest
  │                           ghcr.io/<owner>/more:migrator-sha-<commit> & :migrator-latest
  └─ Job 3 (deploy)         : trigger self-hosted runner on Ubuntu (gated by ENABLE_UBUNTU_DEPLOY=true)
       ▲
       │ Outbound HTTPS (443) — works behind KKU VPN/firewall
Ubuntu Server (only needs Docker + Runner + HTTPS tunnel; no Node/PM2/git build!)
  ├─ Self-Hosted Runner     : syncs compose.prod.yml & scripts, logs into GHCR with GITHUB_TOKEN,
  │                           runs scripts/deploy-docker.sh
  ├─ Docker Compose Stack   :
  │   ├─ db (postgres:17)   : 127.0.0.1:5434, persistent volume `more_pgdata`
  │   ├─ migrate (one-shot) : runs `prisma migrate deploy` + `prisma/seed.mjs`
  │   └─ web (Next.js)      : 127.0.0.1:3000, non-root `nextjs`, MediaPipe assets baked in
  └─ Cloudflare Tunnel / Nginx : serves real HTTPS (https://...) → 127.0.0.1:3000
```

---

## Files Prepared in This Repository

- [`Dockerfile`](../Dockerfile) — Multi-stage production build (`deps` → `builder` → `migrator` & `runner`). Bakes SHA256-verified MediaPipe Full/Heavy models + WASM into `runner` and runs Next.js standalone as non-root user `nextjs`.
- [`.dockerignore`](../.dockerignore) — Excludes `.env`, `.git`, `node_modules`, `.next`, tests, and local artifacts from Docker build context.
- [`compose.prod.yml`](../compose.prod.yml) — Production Docker Compose stack (`db`, one-shot `migrate` under `ops` profile, and `web` bound to `127.0.0.1:3000`).
- [`.github/workflows/ci-cd.yml`](../.github/workflows/ci-cd.yml) — 4-stage pipeline: `changes` (`scripts/ci-detect-changes.sh`) → `ci` → selective `build-and-push` (GHCR, re-tags unchanged images without rebuilding) → `deploy` (self-hosted runner, gated by `ENABLE_UBUNTU_DEPLOY=true`).
- [`scripts/ci-detect-changes.sh`](../scripts/ci-detect-changes.sh) — Classifies changed paths so docs/text-only edits skip heavy CI/Docker builds/deploy and single-service edits only rebuild the affected container image.
- [`scripts/deploy-docker.sh`](../scripts/deploy-docker.sh) — Pulls immutable `IMAGE_TAG` images, waits for PostgreSQL `healthy`, runs an automatic pre-deploy DB backup (`scripts/backup-db.sh`), runs one-shot migrations + catalog seed, restarts `web` + `imu`, verifies HTTP 200, and records `.last-deployed-tag`.
- [`scripts/backup-db.sh`](../scripts/backup-db.sh) — Daily gzipped PostgreSQL backup (`pg_dump`) with 14-day retention (`~/more-backups`).
- *(Fallback)* [`scripts/deploy-ubuntu.sh`](../scripts/deploy-ubuntu.sh) and [`ecosystem.config.cjs`](../ecosystem.config.cjs) remain available if you ever need non-Docker PM2 deployment.

---

## Step 1: Test Locally on Your Laptop First (Local Staging)

Before touching the server, verify the production Docker build on your own machine:

```bash
# Build both migrator and web runner images locally
docker compose -f compose.prod.yml --profile ops build migrate web

# Or run the full deploy script against local builds (requires your local .env)
bash scripts/deploy-docker.sh --local-build
```

Verify `http://localhost:3000/` responds and stop the local staging `web` container when done (`docker compose -f compose.prod.yml stop web`).

---

## Step 2: Prepare the Ubuntu Server (One-Time via KKU VPN + SSH)

Recommended OS: **Ubuntu Server 24.04 LTS** or **Ubuntu Desktop 24.04 LTS**. Notice you do **not** need to install Node.js, PM2, or a GitHub Deploy Key on the Ubuntu server!

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl ca-certificates docker.io docker-compose-v2
sudo systemctl enable --now docker
sudo usermod -aG docker "$USER"
```

> **Log out and log back in** (or run `newgrp docker`) so your user can run `docker` without `sudo`.

---

## Step 3: Create `/srv/more` and Production `.env`

```bash
sudo mkdir -p /srv/more
sudo chown "$USER:$USER" /srv/more
cd /srv/more
```

Generate **3 independent 64-character hex keys** (using OpenSSL, no Node needed on the server):

```bash
openssl rand -hex 32
openssl rand -hex 32
openssl rand -hex 32
```

Create `/srv/more/.env` (`nano /srv/more/.env`) and restrict permissions (`chmod 600 /srv/more/.env`):

```dotenv
POSTGRES_USER=more_prod
POSTGRES_PASSWORD=CHOOSE_A_STRONG_PASSWORD_WITHOUT_DOLLAR_SIGN
POSTGRES_DB=more
POSTGRES_PORT=5434

# Host-side URL (for host tools). Inside Docker, compose.prod.yml automatically connects to db:5432.
# Only set DOCKER_DATABASE_URL explicitly if your password contains special characters that need URL-encoding.
DATABASE_URL="postgresql://more_prod:CHOOSE_A_STRONG_PASSWORD_WITHOUT_DOLLAR_SIGN@localhost:5434/more?schema=public"

AUTH_SESSION_SECRET=<FIRST_64_HEX_KEY>
NATIONAL_ID_LOOKUP_KEY=<SECOND_64_HEX_KEY>
NATIONAL_ID_ENCRYPTION_KEY=<THIRD_64_HEX_KEY>

# Set to your exact public HTTPS URL from Step 5 (no trailing slash):
AUTH_ORIGIN=https://more.yourdomain.com

# Optional: change if port 3000 is already used on the server
APP_PORT=3000
MORE_DEMO_MODE=0
```

> **Security rules:**
> - Never commit `.env` or share keys.
> - Never change `NATIONAL_ID_LOOKUP_KEY` or `NATIONAL_ID_ENCRYPTION_KEY` once real patient accounts exist.

---

## Step 4: Connect Ubuntu to GitHub Actions (Self-Hosted Runner)

1. On GitHub, open your repository → **Settings → Actions → Runners → New self-hosted runner → Linux (x64)**.
2. Run the download commands inside `~/actions-runner` (**outside** `/srv/more`).
3. Configure with the **`more-ubuntu`** label:
   ```bash
   ./config.sh --url https://github.com/Krittheekachon/MoRe --token <TOKEN_FROM_GITHUB> --labels more-ubuntu
   ```
4. Install and start as a persistent systemd service:
   ```bash
   sudo ./svc.sh install
   sudo ./svc.sh start
   sudo ./svc.sh status
   ```
5. Enable automatic Docker deployment in GitHub:
   - Go to **Settings → Secrets and variables → Actions → Variables → New repository variable**:
     - `ENABLE_UBUNTU_DEPLOY` = `true`
     - *(Optional, only if not using `/srv/more`)* `UBUNTU_APP_DIR` = `/home/youruser/more`
6. Protect `main` against accidental direct pushes (recommended):
   - Go to **Settings → Branches → Add branch protection rule** (or **Settings → Rules → Rulesets**):
     - Branch name pattern: `main`
     - Enable **Require a pull request before merging**
     - Enable **Require status checks to pass before merging** → select **`CI (Typecheck, Lint, Unit Tests, Build)`**
     - Keep **Allow force pushes** disabled

Now merge a PR into `main` (or trigger **Actions → CI/CD → Run workflow**). GitHub will detect changed files, rebuild only affected Docker images, push them to GHCR, back up PostgreSQL, and automatically deploy onto your Ubuntu server!

---

## Step 5: Expose Over Real HTTPS & Create First Doctor Account

### Install Cloudflare Tunnel (`cloudflared`)

```bash
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
echo "deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main" | sudo tee /etc/apt/sources.list.d/cloudflared.list
sudo apt update && sudo apt install -y cloudflared
```

- **Option A — Quick Free HTTPS (No Domain Needed Yet):**
  ```bash
  cloudflared tunnel --url http://127.0.0.1:3000
  ```
  Copy the printed `https://....trycloudflare.com` URL into `AUTH_ORIGIN` in `/srv/more/.env`, then recreate the `web` container:
  ```bash
  cd /srv/more && docker compose -f compose.prod.yml up -d --force-recreate web
  ```
  *(Note: Quick Tunnel URLs change on restart; ideal for testing before obtaining a domain.)*

- **Option B — Permanent Domain (Recommended for Real Testing):**
  1. Add your domain to Cloudflare → **Zero Trust → Networks → Tunnels → Create a tunnel → Cloudflared**.
  2. Run `sudo cloudflared service install <YOUR_TUNNEL_TOKEN>` on Ubuntu.
  3. Map `more.yourdomain.com` → `HTTP` → `127.0.0.1:3000`.
  4. Set `AUTH_ORIGIN=https://more.yourdomain.com` in `/srv/more/.env` and run `docker compose -f compose.prod.yml up -d --force-recreate web`.

### Create Your First Real Doctor Account

```bash
cd /srv/more
docker compose -f compose.prod.yml --profile ops run --rm migrate \
  node scripts/create-doctor.mjs \
  --login dr.somchai \
  --name "นพ. สมชาย" \
  --password "CHANGE_THIS_STRONG_PASSWORD"
```

---

## Step 6: Daily Backups & Instant Rollback

### Schedule Daily 03:00 AM PostgreSQL Backups

```bash
mkdir -p ~/more-backups
crontab -e
```

Add (replace `<youruser>` with your actual Linux username):

```cron
0 3 * * * /srv/more/scripts/backup-db.sh >> /home/<youruser>/more-backups/backup.log 2>&1
```

Test once manually:

```bash
bash /srv/more/scripts/backup-db.sh
```

### Day-to-Day Operations & Rollback

- **Check running containers & health:** `cd /srv/more && docker compose -f compose.prod.yml ps`
- **Inspect web logs:** `cd /srv/more && docker compose -f compose.prod.yml logs -f --tail=100 web`
- **Check currently deployed version:** `cat /srv/more/.last-deployed-tag`
- **Rollback to a previous immutable image tag:**
  ```bash
  cd /srv/more
  docker images ghcr.io/krittheekachon/more
  IMAGE_TAG=sha-<GOOD_COMMIT_7CHARS> bash scripts/deploy-docker.sh
  ```
- **403 `"ไม่อนุญาตคำขอนี้"` on login:** Confirm `AUTH_ORIGIN` in `/srv/more/.env` matches the exact browser `https://...` URL (no trailing slash) and run `docker compose -f compose.prod.yml up -d --force-recreate web`.
