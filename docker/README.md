# Local Development Infrastructure (Docker Compose)

This document describes the local development infrastructure defined in [../docker-compose.yml](../docker-compose.yml).

## Services Overview

All services bind strictly to `127.0.0.1` so unauthenticated local development ports are never exposed on external network interfaces.

| Service | Container Name | Image | Default Local Endpoint | Persistence | Health Check |
|---|---|---|---|---|---|
| **MongoDB** (`mongo`) | `robotics-platform-mongo` | `mongo:8.0` | `127.0.0.1:27017` (Replica Set `rs0`) | Named volumes `robotics_platform_mongo_data` & `robotics_platform_mongo_config` | `rs.status().ok === 1 && myState === 1 && hello.isWritablePrimary === true` |
| **MongoDB Init** (`mongo-init`) | `robotics-platform-mongo-init` | `mongo:8.0` | One-shot sidecar (`restart: "no"`) | N/A | Exits `0` once `rs0` is initialized and writable `PRIMARY` is elected |
| **Redis** (`redis`) | `robotics-platform-redis` | `redis:7.4-alpine` | `127.0.0.1:6379` | Named volume `robotics_platform_redis_data` (AOF + RDB) | `redis-cli ping` |
| **Mailpit** (`mailpit`) | `robotics-platform-mailpit` | `axllent/mailpit:v1.24` | SMTP: `127.0.0.1:1025` <br> Web UI: `http://127.0.0.1:8025` | In-memory (up to 500 dev messages) | `/mailpit readyz` |

## Local Connection Strings & URLs

Default values (configurable via `.env`; see [../.env.example](../.env.example)):

- **MongoDB URI (Replica Set for ACID Transactions):**
  ```text
  mongodb://127.0.0.1:27017/robotics_platform?replicaSet=rs0&directConnection=true
  ```
- **Redis URL:**
  ```text
  redis://127.0.0.1:6379
  ```
- **Mailpit SMTP:** `127.0.0.1:1025`
- **Mailpit Web Interface:** `http://127.0.0.1:8025`

> **Important — Updating Ports & Connection Strings:**
> `MONGODB_URI` in [../.env.example](../.env.example) contains the default port (`27017`) explicitly and is **not** automatically derived from `MONGO_PORT`. If you change `MONGO_PORT` (or `MONGO_REPLICA_SET` / `MONGO_DB_NAME`) in `.env`, you must also update `MONGODB_URI` to match. Similarly, update `REDIS_URL` if you change `REDIS_PORT`, and `SMTP_PORT` if you change `MAILPIT_SMTP_PORT`.
>
> **Host-Machine Scope (`127.0.0.1:27017`) & Future Containerized API Note:**
> The current MongoDB replica set member address (`127.0.0.1:27017`) is intentionally configured for **applications running directly on the Windows host** (e.g., `npm run dev:api`). Using `127.0.0.1` avoids Windows IPv6 (`::1`) resolution mismatches with Node.js, and `directConnection=true` paired with `replicaSet=rs0` ensures host applications connect reliably (including when `MONGO_PORT` and `MONGODB_URI` are both updated to a custom port) while preserving multi-document transaction support.
>
> If the API is containerized inside Docker Compose in a future phase, `127.0.0.1:27017` inside the API container would refer to the API container's own loopback interface rather than `mongo`. A future containerized API will therefore require an internal Docker-network connection strategy (for example, connecting via `mongo:27017` on the `robotics_platform_dev` bridge network with an aligned replica set hostname or `directConnection=true`).

## Starting & Stopping Services

```bash
# Validate Compose configuration
docker compose config

# Start all development services in the background
npm run infra:up

# Check container status and health
npm run infra:ps

# Follow logs
npm run infra:logs

# Stop containers (preserves persistent named volumes)
npm run infra:down
```

## Verification Commands

Run the following after `docker compose up -d` to verify readiness:

```bash
# 1. Confirm all containers are healthy (and mongo-init exited 0)
docker compose ps

# 2. Verify MongoDB replica set PRIMARY status
docker compose exec mongo mongosh --quiet --eval "const s = rs.status(); printjson({ set: s.set, ok: s.ok, myState: s.myState, memberState: s.members[0].stateStr });"

# 3. Verify a real multi-document MongoDB transaction (2 writes across 2 collections)
#    using a unique temporary database per run, verify both writes after commit,
#    and drop only that unique temporary database in cleanup
docker compose exec mongo mongosh --quiet --eval "
  const tempDbName = '_tx_verify_' + Date.now();
  const tempDb = db.getSiblingDB(tempDbName);
  const session = db.getMongo().startSession();
  try {
    session.startTransaction();
    const txDb = session.getDatabase(tempDbName);
    txDb.getCollection('col_a').insertOne({ _id: 'tx-doc-1', step: 1, at: new Date() });
    txDb.getCollection('col_b').insertOne({ _id: 'tx-doc-2', step: 2, ref: 'tx-doc-1', at: new Date() });
    session.commitTransaction();

    const aCount = tempDb.getCollection('col_a').countDocuments({ _id: 'tx-doc-1' });
    const bCount = tempDb.getCollection('col_b').countDocuments({ _id: 'tx-doc-2', ref: 'tx-doc-1' });
    if (aCount !== 1 || bCount !== 1) {
      throw new Error('Transaction verification failed: aCount=' + aCount + ', bCount=' + bCount);
    }
    print('MULTI_DOC_TRANSACTION_COMMITTED_AND_VERIFIED (' + tempDbName + ')');
  } catch (err) {
    if (session.inTransaction()) {
      session.abortTransaction();
    }
    throw err;
  } finally {
    session.endSession();
    tempDb.dropDatabase();
  }
"

# 4. Verify Redis PING
docker compose exec redis redis-cli ping

# 5. Verify Mailpit Web UI and SMTP port
curl -fsS http://127.0.0.1:8025/api/v1/info
```

### Verifying Restarts, Persistence & Idempotent Re-Initialization

> **Note on `docker compose restart` vs. `mongo-init`:**
> `docker compose restart mongo redis mailpit` restarts only the long-running services—it does **not** re-run the completed `mongo-init` one-shot container (`restart: "no"`). Because replica set metadata is stored inside the persistent `robotics_platform_mongo_data` volume, `mongo` automatically reloads `rs0` and re-elects `PRIMARY` on restart. To also verify that `mongo-init` can be re-executed safely and idempotently without deleting volumes, explicitly re-run `mongo-init` (or recreate containers with `docker compose down` — **never** `down -v` — followed by `docker compose up -d`).

The commands below run in a fail-fast bash subshell (`set -euo pipefail`) using a timestamp + UUID run identifier, verify that each non-overwriting marker creation succeeds before setting its creation flag, register an `EXIT` cleanup trap upfront, and independently delete **only** markers confirmed as created by this run (so if MongoDB creation succeeds and Redis creation fails, only the confirmed MongoDB marker is removed, and uncreated keys/documents are never touched):

```bash
(
  set -euo pipefail

  # 1. Generate a collision-resistant run identifier (UTC timestamp + random UUID)
  RUN_ID="verify_$(date -u +%Y%m%dT%H%M%SZ)_$(node -e "console.log(require('node:crypto').randomUUID())")"
  MONGO_MARKER_ID="persist_${RUN_ID}"
  REDIS_MARKER_KEY="robotics:persist:${RUN_ID}"

  MONGO_MARKER_CREATED=0
  REDIS_MARKER_CREATED=0

  cleanup() {
    local exit_status=$?
    set +e
    if [ "${MONGO_MARKER_CREATED}" -eq 1 ]; then
      docker compose exec -T mongo mongosh --quiet --eval "
        db.getSiblingDB('robotics_platform')
          .getCollection('_dev_verify_markers')
          .deleteOne({ _id: '${MONGO_MARKER_ID}' });
      " || echo "Warning: failed to delete MongoDB marker '${MONGO_MARKER_ID}'." >&2
    fi
    if [ "${REDIS_MARKER_CREATED}" -eq 1 ]; then
      docker compose exec -T redis redis-cli DEL "${REDIS_MARKER_KEY}" ||
        echo "Warning: failed to delete Redis marker '${REDIS_MARKER_KEY}'." >&2
    fi
    return "${exit_status}"
  }

  trap cleanup EXIT

  # 2. Create MongoDB marker with insertOne and verify creation before setting flag
  MONGO_INSERT_RESULT="$(docker compose exec -T mongo mongosh --quiet --eval "
    const res = db.getSiblingDB('robotics_platform')
      .getCollection('_dev_verify_markers')
      .insertOne({ _id: '${MONGO_MARKER_ID}', ok: true, at: new Date() });
    if (!res || res.acknowledged !== true || res.insertedId !== '${MONGO_MARKER_ID}') {
      throw new Error('MongoDB marker insertOne was not confirmed');
    }
    print('MONGO_MARKER_OK');
  " | tr -d '\r\n')"

  if [ "${MONGO_INSERT_RESULT}" != "MONGO_MARKER_OK" ]; then
    echo "MongoDB marker creation failed; stopping safely." >&2
    exit 1
  fi
  MONGO_MARKER_CREATED=1

  # 3. Create Redis marker with SET ... NX and verify exact "OK" response before setting flag
  REDIS_SET_RESULT="$(docker compose exec -T redis redis-cli SET "${REDIS_MARKER_KEY}" ok NX | tr -d '\r\n')"
  if [ "${REDIS_SET_RESULT}" != "OK" ]; then
    echo "Redis marker creation failed (got '${REDIS_SET_RESULT}'); stopping safely." >&2
    exit 1
  fi
  REDIS_MARKER_CREATED=1

  # 4. Restart long-running services (does NOT re-run completed mongo-init)
  docker compose restart mongo redis mailpit
  docker compose ps

  # 5. Verify MongoDB automatically reloaded PRIMARY and both unique markers survived restart
  docker compose exec -T mongo mongosh --quiet --eval "
    const s = rs.status();
    const doc = db.getSiblingDB('robotics_platform')
      .getCollection('_dev_verify_markers')
      .findOne({ _id: '${MONGO_MARKER_ID}' });
    if (s.ok !== 1 || s.myState !== 1 || !doc || doc.ok !== true) {
      throw new Error('MongoDB persistence or PRIMARY verification failed');
    }
    printjson({ ok: s.ok, myState: s.myState, markerId: doc._id });
  "

  REDIS_GET_RESULT="$(docker compose exec -T redis redis-cli GET "${REDIS_MARKER_KEY}" | tr -d '\r\n')"
  if [ "${REDIS_GET_RESULT}" != "ok" ]; then
    echo "Redis marker verification failed after restart (got '${REDIS_GET_RESULT}')." >&2
    exit 1
  fi

  # 6. Verify idempotent re-execution of mongo-init without deleting persistent volumes
  #    (Alternatively: docker compose down && docker compose up -d — never use -v)
  docker compose run --rm mongo-init
  docker compose ps
)
```

## Development Security Notes

- Local development containers intentionally omit production credentials and TLS certificates, and therefore bind exclusively to `127.0.0.1`.
- Never reuse this `docker-compose.yml` for production deployments. Production must use managed MongoDB Atlas, managed Redis with authentication/TLS, and authenticated transactional email providers.
