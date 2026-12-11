# 02 — System Architecture

## 1. Architectural Philosophy

We adopt a **Modular Monolith** backend inside a **TypeScript Monorepo**, paired with a **Single-Page Application (SPA)** frontend built with React, Vite, Tailwind CSS, React Router, and TanStack Query.

### Why Modular Monolith (Not Microservices on Day 1)?
- **Domain Cohesion:** Checkout spans **Cart, Inventory, Coupons, Orders, Payments, and LMS Enrollments**. In a modular monolith, cross-module coordination uses strongly typed in-process service interfaces and MongoDB multi-document ACID transactions without distributed saga overhead.
- **Operational Simplicity:** Single CI/CD pipeline, unified logging/tracing, and low infrastructure cost during early growth.
- **Future Extractability:** Each domain module owns its own Mongoose models, repositories, services, and Zod schemas. Modules communicate through explicit service/event contracts—never by querying another module's Mongoose model directly—making extraction into standalone services clean if traffic scales independently (e.g., Video/LMS vs. E-Commerce).

---

## 2. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Layer (Browser / Mobile Web)"]
        WebApp["React SPA (Vite + TypeScript + Tailwind)\nStorefront | LMS Player | Instructor Studio | Admin Dashboard"]
    end

    subgraph Edge["Edge & Delivery Layer"]
        CDN["CDN / WAF / TLS Termination"]
        VideoCDN["Video Hosting & HLS CDN\n(Local Dev First -> Planned Production: Bunny Stream)"]
        ObjStorage["Object Storage (S3 / R2)\nPublic Media + Private Bucket for Payment Receipts & Submissions"]
    end

    subgraph Backend["Backend Application Tier (Node.js + Express + TypeScript)"]
        APIGateway["Express App\nHelmet | CORS | Rate Limiter | Request ID | Auth & RBAC"]
        subgraph DomainModules["Domain Modules (Modular Monolith)"]
            IAM["IAM Module\nUsers, Auth, Roles"]
            LMS["LMS Module\nCourses, Sections, Lessons, Progress,\nQuizzes, Assignments, Certificates"]
            Commerce["Commerce Module\nProducts, Categories, Variants,\nInventory, Cart, Coupons, Orders"]
            Billing["Payments Module\nUnified Provider Registry, Webhooks & Manual Review"]
            AdminOps["Admin & Intelligence\nAnalytics, Reports, Settings, Audit"]
        end
        EventBus["Internal Domain Event Bus\n(order.paid, course.completed, stock.low)"]
        Worker["Background Worker Process\n(BullMQ / Cron)\nReservation Expiry, Emails, PDFs, Reports"]
    end

    subgraph Data["Data & Cache Layer"]
        Mongo["MongoDB Replica Set\n(Primary + Secondaries for ACID Transactions)"]
        Redis["Redis\nRate Limits, Cache, Job Queues, Token Blacklist"]
    end

    subgraph External["External Integrations"]
        PaymentGW["External Payment Gateways (Post-Onboarding)\nPaymob (Cards, Vodafone Cash, Wallets) | Fawry Accept\nFuture: Authorized InstaPay QR / RTP"]
        EmailSvc["Transactional Email\n(Resend / Postmark / SES)"]
    end

    WebApp --> CDN
    CDN --> APIGateway
    WebApp -.->|"Signed HLS Stream"| VideoCDN
    WebApp -.->|"Presigned Direct Upload / Download"| ObjStorage

    APIGateway --> DomainModules
    DomainModules --> EventBus
    EventBus --> Worker

    DomainModules --> Mongo
    DomainModules --> Redis
    Worker --> Mongo
    Worker --> Redis

    Billing <-->|"API + Signed Webhooks"| PaymentGW
    LMS <-->|"Upload Tokens + Transcode Webhooks"| VideoCDN
    DomainModules --> ObjStorage
    Worker --> EmailSvc
```

---

## 3. Backend Layered Architecture (Per Module)

Every backend domain module enforces strict separation of concerns across 5 layers:

```mermaid
flowchart LR
    Req["HTTP Request"] --> MW["Middleware\n(Auth, RBAC, Zod Validate, RateLimit)"]
    MW --> Ctrl["Controller\n(Parse req, call service, format res)"]
    Ctrl --> Svc["Service\n(Business Rules, Transactions, Events)"]
    Svc --> Repo["Repository\n(Mongoose Queries, Projections, Indexes)"]
    Repo --> DB[("MongoDB")]
    Svc --> Ext["External Adapters\n(Payment, Video, Storage, Email)"]
```

| Layer | Responsibility | Strictly Prohibited |
|---|---|---|
| **Routes (`*.routes.ts`)** | Wire HTTP verbs, paths, auth/RBAC guards, rate limiters, and Zod validation middleware | Business logic or DB access |
| **Validators (`*.schema.ts`)** | Zod schemas (imported from `packages/shared` where reusable) validating `body`, `query`, and `params` | Side effects |
| **Controller (`*.controller.ts`)** | Thin HTTP adapter: extract validated DTO + `req.user`, invoke service, return standardized JSON envelope | Direct Mongoose queries, complex branching |
| **Service (`*.service.ts`)** | Domain logic, invariants, authorization ownership checks (ABAC), transaction orchestration, emitting domain events | Direct `req`/`res` HTTP objects |
| **Repository (`*.repository.ts`)** | Encapsulate Mongoose queries, `.lean()`, pagination helpers, atomic updates, session passing | HTTP awareness, cross-domain orchestration |
| **Adapters (`providers/`)** | Pluggable interfaces (`IPaymentProvider`, `IVideoProvider`, `IStorageProvider`, `IEmailProvider`) | Coupling business rules to a single vendor SDK |

---

## 4. Frontend Architecture (React + Vite + TypeScript)

The frontend uses a **single React SPA** partitioned into **4 lazy-loaded route surfaces** sharing one design system, auth context, and typed API client:

```mermaid
flowchart TD
    Root["App Shell (Providers: QueryClient, Auth, I18n ar/en RTL/LTR, Theme, Toast)"]
    Root --> Public["Public / Storefront Surface\nHome, Catalog, Product Details, Course Catalog, Cart, Certificate Verify"]
    Root --> Learner["Student & Customer Portal (/learn, /account)\nCourse Video Player, Quizzes, Assignments, Certificates, My Orders, Addresses"]
    Root --> Instructor["Instructor Studio (/instructor)\nCourse Builder, Video Uploads, Quiz Editor, Assignment Grading, Course Analytics"]
    Root --> Admin["Unified Admin Dashboard (/admin)\nKPI Overview, Users/Roles, Courses, Products/Variants, Inventory, Orders, Coupons, Reports, Settings"]
```

### Frontend State Management Strategy
| State Type | Tool | Usage |
|---|---|---|
| **Server State** | **TanStack Query (v5)** | All API reads/mutations, caching, stale-while-revalidate, infinite lists, optimistic cart updates, query key factories |
| **URL / Navigation State** | **React Router (v6/v7)** | Route params, search/filter/sort/pagination query params (shareable URLs), protected route guards |
| **Form State** | **React Hook Form + Zod (`@hookform/resolvers`)** | Reuses exact Zod schemas from `packages/shared` for instant client validation matching server validation |
| **Global Client UI State** | **Lightweight React Context / Zustand** | Auth access token (in-memory), guest cart token, theme/sidebar state, active toast notifications |

> **Code Splitting, Bundle Isolation & Bilingual RTL/LTR:** Admin Dashboard (`recharts`, heavy data tables) and Instructor Studio (rich text / curriculum builders) are strictly lazy-loaded via `React.lazy()` so Storefront and Student bundles remain fast and lean. All 4 surfaces support **Arabic (`ar`, RTL) and English (`en`, LTR)** from Day 1 using Tailwind logical properties (`ms-*`, `me-*`, `ps-*`, `pe-*`) and dynamic `<html dir="rtl|ltr">`.

---

## 5. Critical End-to-End Flows

### 5.1 Unified Checkout, Payment & Fulfillment Flow

The payment subsystem is designed for the project's **foundation stage** (prior to commercial registration, tax card, or approved merchant accounts). No external payment gateway is assumed to be approved or active at launch. Every provider and individual payment method is isolated behind a unified `IPaymentProvider` contract and controlled by a **`PaymentProviderRegistry`** that intersects:
1. **Admin Settings Activation Flags** (each payment method toggled independently).
2. **Environment Credential Readiness** (`provider.isConfigured()` checks required environment variables — secrets are never stored in MongoDB).
3. **Cart Domain Eligibility Rules** (e.g., `cod` is strictly filtered out and server-rejected whenever `cart.hasDigitalItems === true`).

#### Supported Payment Providers & Methods

| Provider | Payment Method Code | Mode / Availability | Notes & Constraints |
|---|---|---|---|
| `paymob` | `paymob_card` | Online Hosted / Tokenized *(post-onboarding)* | Credit/debit cards via Paymob. Disabled until merchant onboarding & env credentials are active. |
| `paymob` | `paymob_vodafone_cash` | Online Mobile Wallet *(post-onboarding)* | **Preferred integration path for Vodafone Cash** when supported and activated via Paymob (avoids duplicate standalone Vodafone Cash integrations). |
| `paymob` | `paymob_mobile_wallet` | Online Mobile Wallets *(post-onboarding)* | Other supported mobile wallets via Paymob, subject to merchant activation. |
| `fawry` | `fawry_reference_code` | Offline Outlet Reference *(post-onboarding)* | Generates Fawry Accept reference code for cash payment at Fawry outlets; confirmed asynchronously via signed Fawry webhook. |
| `instapay` | `instapay_manual` | Manual Bank Transfer *(foundation-stage workflow)* | Customer submits transaction reference + optional private receipt; stays `pending` until Admin independently verifies against an authoritative bank statement/account record. **Screenshots are supporting evidence only, never sufficient proof by themselves.** Using a personal InstaPay account for commercial payments is **not** automatically permitted (bank terms & commercial requirements must be verified before production). Extensible to future authorized merchant QR or Request-to-Pay (`instapay_qr` / `instapay_rtp`). |
| `cod` | `cod` | Cash on Delivery *(foundation-ready)* | **Physical products only (`hasDigitalItems === false`)**; never permitted for digital courses or Course + Hardware bundles. **Never marked `paid` at creation**; marked `paid` only after confirmed cash collection (recording confirmer, timestamp, and amount; duplicate settlement blocked). |
| `mock` | `mock` | Dev / Test Only | Hard-disabled when `NODE_ENV === 'production'`. |

#### Gateway Payment Flow (Paymob / Fawry Accept — Post-Onboarding)

```mermaid
sequenceDiagram
    actor User
    participant Web as React Web
    participant API as Checkout & Payments Service
    participant Inv as Inventory Service
    participant DB as MongoDB (Txn)
    participant GW as Payment Gateway (Paymob / Fawry)
    participant LMS as Enrollment Service

    User->>Web: Select Active Method & Click "Pay Now" (Idempotency-Key)
    Web->>API: POST /api/v1/checkout/session
    API->>API: Validate method enabled, env-ready & cart-eligible (no COD for digital)
    API->>DB: Start Transaction
    API->>API: Re-verify prices, coupons, duplicate enrollments
    API->>Inv: Atomic Reserve Physical Stock (method-aware TTL)
    API->>DB: Create Order (paymentStatus: pending) + PaymentTransaction (pending)
    API->>DB: Commit Transaction
    API->>GW: Create Payment Intention / Fawry Reference (Server-to-Server)
    GW-->>API: paymentKey / redirectUrl / fawryReferenceCode
    API->>DB: Update PaymentTransaction (processing or pending w/ referenceCode)
    API-->>Web: Return safe client payload + orderId

    User->>GW: Complete Payment (Hosted UI / Wallet OTP / Fawry Outlet)
    Note over Web,API: Frontend return redirect is UX-only — NEVER confirms payment.<br/>Web polls GET /api/v1/orders/:id/payment-status.
    GW->>API: POST /api/v1/webhooks/payments/:provider (Signed Raw Body)
    API->>API: Verify Cryptographic Signature + Server-Side Status Check
    API->>DB: Start Transaction
    API->>DB: Insert PaymentEvent (unique provider+eventId -> idempotent)
    API->>DB: Guard Order not already paid -> Mark PaymentTransaction & Order = paid
    API->>Inv: Convert Reserved Stock -> Sold Deduction (Ledger, once)
    API->>LMS: Idempotent Upsert Active Enrollments for Course/Bundle items (once)
    API->>DB: Increment Coupon Usage & Clear User Cart
    API->>DB: Commit Transaction
    API-->>GW: 200 OK
    Note over API: Emit async events -> Confirmation Email, Invoice PDF, Low-Stock Alert
```

#### Manual InstaPay & Physical-Only COD Flows (Foundation-Ready)

1. **Manual InstaPay (`instapay_manual` — Foundation-Stage Workflow):**
   - *Compliance Note:* Using a personal InstaPay account for commercial payments is **not** automatically permitted; applicable bank terms and commercial/regulatory requirements must be verified before production use.
   - Checkout creates `Order` (`paymentStatus: 'pending'`) + `PaymentTransaction` (`status: 'pending'`, `manualReview.reviewStatus: 'awaiting_submission'`), reserving physical stock for a configurable extended TTL and returning safe recipient transfer instructions.
   - Customer completes the transfer outside the platform. If uploading an optional receipt, the customer requests a **short-lived presigned PUT URL** (`POST /api/v1/payments/:id/manual-receipt-upload-url`) targeting **private object storage** (enforcing ownership, MIME allowlist, and size limits — **no public receipt URLs**), then submits the **transaction reference** and optional `receiptStorageKey` (`POST /api/v1/payments/:id/manual-submission`).
   - Submitting a reference/receipt moves `manualReview.reviewStatus` to `'pending_review'` while **`Order.paymentStatus` and `PaymentTransaction.status` remain `'pending'`** — screenshots/receipts are supporting evidence only, never sufficient proof by themselves, and no course enrollment or order fulfillment occurs automatically.
   - An Admin accesses any optional receipt via a **short-lived signed download URL** (`GET /api/v1/payments/:id/manual-receipt-download-url`), **independently verifies the transfer against an authoritative bank statement or account record**, and calls `POST /api/v1/admin/payments/:id/verify` (`approve` or `reject`). Approval runs the atomic MongoDB confirmation transaction (marking `paid`, deducting reserved stock, granting idempotent course enrollments, writing `AuditLog`); rejection marks the transaction `failed`, releases reserved stock, and records the rejection reason in `AuditLog`.
2. **Cash on Delivery (`cod` — Physical-Only):**
   - Server enforces `hasDigitalItems === false`; any cart containing a course or course+hardware bundle rejects `cod` with `422 COD_NOT_ALLOWED_FOR_DIGITAL`.
   - **Never marked `paid` at creation:** Upon checkout, `Order` enters `paymentStatus: 'pending'` and `fulfillmentStatus: 'processing'`, keeping payment state strictly independent from warehouse fulfillment and delivery state (`processing -> packed -> shipped -> delivered`).
   - Only after actual cash collection is confirmed does an Admin call `POST /api/v1/admin/orders/:id/cod-collect` (with `Idempotency-Key`), recording **who** confirmed collection (`confirmedBy`), **when** (`confirmedAt`), and the **amount** collected (`collectedAmount`) inside `PaymentTransaction.codSettlement` + `AuditLog`, transitioning `paymentStatus` to `'paid'`. Conditional DB guards (`paymentStatus === 'pending' && codSettlement === null`) prevent duplicate COD settlement (`409 PAYMENT_ALREADY_CONFIRMED`). Delivery refusal cancels the order and restocks inventory.

### 5.2 Protected Video Upload & Playback Flow

```mermaid
sequenceDiagram
    actor Instructor
    actor Student
    participant Web as React Web
    participant API as Video & LMS Service
    participant Vid as Video Provider (HLS CDN)
    participant DB as MongoDB

    Note over Instructor,Vid: Upload & Transcoding
    Instructor->>Web: Select lesson video file
    Web->>API: POST /api/v1/videos/upload-intent (lessonId)
    API->>Vid: Request Direct Upload URL / Video Asset ID
    API->>DB: Save VideoAsset (status: uploading)
    API-->>Web: Return Direct Upload URL + Asset ID
    Web->>Vid: Direct Resumable Upload (bypasses Node.js)
    Vid->>API: Webhook: video.ready (HLS master playlist, duration, thumbnail)
    API->>DB: Update VideoAsset (status: ready) & Lesson duration

    Note over Student,Vid: Protected Playback
    Student->>Web: Open Lesson Player
    Web->>API: GET /api/v1/lessons/:id/playback-token
    API->>DB: Verify Active Enrollment OR Lesson.isFreePreview
    API->>API: Generate Short-Lived Signed HLS URL (TTL 15-30m)
    API-->>Web: { playbackUrl, captions, lastPositionSec }
    Web->>Vid: Stream Encrypted HLS Segments
    Web->>API: PATCH /api/v1/progress/lessons/:id (heartbeat every 15s)
```

---

## 6. Security Architecture

1. **Authentication & Session Security:**
   - Passwords hashed with **Argon2id** (fallback bcrypt cost 12).
   - **Access Token (JWT, 15m TTL):** Signed with RS256/HS256, stored **in memory only** on the React client (never `localStorage`, mitigating XSS token theft).
   - **Refresh Token (Opaque random 256-bit / JWT, 7–30d TTL):** Stored in `HttpOnly`, `Secure`, `SameSite=Lax` cookie scoped to `/api/v1/auth/refresh`.
   - **Refresh Token Rotation + Reuse Detection:** Each refresh issues a new token pair and invalidates the old token hash in MongoDB/Redis. Reusing an already-rotated token revokes the entire token family immediately.
2. **Authorization (Defense in Depth):**
   - Route-level `requireAuth` + `requirePermission('courses:update')` middleware.
   - Service-level ABAC checks (`course.instructorId.equals(actor.id) || actor.hasRole('admin')`).
3. **API Hardening:**
   - `helmet()` with strict security headers, HSTS, and Content Security Policy.
   - Explicit CORS origin allowlist (`CORS_ORIGINS` env var).
   - Tiered rate limiting (strict on `/auth/login`, `/auth/forgot-password`, `/checkout`, `/coupons/validate`; moderate on public reads).
   - Zod `.strict()` / strip unknown keys on all payloads (prevents mass assignment and NoSQL `$gt`/`$ne` operator injection).
   - File uploads validated by extension, size limit, and binary magic bytes; uploaded directly to object storage via presigned PUT URLs.
4. **Secrets & Environment Configuration:**
   - All environment variables validated at startup with a Zod `env.ts` schema—the server **fails fast** on boot if any required secret or connection string is missing or malformed.
   - Payment gateway credentials (Paymob API key, HMAC secret, Integration IDs; Fawry Merchant Code & Security Key; future InstaPay merchant API keys) are stored **strictly in environment variables** (never in MongoDB `settings` or client bundles). They are treated as optional during the foundation stage, and the server refuses to activate any gateway payment method whose required environment variables are missing.
5. **Payment Security & Verification Integrity:**
   - **Never trust frontend payment-success callbacks:** Redirect URLs/query parameters only trigger a read-only server status check (`GET /orders/:id/payment-status`).
   - **Server-side verification only:** Online payments confirm exclusively via raw-body cryptographic webhook signature verification (e.g., Paymob HMAC-SHA512, Fawry SHA-256) and/or server-to-server gateway status verification.
   - **Private Receipt Upload Security:** Optional InstaPay receipts are stored exclusively in **private object storage** (zero public-read buckets or public receipt URLs; only private `receiptStorageKey` values are persisted). Upload and download rely on **short-lived signed URLs** issued only after strict **file ownership / Admin authorization checks**, enforcing MIME-type allowlists (`.png`, `.jpg`, `.webp`, `.pdf`), binary magic-byte validation, and per-file size caps. Untrusted uploaded files are served from an isolated storage domain with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`, and **never** trigger automatic payment confirmation.
   - **PCI-DSS SAQ-A:** Zero raw card PAN/CVV ever touches the Express API or MongoDB.

---

## 7. Caching, Background Jobs & Observability

### Caching Strategy (Redis — with Graceful Fallback)
- **Read-Through Cache (Short TTL 60–300s):** Public category tree, featured products/courses, global `Settings` document. Explicitly invalidated on Admin mutation.
- **Rate Limiting & Distributed Locks:** Sliding window rate limits and short locks on inventory/report generation.

### Background Jobs (Worker Service)
| Job | Trigger / Schedule | Purpose |
|---|---|---|
| `releaseExpiredReservations` | Cron every 2 minutes | Releases unpaid checkout stock reservations past their method-specific `reservationExpiresAt` (short TTL for online intents; extended configurable TTL for expired Fawry reference codes and unsubmitted manual InstaPay orders) and marks orders `cancelled` |
| `sendTransactionalEmail` | Event-driven (retries w/ backoff) | Welcome, email verification, password reset, order receipt, shipping update, certificate earned |
| `generateOrderInvoicePdf` | On `order.paid` | Renders branded PDF invoice and stores in Object Storage |
| `generateCertificatePdf` | On `course.completed` | Renders verifiable PDF certificate with QR code and stores in Object Storage |
| `exportAdminReport` | On Admin request | Streams large MongoDB aggregation pipelines to CSV/PDF without blocking HTTP workers |
| `aggregateDailyAnalytics` | Nightly cron | Pre-computes daily KPI rollups (`AnalyticsDailySnapshot`) for sub-50ms dashboard charts |

### Observability
- **Structured Logging:** `pino` JSON logs with `requestId`, `userId`, `route`, `statusCode`, and `durationMs` (PII/tokens automatically redacted).
- **Audit Logging:** Dedicated `AuditLog` collection capturing sensitive mutations (role edits, settings changes, manual inventory adjustments, manual InstaPay payment approvals/rejections, COD settlement confirmations, refunds, certificate revocations).
- **Health Checks:** `GET /api/v1/health/live` (process alive) and `GET /api/v1/health/ready` (MongoDB + Redis connectivity).

---

## 8. Deployment & Infrastructure Topology

- **Local Development:** `docker-compose.yml` running **MongoDB (Single-Node Replica Set)** (required for multi-document ACID transactions), **Redis**, and **Mailpit** (local email catcher) alongside Vite HMR and `tsx watch`.
- **Production Deployment:**
  - **Frontend (`apps/web`):** Static Vite build deployed to CDN (Cloudflare Pages / Vercel / S3 + CloudFront).
  - **Backend API (`apps/api`):** Containerized Node.js (Docker) running 2+ stateless replicas behind a Load Balancer (AWS ECS / Railway / Render / Kubernetes).
  - **Worker Process:** Separate container from the same backend image running `node dist/worker.js` so heavy PDF/report jobs never starve API request latency.
  - **Database:** Managed **MongoDB Atlas** (Replica Set M10+ with automated backups and point-in-time recovery).
  - **Cache/Queues:** Managed **Redis** (Upstash / AWS ElastiCache / Redis Cloud).
  - **Storage & Video:** S3 / Cloudflare R2 (separate public media & private receipt/submission buckets) + **Bunny Stream** (planned production HLS provider; local development video adapter first).
