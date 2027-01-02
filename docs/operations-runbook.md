# MoRe Production Operations & Troubleshooting Runbook

This runbook is a day-to-day operational and incident-response handbook for running **MoRe** on the Ubuntu production server (`server4`, KKU network) using **Docker Compose + GHCR + GitHub Actions Self-Hosted Runner + Cloudflare Tunnel**.

For initial first-time server installation, see [`docs/ubuntu-ci-cd-setup.md`](ubuntu-ci-cd-setup.md).

---

## 1. System Map at a Glance

| Component | Location / Endpoint | Notes |
| --- | --- | --- |
| App & DB config | `/srv/more/` (`compose.prod.yml`, `.env`, `scripts/`, `.last-deployed-tag`) | `.env` is `chmod 600`, owned by `server4`, never committed to Git |
| PostgreSQL 17 container | `more-db-1` (`127.0.0.1:5434` → container `5432`) | Data persists in Docker volume `more_pgdata` |
| Next.js web container | `more-web-1` (`127.0.0.1:3000` → container `3000`) | Runs as non-root user `nextjs`; MediaPipe models baked into image |
| One-shot migrator | `compose.prod.yml` (`--profile ops`, service `migrate`) | Applies Prisma 7 migrations, seeds catalog, runs `create-doctor.mjs` |
| Container registry | `ghcr.io/krittheekachon/more` | Tags: `sha-<7char>`, `latest`, `migrator-sha-<7char>`, `migrator-latest` |
| GitHub Self-Hosted Runner | `~/actions-runner` (systemd service, label `more-ubuntu`) | Pulls deploy jobs outbound over HTTPS (443) — works behind KKU VPN |
| Daily DB backups | `~/more-backups/more-YYYYMMDD-HHMMSS.sql.gz` | Cron at `03:00`, 14-day retention (`scripts/backup-db.sh`) |
| HTTPS Tunnel | `cloudflared` → forwards `https://...` to `127.0.0.1:3000` | Required for `Secure` session cookies and browser camera (`getUserMedia`) |

---

## 2. Normal Day-to-Day Operations

### Deploy New Code (From Anywhere — No VPN Required)
Work on a feature/fix branch and open a Pull Request into `main` (protect `main` in GitHub Settings to block accidental direct pushes):
```bash
git checkout -b feat/your-change
git add <files>
git commit -m "feat: describe your change"
git push -u origin feat/your-change
# Open PR -> wait for green CI -> Merge into main
```
GitHub Actions automatically runs:
0. **Detect Changes** (`scripts/ci-detect-changes.sh`): docs/text-only changes (`docs/**`, `**/*.md`, `.agents/**`) pass CI in seconds and skip Docker rebuilds/deploy; test-only changes run CI and skip deploy.
1. **CI** (`tsc --noEmit`, `eslint`, pose/audio/IMU unit tests, `next build`)
2. **Build & Push** (selectively rebuilds only changed Docker targets — `web`, `migrator`, `imu` — and aliases unchanged `:latest` images to `:sha-<commit>` in GHCR without rebuilding)
3. **Deploy** (self-hosted runner on `server4` pulls immutable `sha-<commit>` images, **takes an automatic pre-deploy DB backup**, runs Prisma migrations + catalog seed, restarts `web` + `imu`, verifies HTTP 200)

### Check Running Status & Logs (on `server4`)
```bash
cd /srv/more
docker compose -f compose.prod.yml ps
cat /srv/more/.last-deployed-tag
docker compose -f compose.prod.yml logs -f --tail=100 web
```
*(Press `Ctrl+C` to stop following logs.)*

### Create or Update a Doctor Account (on `server4`)
```bash
cd /srv/more
IMAGE_TAG="$(cat .last-deployed-tag)" docker compose -f compose.prod.yml --profile ops run --rm migrate \
  node scripts/create-doctor.mjs \
  --login dr.example \
  --name "นพ. ตัวอย่าง" \
  --password "STRONG_PASSWORD_MIN_8_CHARS"
```
- Add `--update` to reset an existing doctor's password/name.
- Login names `doctor` and `more-demo-doctor` are reserved for synthetic Demo isolation.
- Doctors can also change their own password in the web UI at `/doctor/change-password`.

---

## 3. Emergency Procedures

### A. Instant Rollback (10 Seconds)
If a new deployment introduces a bug, roll back to any previously deployed immutable SHA tag:

```bash
cd /srv/more
# 1. List locally cached image tags (pick the previous sha-xxxxxxx)
docker images ghcr.io/krittheekachon/more

# 2. Redeploy the previous known-good tag (without pulling from GHCR)
IMAGE_TAG=sha-<GOOD_7_CHARS> docker compose -f compose.prod.yml up -d --force-recreate web
echo "sha-<GOOD_7_CHARS>" > /srv/more/.last-deployed-tag

# 3. Verify HTTP 200
curl -fsS -o /dev/null -w "HTTP %{http_code}\n" http://127.0.0.1:3000/
```
*(Note: If the bad release included an irreversible database schema migration, restore from backup first — see Section 3B.)*

### B. Manual Backup & Database Restore
**Run a manual backup right now (recommended before risky changes):**
```bash
bash /srv/more/scripts/backup-db.sh
ls -lh ~/more-backups/
```

**Restore from a backup file (CAUTION: overwrites current database data):**
```bash
cd /srv/more
# 1. Stop web traffic first so no writes occur during restore
docker compose -f compose.prod.yml stop web

# 2. Take a safety snapshot of the current state first
bash /srv/more/scripts/backup-db.sh

# 3. Restore into a clean schema (replace <BACKUP_FILE> with exact filename)
set -a && source /srv/more/.env && set +a
docker compose -f compose.prod.yml exec -T db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
gunzip -c ~/more-backups/<BACKUP_FILE>.sql.gz | docker compose -f compose.prod.yml exec -T db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"

# 4. Restart web
IMAGE_TAG="$(cat .last-deployed-tag)" docker compose -f compose.prod.yml up -d web
```

---

## 4. Cloudflare Tunnel Management (HTTPS)

MoRe requires HTTPS in production for both `Secure` session cookies and browser camera access (`getUserMedia`).

### A. Quick Tunnel (Temporary `*.trycloudflare.com` — No Domain Required)

> **Important:** Quick Tunnel runs in the background via `nohup`, so it **does not auto-start** if `server4` reboots, and Cloudflare generates a **new random URL** every time Quick Tunnel restarts.

**1. Check if Quick Tunnel is running & whether the URL changed:**
```bash
# Check if cloudflared process is alive
pgrep -a cloudflared || echo "NOT RUNNING"

# Compare active Quick Tunnel URL against AUTH_ORIGIN in .env
grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' /tmp/cloudflared.log | tail -n 1
grep '^AUTH_ORIGIN=' /srv/more/.env
```
- **User-side symptom when Quick Tunnel dies or changes:** opening the old URL shows Cloudflare **`Error 1033`** / **`530`** or fails to resolve.
- If the two lines above do **not** match, update `AUTH_ORIGIN` (Section 4C).

**2. Start (or restart) Quick Tunnel:**
```bash
# Stop any existing Quick Tunnel first
pkill -f "cloudflared tunnel --url" || true

# Start in background and print the new HTTPS URL
nohup cloudflared tunnel --url http://127.0.0.1:3000 > /tmp/cloudflared.log 2>&1 &
sleep 5
grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' /tmp/cloudflared.log | tail -n 1
```
Then update `AUTH_ORIGIN` in `/srv/more/.env` and recreate `web` (Section 4C).

**3. Stop Quick Tunnel:**
```bash
pkill -f "cloudflared tunnel --url"
```

### B. Permanent Domain — Cloudflare Named Tunnel (Recommended)

With a permanent domain (e.g., free 1-year `.me` from GitHub Student Developer Pack or a KKU subdomain), the URL **never changes** and `cloudflared` **auto-starts on server reboot**.

**1. Switch from Quick Tunnel to Named Tunnel (one-time):**
```bash
# Stop temporary Quick Tunnel
pkill -f "cloudflared tunnel --url" || true

# Install permanent tunnel as a systemd service (token from Cloudflare Zero Trust → Tunnels)
sudo cloudflared service install <YOUR_CLOUDFLARE_TUNNEL_TOKEN>
sudo systemctl status cloudflared
```
In Cloudflare Zero Trust → **Public Hostname**, map `https://your-domain` → `HTTP` → `127.0.0.1:3000`, then update `AUTH_ORIGIN` (Section 4C).

**2. Day-to-day Named Tunnel service commands:**
```bash
sudo systemctl status cloudflared          # Check service status
sudo systemctl restart cloudflared         # Restart tunnel service
sudo journalctl -u cloudflared -n 50 --no-pager   # View recent tunnel logs
```

### C. Sync `AUTH_ORIGIN` After Any URL/Domain Change
Whenever the public HTTPS URL changes (Quick Tunnel restart or permanent domain cutover):

```bash
# 1. Edit AUTH_ORIGIN in /srv/more/.env (exact https://... with NO trailing slash)
nano /srv/more/.env

# 2. Force-recreate web so Docker reloads the new .env value
cd /srv/more && IMAGE_TAG="$(cat .last-deployed-tag)" docker compose -f compose.prod.yml up -d --force-recreate web
```
*(Remember: `docker restart` does NOT reload `.env`; always use `up -d --force-recreate web`.)*

---

## 5. Troubleshooting Guide (Symptom → Cause → Fix)

| Symptom | Most Likely Cause | How to Diagnose & Fix |
| --- | --- | --- |
| **HTTP 403 `"ไม่อนุญาตคำขอนี้"`** on Login, Register, or Save | `AUTH_ORIGIN` in `/srv/more/.env` does not exactly match the browser URL (protocol, host, or trailing `/`) | Run `grep '^AUTH_ORIGIN=' /srv/more/.env`. Ensure it matches the browser URL exactly (e.g. `https://more.example.me`, no trailing `/`), then recreate `web` (Section 4C). |
| **Login redirects right back to `/login`** or **Camera won't open** | Accessing via plain `http://<IP>:3000` instead of `https://...` | Production cookies use `Secure` (`src/lib/account-session.ts`) and browsers block `getUserMedia` on non-HTTPS origins. Always access via the `https://...` Tunnel/Nginx URL. |
| **Error 1033 / 530 / 502 Bad Gateway** | Either `more-web-1` is down, or Quick Tunnel stopped/changed URL after server reboot | Check `docker compose -f /srv/more/compose.prod.yml ps` and `pgrep -a cloudflared`. If Quick Tunnel stopped, restart it (Section 4A) and sync `AUTH_ORIGIN` (Section 4C). |
| **HTTP 503 `"ระบบไม่พร้อมใช้งาน"`** | PostgreSQL (`more-db-1`) is unhealthy/stopped, or `DATABASE_URL` mismatch | Run `cd /srv/more && docker compose -f compose.prod.yml ps` and `docker compose -f compose.prod.yml logs --tail=50 db web`. Ensure `db` is `Up (healthy)`. |
| **GitHub Actions `deploy` job stuck in `Queued`** | Self-hosted runner service on `server4` is stopped or offline | On `server4`: `cd ~/actions-runner && sudo ./svc.sh status`. If inactive, run `sudo ./svc.sh start`. |
| **GitHub Actions `deploy` job shows `Skipped`** | Either running on a Pull Request, or `ENABLE_UBUNTU_DEPLOY` is not `true` | Only `push` to `main` (or manual `workflow_dispatch`) triggers deploy. Verify GitHub **Settings → Secrets and variables → Actions → Variables → `ENABLE_UBUNTU_DEPLOY=true`**. |
| **`git sparse-checkout` or workspace error in Actions** | Stale runner workspace directory | Fixed in `.github/workflows/ci-cd.yml` (`fetch-depth: 1`). If a runner workspace ever corrupts, clear `~/actions-runner/_work/MoRe` and re-run the workflow. |
| **Server rebooted (power outage at KKU)** | Auto-start check | `more-db-1`, `more-web-1`, `actions-runner`, and Named Tunnel `cloudflared` **auto-start on boot**. Only a temporary **Quick Tunnel** (`nohup`) needs manual restart (Section 4A) + `AUTH_ORIGIN` update (Section 4C). |
| **Disk space getting low (`df -h`)** | Accumulated old MoRe Docker images | Clean ONLY dangling/unused images safely: `docker image prune -f`. **NEVER** run `docker system prune -a` or `docker volume prune` on `server4` (it is a shared lab server with other projects' containers and our `more_pgdata` DB volume!). |

---

## 6. Critical Security & Shared-Server Rules

1. **Never commit `.env` or print secrets/national IDs** in chat, issues, or logs.
2. **Never change `NATIONAL_ID_LOOKUP_KEY` or `NATIONAL_ID_ENCRYPTION_KEY`** in `/srv/more/.env` after real patient accounts exist — changing them breaks national-ID login lookup and decryption.
3. **Never delete `more_pgdata` volume** (`docker compose down -v` is forbidden in production).
4. **Shared Lab Server Etiquette (`server4`):** Other research projects (e.g., Hyperledger Fabric) share this host. Only manage containers through `cd /srv/more && docker compose -f compose.prod.yml ...` — never stop/remove containers belonging to other projects.
5. **Doctor Credentials:** Replace any temporary test password (e.g., `12345678`) via `/doctor/change-password` before clinical or patient testing.
6. **Self-Hosted Runner & Branch Protection Safety:** Keep the `deploy` job restricted to `push` on `main` (never `pull_request`), keep the repository private, and protect `main` in GitHub (**Settings → Branches → Branch protection rules → `main`**): require a Pull Request before merging, require status check **`CI (Typecheck, Lint, Unit Tests, Build)`**, and disallow force pushes.
