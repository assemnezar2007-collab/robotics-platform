# 07 — Incremental Development Roadmap

We build the platform in **8 disciplined, vertical phases**. Each phase produces a **runnable, tested, deployable increment** with clear Definition of Done (DoD) criteria before moving to the next phase.

```mermaid
flowchart LR
    P0["Phase 0\nArchitecture & Docs"] --> P1["Phase 1\nFoundation & IAM"]
    P1 --> P2["Phase 2\nStore Catalog & Inventory"]
    P1 --> P3["Phase 3\nLMS Core & Video"]
    P2 --> P4["Phase 4\nUnified Cart, Checkout & Payments"]
    P3 --> P4
    P3 --> P5["Phase 5\nAssessments & Certificates"]
    P4 --> P6["Phase 6\nOrder Ops & Coupons"]
    P5 --> P7["Phase 7\nUnified Admin, Analytics & Reports"]
    P6 --> P7
    P7 --> P8["Phase 8\nHardening, Perf & Production Launch"]
```

---

## Phase 0 — Requirements & Architecture Sign-Off *(Current Phase)*
- **Deliverables:** Complete `docs/` suite (`01-srs.md` through `08-risks-and-mitigations.md`).
- **Exit Gate:** Architecture reviewed, open questions resolved, and approved by stakeholder.

---

## Phase 1 — Monorepo Foundation, Infrastructure & IAM (Users, Roles, Auth)
**Goal:** Establish the engineering foundation, shared contracts, design system, and secure authentication/RBAC backbone.

- **Backend Deliverables:**
  - Monorepo workspace setup (`packages/shared`, `apps/api`, `apps/web`), TypeScript strict configs, ESLint/Prettier, Vitest.
  - Docker Compose dev stack (MongoDB Single-Node Replica Set + Redis + Mailpit).
  - Core Express boilerplate: `env.ts` Zod validator, `pino` logger, `requestId`, Helmet/CORS, global `errorHandler`, `validate` middleware, `AppError` hierarchy, `/health/live` & `/health/ready`.
  - **IAM Modules:** `auth`, `users`, `roles`, `audit` (register automatically assigning `['student', 'customer']` together, email verification, login, Argon2id, JWT + HttpOnly refresh rotation w/ reuse detection, password reset, saved addresses, role-permission matrix, Admin seed script).
- **Frontend Deliverables:**
  - Vite + React + Tailwind design system primitives (`Button`, `Input`, `Modal`, `Table`, `Badge`, `Card`, `Toast`, `Skeleton`) with electronics-inspired clean engineering aesthetic and **bilingual Arabic (`ar`, RTL) + English (`en`, LTR)** localization foundation from Day 1.
  - Typed `api-client.ts` with automatic silent token refresh queue, TanStack Query setup, React Router layout shells (`Storefront`, `Account`, `Instructor`, `Admin`), and route guards.
  - Auth pages (Login, Register, Forgot/Reset Password) + User Profile & Addresses pages.
- **Definition of Done:** Full auth/RBAC integration test suite passing; refresh rotation & reuse-detection verified; clean Docker boot.

---

## Phase 2 — E-Commerce Catalog, Variants & Inventory Engine
**Goal:** Build the hardware storefront catalog and concurrency-safe inventory system.

- **Backend Deliverables:**
  - `categories` (unified hierarchical tree with materialized paths for both products & courses).
  - `products` (electronics technical specs, datasheets, pinout images, bundle course links, search & faceted filtering).
  - `variants` (multi-attribute SKUs, pricing, cost price protection, min/max price sync).
  - `inventory` (stock levels, atomic adjustment API, immutable `inventory_movements` ledger, low-stock queries).
  - Storage adapter (`IStorageProvider` — S3/R2 + local dev fallback) for presigned image & datasheet uploads.
- **Frontend Deliverables:**
  - Storefront Hardware Catalog with category navigation, search, and technical spec filters.
  - Product Detail Page with variant selector, real-time stock badge, technical specification table, datasheet download, and related courses section.
  - Admin Catalog Manager (Categories, Products, Variants) and Inventory Dashboard (stock table, restock/adjust modal, movement ledger drawer).
- **Definition of Done:** Faceted hardware search works smoothly; concurrent inventory adjustment tests pass with zero negative stock.

---

## Phase 3 — LMS Core (Courses, Sections, Lessons, Video Hosting, Enrollments & Progress)
**Goal:** Build the course authoring studio, protected video playback pipeline, and student learning experience.

- **Backend Deliverables:**
  - `courses` (CRUD, approval lifecycle, required/recommended hardware links).
  - `sections` & `lessons` (ordering, free previews, engineering resource packs: schematics, BOMs, firmware links).
  - `videos` (`IVideoProvider` adapter starting with the **local development adapter** first, targeting **Bunny Stream** as the planned production HLS provider, direct upload intents, transcoding webhook, short-lived signed playback URLs).
  - `enrollments` (free self-enroll, duplicate prevention, Admin manual grant/revoke).
  - `progress` (video resume heartbeat, lesson completion, cached course progress calculation).
- **Frontend Deliverables:**
  - Public Course Catalog & Course Detail Page (with syllabus preview, free preview player, and one-click **"Add Required Hardware Kit to Cart"** integration).
  - Distraction-free Student Course Player (`LearnLayout`) with HLS video player, resume playback, resource downloads, and progress bar.
  - Instructor Studio: Course Builder (sections/lessons drag-and-drop reordering, video uploader with status polling, resource attachment).
- **Definition of Done:** Non-enrolled users blocked from paid playback URLs (`403`); free previews playable by Guests; progress accurately resumes and updates enrollment %.

---

## Phase 4 — Unified Cart, Coupons, Checkout, Orders & Payments
**Goal:** Connect Store + LMS into a rock-solid transactional checkout supporting physical hardware, digital courses, and Course+Kit bundles, engineered for the **foundation stage** (pre-merchant onboarding) while ready to activate external payment gateways once approved.

- **Backend Deliverables:**
  - `cart` (mixed items, guest token cart, authenticated cart merge, live price/stock hydration).
  - `coupons` (percentage/fixed/free-shipping rules, scope matching, min order, per-user & global limits).
  - `checkout` (EGP-only V1 server-authoritative calculation, configurable tax subject to legal/tax requirements, Admin-configurable shipping zones/flat rates/free-shipping threshold, `Idempotency-Key`, dynamic eligible payment method filtering, strict server-side rejection of `cod` for digital courses/bundles, MongoDB transaction reserving stock with method-aware TTL).
  - `payments` (unified `IPaymentProvider` abstraction + `PaymentProviderRegistry` with independent per-method activation toggles and env-credential gating; zero gateways assumed active at foundation stage):
    - **Foundation-Ready Methods:** **Manual InstaPay** (`instapay_manual` — foundation-stage bank-transfer workflow; customer submits transaction reference + optional receipt to **private object storage** via **short-lived signed upload/download URLs** with MIME/size/ownership checks and zero public URLs; stays `pending` until Admin independently verifies against an authoritative bank statement/account record with immutable `AuditLog`; screenshots are supporting evidence only), **Cash on Delivery** (`cod` — physical-only orders, **never marked `paid` at creation**, separate payment vs. fulfillment status), and **Mock dev/test provider** (hard-disabled in production).
    - **Post-Onboarding Gateway Adapters (Disabled Until Activated):** **Paymob** adapter (cards, **Vodafone Cash** as the preferred wallet path without duplicate integrations, and other supported mobile wallets) and **Fawry Accept** adapter (Fawry reference code / outlet cash), plus extensibility hooks in the `instapay` provider for future authorized merchant QR / Request-to-Pay.
    - **Verification & Safety:** Signed idempotent webhooks (`POST /webhooks/payments/:provider` + `PaymentEvent` deduplication), server-side status check endpoint (`GET /orders/:id/payment-status` — never trusting frontend success callbacks), **partial unique indexes** (`partialFilterExpression`) preventing duplicate gateway transaction IDs and duplicate manual references without `null`-value collisions, secrets strictly in environment variables.
  - `orders` (immutable snapshots, canonical payment states `pending | processing | paid | failed | cancelled | partially_refunded | refunded`, server-verified payment -> single inventory deduction + idempotent LMS course/bundle enrollment inside transaction).
  - Worker job: method-aware `releaseExpiredReservations` cron + transactional confirmation emails.
- **Frontend Deliverables:**
  - Slide-out Cart Drawer + Full Cart Page with mixed hardware/course grouping, EGP formatting, and coupon input.
  - Multi-step Checkout flow (auto-skips shipping step for digital-only carts; dynamically renders only enabled & cart-eligible payment methods, hiding COD whenever a digital course/bundle is in the cart).
  - Manual InstaPay transfer instructions, transaction reference + optional private receipt upload form, and clear **"Pending Verification"** order status UI.
  - Gateway return status-polling page (queries server-authoritative status; never confirms orders from redirect params) and Order Confirmation page with "Start Learning" links unlocked strictly after confirmed `paid` status.
  - Admin Manual Payment Review Queue (inspect submitted references & view optional receipts via short-lived signed download URLs, approve/reject with audit notes).
  - Customer Order History & Order Detail view.
- **Definition of Done:** Automated integration tests proving: (1) mixed cart checkout -> webhook fires twice (idempotent) -> stock decrements exactly once -> course enrollment granted once; (2) `cod` is blocked for digital courses/bundles and never marked `paid` at creation; (3) uploading a manual InstaPay receipt uses private storage/signed URLs (non-owners get `403`), keeps payment `pending` until Admin approves with an `AuditLog` entry, multiple orders with `null`/missing references succeed while duplicate references fail with `409`; (4) disabled/unconfigured Paymob or Fawry methods cannot be invoked at checkout; (5) expired unpaid checkout releases reserved stock automatically.

---

## Phase 5 — LMS Assessments (Quizzes, Lab Assignments, Certificates & Reviews)
**Goal:** Complete the full educational assessment loop and verifiable credentialing.

- **Backend Deliverables:**
  - `quizzes` (multiple question types including numeric tolerance for engineering calculations, timed attempts, strict server-side grading).
  - `assignments` (rubric builder, presigned submission file upload, instructor grading queue, resubmission loop).
  - `certificates` (completion rule validator, unique verification code, async PDF generation with QR code, public `/verify/:code`, Admin revocation).
  - `reviews` (verified-student course reviews & verified-buyer product reviews with rating aggregation).
- **Frontend Deliverables:**
  - Interactive Quiz Runner with countdown timer, result breakdown, and attempt history.
  - Assignment Submission UI & Instructor Grading Workspace (rubric scorer + feedback panel).
  - Student Certificates Gallery + Public Certificate Verification Page.
  - Instructor Quiz & Assignment Builders.
- **Definition of Done:** Server never leaks `isCorrect` during active quiz attempts; certificate unlocks strictly after meeting all course completion criteria; public QR verification reflects revocation immediately.

---

## Phase 6 — Order Fulfillment Operations, Refunds & Coupon Management
**Goal:** Equip operations teams with full post-purchase management.

- **Backend Deliverables:**
  - Admin Order Fulfillment pipeline (`processing -> packed -> shipped -> delivered`), carrier & tracking number updates (strictly decoupled from `paymentStatus`), shipping notification emails, and COD cash-collection settlement confirmation (`POST /admin/orders/:id/cod-collect`, recording `confirmedBy`, `confirmedAt`, `collectedAmount`, blocking duplicate settlement with `409`, audit logged).
  - Partial/full Refund orchestration via `IPaymentProvider` (for activated online gateways like Paymob/Fawry where supported, plus audited manual refund recording for InstaPay manual / COD) with optional restocking and LMS enrollment revocation.
  - Async PDF Invoice generation (`generateOrderInvoicePdf`).
  - Full Admin Coupon CRUD & redemption analytics.
- **Frontend Deliverables:**
  - Admin Orders Workspace (status tabs, fulfillment drawer, tracking entry, COD settlement modal capturing collected amount & confirmation note, refund modal with enrollment revocation toggle, invoice download).
  - Admin Coupons Manager.
- **Definition of Done:** Refunding a course order optionally suspends/revokes enrollment and certificate; COD settlement transitions physical order payment to `paid` only once (recording confirmer, timestamp, amount, and audit trail; second settlement attempt returns `409`); customer receives tracking & invoice PDF.

---

## Phase 7 — Unified Admin Dashboard, Analytics, Reports & Settings
**Goal:** Deliver centralized executive visibility, operational reporting, and dynamic platform configuration.

- **Backend Deliverables:**
  - `analytics` (Admin Overview KPIs in EGP, Commerce analytics, LMS analytics, Instructor-scoped academic/course analytics — instructor payouts out of scope for V1, nightly `analytics_daily_snapshots` rollup worker).
  - `reports` (filterable tabular reports + async CSV/PDF export worker with time-limited download URLs; instructor reports cover enrollments/completions/ratings only in V1).
  - `settings` (multi-group Zod-validated configuration including EGP-only V1 currency, configurable tax subject to legal/tax requirements, Admin-configurable shipping zones/flat rates/free-shipping threshold, independent per-method payment activation toggles, onboarding status indicators, manual InstaPay instructions, and method-specific reservation TTLs — with zero secrets in DB, Redis cache invalidation, and `audit_logs` viewer).
- **Frontend Deliverables:**
  - Unified Admin Overview Dashboard (KPI cards, Course vs. Hardware revenue charts, pending orders, low-stock alerts, pending course approvals).
  - Analytics Deep-Dive tabs (Commerce & LMS) + Instructor Analytics page.
  - Reports Generator & Export History table.
  - Multi-tab Admin Settings & Audit Log Viewer.
- **Definition of Done:** Dashboard loads in < 300ms using indexed aggregations/rollups; CSV/PDF exports stream asynchronously without blocking API requests; every setting change appears in Audit Logs.

---

## Phase 8 — Security Hardening, Performance Tuning & Production Readiness
**Goal:** Audit, load-test, and harden the entire platform for production launch.

- **Deliverables:**
  - Automated E2E test suite (Playwright) covering Guest -> Cart -> Checkout -> Webhook -> Course Player -> Quiz -> Certificate -> Admin Fulfillment.
  - Security audit checklist: OWASP API Top 10 verification, rate-limit tuning, CSP headers, dependency vulnerability scan, secret redaction check, verification that `mock` payment provider is hard-disabled in production and no payment secrets exist outside environment variables.
  - Pre-Production Commercial, Banking & Merchant Onboarding Runbook: verify bank terms of service and applicable commercial/tax requirements before production use of manual InstaPay or tax collection (personal InstaPay accounts are not automatically permitted for commercial payments); staged activation checklist for enabling **Paymob** (cards, Vodafone Cash, mobile wallets), **Fawry Accept** (reference codes / outlet cash), **Bunny Stream** production video delivery, and future authorized **InstaPay** merchant QR / Request-to-Pay (plus future **Bosta** courier integration post-V1) once commercial registration, tax card, and merchant accounts are obtained.
  - Database query profiling (`explain()`) confirming zero `COLLSCAN` on hot paths.
  - Frontend bundle analysis (Lighthouse Performance/Accessibility >= 90).
  - Production Dockerfiles, CI/CD workflow, backup/restore runbook, and environment deployment guide.
- **Definition of Done:** All CI checks green, zero high/critical security findings, load test meets p95 < 200ms target.
