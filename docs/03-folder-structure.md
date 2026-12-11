# 03 — Folder Structure & Code Organization

## 1. Monorepo Architecture

We use a **TypeScript Monorepo** (pnpm or npm workspaces) with three core packages:
- **`packages/shared`**: Single source of truth for Zod validation schemas, TypeScript DTOs, enums, error codes, currency helpers, and RBAC permission definitions shared by both `apps/api` and `apps/web`.
- **`apps/api`**: Modular Monolith Node.js + Express + Mongoose + TypeScript backend + background worker entry point.
- **`apps/web`**: Feature-sliced React + Vite + TypeScript + Tailwind CSS + React Router + TanStack Query frontend.

```text
electro-platform/
├── .github/
│   └── workflows/
│       ├── ci.yml                     # Lint, typecheck, unit & integration tests
│       └── deploy.yml                 # Build & deploy pipelines
├── docker/
│   ├── docker-compose.dev.yml         # MongoDB Replica Set, Redis, Mailpit
│   ├── Dockerfile.api                 # Multi-stage Node production image
│   └── Dockerfile.web                 # Static Vite build + Nginx
├── docs/                              # Architecture & planning documentation
│   ├── README.md
│   ├── 01-srs.md
│   ├── 02-system-architecture.md
│   ├── 03-folder-structure.md
│   ├── 04-database-design.md
│   ├── 05-api-architecture.md
│   ├── 06-rbac-matrix.md
│   ├── 07-roadmap.md
│   └── 08-risks-and-mitigations.md
├── packages/
│   └── shared/                        # Shared contracts between API & Web
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
│           ├── index.ts
│           ├── constants/
│           │   ├── roles.ts           # Role enums & Role -> Permission maps
│           │   ├── error-codes.ts     # Canonical API error codes
│           │   ├── statuses.ts        # Order, Payment, Enrollment, Course statuses
│           │   └── domains.ts         # Electronics, Embedded, IoT, Robotics taxonomies
│           ├── schemas/               # Zod schemas reused by Express & React Hook Form
│           │   ├── auth.schema.ts
│           │   ├── user.schema.ts
│           │   ├── course.schema.ts
│           │   ├── quiz.schema.ts
│           │   ├── assignment.schema.ts
│           │   ├── product.schema.ts
│           │   ├── cart.schema.ts
│           │   ├── checkout.schema.ts
│           │   ├── coupon.schema.ts
│           │   └── settings.schema.ts
│           ├── types/                 # Shared API response & pagination types
│           │   ├── api.types.ts
│           │   └── pagination.types.ts
│           └── utils/
│               ├── money.ts           # EGP minor-unit (piasters) formatting & safe arithmetic
│               └── slug.ts
├── apps/
│   ├── api/                           # Express + Mongoose + TypeScript Backend
│   └── web/                           # React + Vite + Tailwind Frontend
├── .env.example                       # Documented environment variable template
├── package.json                       # Workspace root scripts
├── pnpm-workspace.yaml
└── tsconfig.base.json
```

---

## 2. Backend Folder Structure (`apps/api`)

```text
apps/api/
├── package.json
├── tsconfig.json
├── vitest.config.ts
└── src/
    ├── server.ts                      # HTTP server bootstrap & graceful shutdown
    ├── app.ts                         # Express app factory (middleware, routes, error handler)
    ├── worker.ts                      # Background worker bootstrap (queues & cron jobs)
    ├── config/
    │   ├── env.ts                     # Zod-validated environment configuration (fail-fast)
    │   ├── database.ts                # MongoDB connection, replica-set transaction helper
    │   ├── redis.ts                   # Redis client with graceful fallback
    │   ├── logger.ts                  # Pino structured logger with redaction
    │   └── cors.ts                    # Strict origin allowlist config
    ├── common/
    │   ├── errors/
    │   │   ├── app-error.ts           # Base AppError + NotFound, Conflict, Forbidden, etc.
    │   │   └── error-handler.ts       # Global Express error middleware (Zod/Mongoose/JWT)
    │   ├── middleware/
    │   │   ├── request-id.middleware.ts
    │   │   ├── auth.middleware.ts     # JWT verification + optionalAuth
    │   │   ├── rbac.middleware.ts     # requireRole / requirePermission guards
    │   │   ├── validate.middleware.ts # Zod body/query/params validator
    │   │   ├── rate-limit.middleware.ts
    │   │   └── idempotency.middleware.ts
    │   ├── utils/
    │   │   ├── async-handler.ts
    │   │   ├── api-response.ts        # Standardized success/paginated response builders
    │   │   ├── pagination.ts          # Cursor & offset MongoDB pagination utilities
    │   │   ├── crypto.ts              # Argon2id hashing, HMAC, secure tokens
    │   │   └── transaction.ts         # Reusable MongoDB session/transaction wrapper
    │   ├── events/
    │   │   └── event-bus.ts           # Typed in-process domain event bus
    │   └── providers/                 # External integration adapters (Strategy Pattern)
    │       ├── payment/
    │       │   ├── payment.interface.ts
    │       │   ├── payment-provider.registry.ts  # Resolves enabled, env-ready & cart-eligible methods
    │       │   ├── paymob.provider.ts            # Cards, Vodafone Cash (preferred), mobile wallets (post-onboarding)
    │       │   ├── fawry.provider.ts             # Fawry Accept reference code / outlet cash (post-onboarding)
    │       │   ├── instapay.provider.ts          # Manual bank-transfer workflow (extensible to QR / RTP)
    │       │   ├── cod.provider.ts               # Cash on Delivery (physical-only orders)
    │       │   └── mock.provider.ts              # Dev/test stub only (hard-disabled in production)
    │       ├── video/
    │       │   ├── video.interface.ts
    │       │   ├── local-dev.provider.ts         # Local development adapter first
    │       │   └── bunny-stream.provider.ts      # Planned production HLS provider
    │       ├── storage/
    │       │   ├── storage.interface.ts          # Public media + private receipt storage w/ short-lived signed URLs
    │       │   ├── s3.provider.ts
    │       │   └── local-storage.provider.ts
    │       └── email/
    │           ├── email.interface.ts
    │           └── smtp.provider.ts
    ├── jobs/                          # Scheduled & queued background processors
    │   ├── reservation-expiry.job.ts
    │   ├── invoice-pdf.job.ts
    │   ├── certificate-pdf.job.ts
    │   ├── report-export.job.ts
    │   └── analytics-rollup.job.ts
    ├── routes/
    │   └── v1.routes.ts               # Mounts all /api/v1 module routers + health + webhooks
    ├── seeds/
    │   └── seed.ts                    # Idempotent initial Admin, Categories, Roles, Settings
    └── modules/                       # 23 Domain Modules organized by bounded context
        ├── auth/                      # Register, login, refresh rotation, password reset
        ├── users/                     # User profile, addresses, admin user management
        ├── roles/                     # Role definitions, permission inspection, role assignment
        ├── categories/                # Unified hierarchical categories (course & product)
        ├── courses/                   # Course catalog, syllabus, hardware kit links, reviews
        ├── sections/                  # Course sections & ordering
        ├── lessons/                   # Video/article/resource lessons & preview rules
        ├── videos/                    # Direct upload intents, transcoding webhooks, signed URLs
        ├── enrollments/               # Enrollment lifecycle (free, paid, bundle, manual)
        ├── progress/                  # Lesson watch progress & course completion engine
        ├── quizzes/                   # Quiz builder, questions, server-side graded attempts
        ├── assignments/               # Lab assignments, submissions, instructor grading queue
        ├── certificates/              # Issuance, PDF links, public QR verification, revocation
        ├── products/                  # Hardware products, tech specs, bundles, product reviews
        ├── variants/                  # SKU variants, option attributes, variant pricing
        ├── inventory/                 # Stock levels, atomic reservations, movement audit ledger
        ├── cart/                      # Mixed digital+physical cart & guest-to-user merge
        ├── coupons/                   # Coupon rules, validation engine, redemption tracking
        ├── checkout/                  # Server-side pricing, stock lock, order/payment init
        ├── orders/                    # Order history, snapshots, fulfillment, tracking, refunds
        ├── payments/                  # Payment transactions, gateway webhooks, refunds
        ├── analytics/                 # Executive, LMS, and Commerce KPI aggregations
        ├── reports/                   # Tabular report queries & async CSV/PDF exports
        ├── settings/                  # Platform configuration & audit trail
        └── audit/                     # Cross-cutting immutable audit log service
```

### Standard Anatomy of Each Backend Module
Every folder inside `apps/api/src/modules/<module>/` follows the exact same internal layout:

```text
modules/courses/
├── course.model.ts        # Mongoose Schema, Document interfaces, Indexes
├── course.repository.ts   # Database queries & projections (no HTTP/business logic)
├── course.service.ts      # Business rules, ABAC ownership checks, events
├── course.controller.ts   # Thin Express handlers calling service
├── course.routes.ts       # Express router with middleware & Zod validation
├── course.dto.ts          # Serializers/mappers (never leak raw internal DB fields)
└── __tests__/
    ├── course.service.test.ts
    └── course.routes.test.ts
```

---

## 3. Frontend Folder Structure (`apps/web`)

We follow a **Feature-Sliced Modular Architecture** with clear boundaries between shared UI primitives, application layouts, and domain features:

```text
apps/web/
├── index.html
├── package.json
├── vite.config.ts
├── tailwind.config.ts
├── tsconfig.json
└── src/
    ├── main.tsx                       # React entry point
    ├── App.tsx                        # Providers + RouterProvider
    ├── app/
    │   ├── providers.tsx              # QueryClientProvider, AuthProvider, I18nProvider (ar/en RTL/LTR), ThemeProvider, Toaster
    │   ├── query-client.ts            # Global TanStack Query defaults & error handling
    │   └── router/
    │       ├── index.tsx              # Route tree with React.lazy() per surface
    │       ├── guards.tsx             # RequireAuth, RequireRole, GuestOnly route guards
    │       └── routes.constants.ts    # Typed route path helpers
    ├── i18n/                          # Bilingual localization (Arabic RTL & English LTR from Day 1)
    │   ├── index.ts
    │   └── locales/
    │       ├── en/
    │       └── ar/
    ├── lib/
    │   ├── api-client.ts              # Fetch/Axios wrapper with auto access-token refresh queue
    │   ├── query-keys.ts              # Centralized TanStack Query key factory
    │   ├── cn.ts                      # Tailwind class merge utility (clsx + tailwind-merge)
    │   └── formatters.ts              # EGP money (piasters), duration, dates, electronics units
    ├── components/
    │   ├── ui/                        # Reusable accessible primitives (Button, Input, Modal, Table, Tabs, Badge, Select, Skeleton, Drawer, Toast)
    │   ├── feedback/                  # ErrorBoundary, EmptyState, LoadingScreen, ConfirmDialog
    │   ├── forms/                     # FormField, FileDropzone, RichTextEditor, TagInput
    │   ├── media/                     # HlsVideoPlayer, SpecTable, DatasheetViewer, ImageGallery
    │   └── charts/                    # Reusable KPI Card, RevenueAreaChart, FunnelChart
    ├── layouts/
    │   ├── StorefrontLayout.tsx       # Public header (mega-menu, search, cart drawer, auth) + footer
    │   ├── LearnLayout.tsx            # Distraction-free course player layout + collapsible syllabus
    │   ├── AccountLayout.tsx          # Student/Customer portal sidebar
    │   ├── InstructorLayout.tsx       # Instructor Studio navigation & header
    │   └── AdminLayout.tsx            # Unified Admin Dashboard sidebar, breadcrumbs, quick-search
    └── features/                      # Domain features (each holds api/, hooks/, components/, pages/)
        ├── auth/                      # Login, Register, Forgot/Reset Password, Verify Email
        ├── storefront/                # Landing page, Global Search, MegaMenu
        ├── courses/                   # Course Catalog, Course Detail (with Hardware Kit card), Syllabus
        ├── learning/                  # Lesson Player, Progress Tracker, Quiz Runner, Assignment Upload, Certificates
        ├── catalog/                   # Hardware Storefront, Category Tree, Technical Spec Filters, Product Detail, Variant Selector
        ├── cart/                      # Cart Drawer, Full Cart Page, Coupon Input, Guest Cart Sync
        ├── checkout/                  # Multi-step Checkout, Shipping Form, Payment Element, Order Confirmation
        ├── orders/                    # Customer Order List, Order Detail & Shipment Tracker, Invoices
        ├── profile/                   # Account Profile, Saved Addresses, Security Sessions
        ├── instructor/                # Instructor Dashboard, Course Builder (DnD), Video Uploader, Quiz Builder, Grading Queue, Analytics
        └── admin/                     # Unified Admin Dashboard features
            ├── overview/              # Executive KPIs & Alerts
            ├── users-roles/           # Users table, Role matrix editor
            ├── courses/               # Course approvals & management
            ├── products/              # Products, Variants, Categories CRUD
            ├── inventory/             # Stock levels, Restock/Adjustment modal, Movement ledger
            ├── orders/                # Order fulfillment, Shipping labels/tracking, Refunds
            ├── coupons/               # Coupon builder & usage stats
            ├── payments/              # Transactions, manual InstaPay review queue, COD settlement & webhook log viewer
            ├── analytics/             # LMS & Commerce deep-dive charts
            ├── reports/               # Filterable reports + CSV/PDF export queue
            └── settings/              # Multi-tab platform configuration
```

### Standard Anatomy of Each Frontend Feature
```text
features/courses/
├── api/
│   └── courses.api.ts         # Typed API calls using lib/api-client.ts
├── hooks/
│   └── use-courses.ts         # TanStack Query hooks (useCourses, useCourseDetail, mutations)
├── components/
│   ├── CourseCard.tsx
│   ├── CourseFilters.tsx
│   └── RequiredHardwareCard.tsx
└── pages/
    ├── CourseCatalogPage.tsx
    └── CourseDetailPage.tsx
```

---

## 4. Coding & Naming Conventions

- **Files:** `kebab-case` everywhere (`course.service.ts`, `use-cart.ts`), except React components which use `PascalCase.tsx` (`CourseCard.tsx`, `AdminLayout.tsx`).
- **Strict TypeScript:** `strict: true`, `noUncheckedIndexedAccess: true`, zero `any` (use `unknown` + Zod narrowing).
- **Module Boundary Rule:** Module A may import `ModuleBService` (public interface), **never** `ModuleBModel` or `ModuleBRepository`. Enforced via ESLint `import/no-restricted-paths`.
- **DTO Discipline:** Never pass raw Mongoose documents directly to `res.json()`. Use explicit DTO mappers or `.lean()` + projection whitelists so internal fields (`passwordHash`, `refreshTokenFamily`, `costPrice` on public routes) can never accidentally leak.
