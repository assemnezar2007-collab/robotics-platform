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
├── docs/            # Approved architecture & planning documentation
├── package.json     # npm workspaces root
└── tsconfig.base.json
```

## Prerequisites

- Node.js `>= 24.0.0`
- npm `>= 10.0.0`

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
