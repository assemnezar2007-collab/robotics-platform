# 03 — Production Deployment, Backup, Restore & Load-Test Runbook

> **Authoritative Reference:** `docker/api.Dockerfile`, `docker/web.Dockerfile`, `docker/nginx.conf`, `docker/docker-compose.prod.yml`, `.github/workflows/ci.yml`.

---

## 1. Environment Configuration Checklist (`apps/api/.env.production`)

Never commit `.env.production` to git. Populate all required production variables validated by `apps/api/src/config/env.ts`:

```env
NODE_ENV=production
PORT=4000
LOG_LEVEL=info
TRUST_PROXY=true
# Number of trusted reverse-proxy hops (1 if Nginx is edge; 2 if outer TLS LB -> Nginx -> API)
TRUST_PROXY_HOPS=2

# Explicit comma-separated origins (no trailing slash, no wildcards)
CORS_ORIGINS=https://your-domain.eg,https://www.your-domain.eg
APP_WEB_URL=https://your-domain.eg

# MongoDB Replica Set (required for multi-document ACID transactions)
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/robotics_platform?retryWrites=true&w=majority

# Redis (required in production for shared rate limiting & settings cache invalidation)
REDIS_URL=rediss://:<password>@<redis-host>:6379

# Auth Secrets (minimum 32 random bytes; rotate on compromise)
JWT_ACCESS_SECRET=<generate-64-hex-chars>
JWT_ACCESS_TTL=15m
REFRESH_TOKEN_TTL_DAYS=7
REFRESH_FAMILY_MAX_DAYS=30
COOKIE_SAME_SITE=lax

# Transactional SMTP
SMTP_HOST=smtp.your-provider.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=<smtp-user>
SMTP_PASS=<smtp-password>
SMTP_FROM="Robotics Platform <no-reply@your-domain.eg>"

# Production Storage (S3 / R2) & Video (Bunny Stream) — see Runbook 01
S3_BUCKET=<private-and-assets-bucket>
S3_REGION=<region>
S3_ENDPOINT=<endpoint>
S3_ACCESS_KEY_ID=<key-id>
S3_SECRET_ACCESS_KEY=<secret>
S3_PUBLIC_BASE_URL=https://cdn.your-domain.eg

BUNNY_STREAM_LIBRARY_ID=<library-id>
BUNNY_STREAM_API_KEY=<api-key>
BUNNY_STREAM_CDN_HOSTNAME=<cdn-host>
BUNNY_STREAM_TOKEN_AUTH_KEY=<token-key>
BUNNY_STREAM_WEBHOOK_SECRET=<webhook-secret>
```

---

## 2. Production Build & Rollout Procedure

1. **Pre-Flight CI Gate:** Confirm GitHub Actions workflow `.github/workflows/ci.yml` (`static-and-unit` + `api-integration`) is 100% green on the release commit.
2. **Build & Start Production Containers:**
   ```bash
   docker compose -f docker/docker-compose.prod.yml build --no-cache
   docker compose -f docker/docker-compose.prod.yml up -d
   ```
3. **First-Time Initial Admin Seed (one-time only):**
   Run with explicit `SEED_ADMIN_CONFIRM=true`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_FIRST_NAME`, and `SEED_ADMIN_LAST_NAME`, then immediately unset `SEED_ADMIN_CONFIRM`:
   ```bash
   docker compose -f docker/docker-compose.prod.yml exec \
     -e SEED_ADMIN_CONFIRM=true \
     -e SEED_ADMIN_EMAIL=admin@your-domain.eg \
     -e SEED_ADMIN_PASSWORD='<strong-password>' \
     -e SEED_ADMIN_FIRST_NAME=Platform \
     -e SEED_ADMIN_LAST_NAME=Admin \
     api node apps/api/dist/seeds/run-admin-seed.js
   ```
4. **Post-Deploy Health Verification:**
   - `GET https://<domain>/healthz` -> `200 ok` (Nginx web container)
   - `GET https://<domain>/api/v1/health/live` -> `200 {"status":"ok"}`
   - `GET https://<domain>/api/v1/health/ready` -> `200 {"checks":{"mongodb":"up","redis":"up"}}`
   - `GET https://<domain>/api/v1/settings/public` -> confirms `currency: "EGP"` and zero `mock` method in `enabledPaymentMethods`.
   - `POST https://<domain>/api/v1/webhooks/payments/mock` -> MUST fail closed with `503`.

---

## 3. MongoDB Backup & Point-in-Time Restore Runbook

### Daily Encrypted Backup (Oplog-Consistent)
Schedule daily via managed MongoDB Atlas Continuous Cloud Backup (recommended for production PITR) or self-hosted full-instance `mongodump --oplog` (note: `--oplog` requires admin/backup privileges across the full replica set instance rather than a single-DB URI):

```bash
STAMP=$(date -u +"%Y%m%dT%H%M%SZ")
BACKUP_DIR="/var/backups/robotics-platform/${STAMP}"
mkdir -p "${BACKUP_DIR}"

mongodump \
  --uri="${MONGODB_URI}" \
  --oplog \
  --gzip \
  --archive="${BACKUP_DIR}/robotics_platform_${STAMP}.archive.gz"

# Encrypt archive before uploading to off-site S3/R2 backup bucket
gpg --symmetric --cipher-algo AES256 --batch --passphrase-file /etc/rp/backup.key \
  "${BACKUP_DIR}/robotics_platform_${STAMP}.archive.gz"
```

### Restore Drill Procedure (Run Quarterly on Staging)
1. Decrypt the backup archive into a clean staging directory.
2. Restore into an isolated staging MongoDB Replica Set:
   ```bash
   mongorestore \
     --uri="${STAGING_MONGODB_URI}" \
     --oplogReplay \
     --gzip \
     --drop \
     --archive="robotics_platform_${STAMP}.archive.gz"
   ```
3. Verify critical collection integrity & indexes:
   - Run `npm run test:api` or `apps/api/tests/index-audit.integration.test.ts` against staging to confirm zero `COLLSCAN` and intact financial/enrollment records (`orders`, `payment_transactions`, `inventory_movements`, `enrollments`, `certificates`, `audit_logs`).

### Redis Persistence & Recovery
- Production Redis runs with `--appendonly yes` (AOF) + RDB snapshots (`--save 60 1`).
- Note that Redis holds only ephemeral rate-limit counters and short-TTL settings cache (`settings:all:v1:*`) — MongoDB remains the authoritative source of truth for all transactional, user, order, LMS, and settings state.

---

## 4. Load Testing & Performance Target Verification (p95 < 200ms)

Run against staging before major traffic events using `autocannon` or `k6`:

```bash
# Public storefront catalog & settings read load test (target: p95 < 200ms, 0% 5xx)
npx autocannon -c 50 -d 30 https://<staging-domain>/api/v1/products
npx autocannon -c 50 -d 30 https://<staging-domain>/api/v1/courses
npx autocannon -c 50 -d 30 https://<staging-domain>/api/v1/settings/public
```

- Confirm MongoDB query plans via `apps/api/tests/index-audit.integration.test.ts` (zero `COLLSCAN` on all 14 hot query paths).
- Confirm frontend Vite production bundle chunks are split cleanly (route-level `React.lazy()` + vendor chunks) with zero chunks > 500 kB.
