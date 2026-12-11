# Robotics Platform

Electronics, Embedded Systems, IoT & Robotics — LMS + Hardware E-Commerce Platform.

## Repository Structure

```text
robotics-platform/
├── apps/
│   ├── api/         # Express + TypeScript backend API (@robotics-platform/api)
│   └── web/         # React + Vite + TypeScript frontend (@robotics-platform/web)
├── packages/
│   └── shared/      # Shared TypeScript contracts & utilities (@robotics-platform/shared)
├── docker/          # Local development container scripts & infrastructure guide
├── docs/            # Approved architecture & planning documentation
├── docker-compose.yml
├── package.json     # npm workspaces root
└── tsconfig.base.json
```

## Prerequisites

- Node.js `>= 24.0.0`
- npm `>= 10.0.0`
- Docker Desktop / Docker Engine with Docker Compose v2 (for local MongoDB, Redis, and Mailpit)

## Local Development Infrastructure

Start MongoDB (Single-Node Replica Set `rs0`), Redis, and Mailpit locally:

```bash
npm run infra:up
npm run infra:ps
```

| Service | Default Local Endpoint / Connection String |
|---|---|
| **MongoDB (`rs0`)** | `mongodb://127.0.0.1:27017/robotics_platform?replicaSet=rs0&directConnection=true` |
| **Redis** | `redis://127.0.0.1:6379` |
| **Mailpit SMTP** | `127.0.0.1:1025` |
| **Mailpit Web UI** | `http://127.0.0.1:8025` |

See [docker/README.md](./docker/README.md) for full service configuration, replica set initialization details, and verification commands.

## Getting Started

```bash
# Install all workspace dependencies
npm install

# Build all workspaces (shared -> api -> web)
npm run build

# Run strict TypeScript typechecking across all workspaces
npm run typecheck

# Start API development server (default: http://localhost:4000/api/health)
npm run dev:api

# Start Web development server (default: http://localhost:5173)
npm run dev:web
```

## Documentation

See [docs/README.md](./docs/README.md) for the complete SRS, system architecture, folder structure, database design, API architecture, RBAC matrix, roadmap, and risk register.
