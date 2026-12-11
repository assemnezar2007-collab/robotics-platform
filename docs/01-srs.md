# 01 — Software Requirements Specification (SRS)

## 1. Introduction

### 1.1 Purpose
This document specifies the functional and non-functional requirements for a production-ready **Educational (LMS) and Hardware E-Commerce Platform** specializing in **Electronics, Embedded Systems, IoT, and Robotics**, powered by a **Unified Admin Dashboard**.

### 1.2 Target Domain & Product Vision
Learners in embedded systems and robotics rarely learn from video alone—they need development boards, sensors, actuators, test equipment, schematics, and firmware labs. Conversely, hardware buyers often abandon kits because they lack structured guidance.

This platform unifies both worlds:
1. **Complete LMS:** Structured technical courses, interactive quizzes, hands-on lab assignments, protected video streaming, downloadable engineering resources (datasheets, schematics, firmware), progress tracking, and verifiable certificates.
2. **Complete E-Commerce Store:** Categorized electronic components, modules, development kits, robotics chassis, variants/SKUs, real-time inventory management, persistent cart, coupons, multi-method checkout, and order fulfillment tracking.
3. **Cross-Domain Synergy:** Courses link directly to required/recommended store kits; users can buy courses, physical hardware, or **Course + Kit Bundles** in a single unified checkout flow.
4. **Unified Admin Dashboard:** Centralized operational control over catalog, curriculum, users/roles, inventory, orders, payments, coupons, reports, analytics, and platform settings.

### 1.3 Business Stage & Commercial Constraints
- **Foundation Stage:** The project is currently in its foundation stage. There is **no commercial registration, tax card, or approved merchant payment account** available yet.
- **Zero-Assumption Onboarding Architecture:** The platform must **not** assume that any external payment gateway (such as Paymob or Fawry Accept) is currently approved, configured, or activated. All payment providers and individual payment methods must be designed for seamless future merchant onboarding and independent activation via configuration and environment variables.
- **Pre-Merchant Operability:** Prior to merchant gateway activation, the system must support foundation-stage checkout flows via **Admin-verified manual InstaPay bank transfers** and **physical-only Cash on Delivery (COD)**, while keeping gateway adapters cleanly abstracted and disabled until commercial onboarding completes.
- **Manual InstaPay Compliance Constraint:** Using a personal InstaPay account for commercial payments is **not** automatically permitted. Applicable bank terms of service, InstaPay rules, and commercial/regulatory requirements **must be verified before production use**.
- **Agreed V1 Scope Decisions:** Currency is **EGP only** in V1 (piasters); tax is **configurable** and subject to applicable legal and tax requirements before production; video starts with a **local development adapter** targeting **Bunny Stream** in production; **instructor payouts and revenue sharing are out of scope for V1**; shipping uses **Admin-configurable zones, flat rates, and free-shipping thresholds** (**Bosta** integration may be considered later); new registrations receive **`student` and `customer` roles together**; and the platform supports **Arabic (`ar`, RTL) and English (`en`, LTR)** from Day 1.

---

## 2. User Personas & Roles

| Role | Description | Primary Workflows |
|---|---|---|
| **Guest** | Unauthenticated visitor | Browse courses/previews, browse hardware catalog, read datasheets/specs, manage guest cart (local/session), verify certificate by ID, register/login. |
| **Student** | Authenticated learner | Enroll in free/paid courses, stream lessons, track completion, take quizzes, submit assignments, view feedback/grades, download verifiable certificates, post course reviews. |
| **Customer** | Authenticated buyer | Manage shipping addresses, wishlist, persistent cart, apply coupons, checkout hardware/courses/bundles, track shipments, download invoices, request returns/refunds, review purchased products. |
| **Instructor** | Technical educator / curriculum author | Create & manage own courses/sections/lessons, upload videos & engineering resources, build quizzes & lab assignments, grade student submissions, view own course analytics and student progress. |
| **Admin** | Platform operator / superuser | Full control over users, roles, course approvals, store catalog, inventory adjustments, order fulfillment, refunds, coupons, financial/academic reports, analytics, and global system settings. |

> **Architectural Note:** A single user account can hold multiple roles simultaneously (e.g., `['student', 'customer']` or `['instructor', 'customer']`). See [06-rbac-matrix.md](./06-rbac-matrix.md).

---

## 3. Functional Requirements by Module

### A. Learning Management System (LMS)

#### 3.1 Courses (`FR-CRS`)
- **FR-CRS-01:** Support full CRUD for courses with title, slug, subtitle, rich description, thumbnail, promo video, category, tags, skill level (`beginner`, `intermediate`, `advanced`), hardware domain (`electronics`, `embedded`, `iot`, `robotics`, `pcb`), language, estimated duration, and prerequisites.
- **FR-CRS-02:** Support course lifecycle states: `draft`, `pending_review`, `published`, `archived`. Instructors submit drafts for Admin approval (configurable via Settings).
- **FR-CRS-03:** Support pricing modes: `free`, `paid` (base price + optional sale price).
- **FR-CRS-04:** Link courses to **Required Hardware** and **Recommended Hardware** (references to `Product` / `ProductVariant` with quantities), enabling one-click "Add Kit to Cart".
- **FR-CRS-05:** Support course search, filtering (domain, level, price, rating, hardware platform like ESP32/STM32/ROS2), sorting, and public syllabus preview.
- **FR-CRS-06:** Support course ratings & verified-student reviews (only enrolled students meeting minimum progress threshold can review).

#### 3.2 Sections (`FR-SEC`)
- **FR-SEC-01:** Organize each course into ordered sections (modules/chapters) with title, learning objectives, and display order (`sortOrder`).
- **FR-SEC-02:** Support drag-and-drop / bulk reordering of sections within a course.
- **FR-SEC-03:** Cascade or safely guard deletion when sections contain lessons with active student progress.

#### 3.3 Lessons (`FR-LSN`)
- **FR-LSN-01:** Support multiple lesson types: `video`, `article` (Markdown + code blocks + circuit images), `quiz`, `assignment`, `resource_pack`.
- **FR-LSN-02:** Allow marking specific lessons as `isFreePreview: true` so Guests can watch sample content.
- **FR-LSN-03:** Attach downloadable technical resources per lesson: PDF datasheets, KiCad schematics, BOM CSVs, starter firmware ZIPs, GitHub repo links.
- **FR-LSN-04:** Support optional drip/prerequisite gating (e.g., must complete previous lesson or pass section quiz before unlocking next section).
- **FR-LSN-05:** Support reordering lessons within and across sections.

#### 3.4 Video Hosting (`FR-VID`)
- **FR-VID-01:** Abstract video delivery behind `IVideoProvider`, starting with a **local development adapter** first and targeting **Bunny Stream** as the planned production provider. Direct client-to-provider upload using presigned upload URLs / TUS resumable uploads ensures large 1080p/4K lab recordings never bottleneck the Node.js server.
- **FR-VID-02:** Asynchronous transcoding pipeline producing adaptive bitrate HLS streams (360p, 720p, 1080p), thumbnails, and duration metadata via webhook callbacks.
- **FR-VID-03:** Protected playback via short-lived signed playback URLs/tokens issued only after verifying active enrollment (or `isFreePreview`) and domain/referrer restrictions.
- **FR-VID-04:** Track video playback telemetry (last watched timestamp for resume, max watched percentage for completion rules, playback speed preferences, captions/subtitles support).

#### 3.5 Enrollment (`FR-ENR`)
- **FR-ENR-01:** Instant self-enrollment for free courses.
- **FR-ENR-02:** Automatic enrollment triggered reliably upon confirmed payment of a paid course or course+hardware bundle.
- **FR-ENR-03:** Admin manual enrollment / revocation (e.g., scholarships, institutional cohorts, refund revocations).
- **FR-ENR-04:** Track enrollment status (`active`, `completed`, `suspended`, `refunded`), access expiration (lifetime default or time-limited), and source (`direct_free`, `order`, `admin_grant`, `bundle`).

#### 3.6 Progress (`FR-PRG`)
- **FR-PRG-01:** Track per-lesson status (`not_started`, `in_progress`, `completed`), video watch position (`lastPositionSec`), watched percentage, and completion timestamp.
- **FR-PRG-02:** Compute and cache aggregate course completion percentage (`completedRequiredLessons / totalRequiredLessons`) on the `Enrollment` document for fast dashboard rendering.
- **FR-PRG-03:** Enforce configurable completion criteria (e.g., >= 85% video watched, quiz passed, assignment approved) before marking a course completed and unlocking certificate issuance.

#### 3.7 Quizzes (`FR-QIZ`)
- **FR-QIZ-01:** Support question types: `single_choice`, `multiple_choice`, `true_false`, `numeric_tolerance` (ideal for electronics calculations like Ohm's law, RC filter cutoff frequency, ADC resolution), and `short_answer`.
- **FR-QIZ-02:** Configure time limits, passing score percentage, maximum attempts, question shuffling, and when to reveal explanations/correct answers.
- **FR-QIZ-03:** Server-side grading only—never expose `isCorrect` flags to the client during an active attempt.
- **FR-QIZ-04:** Persist full `QuizAttempt` history with answers, score, pass/fail status, timestamps, and time taken.

#### 3.8 Assignments (`FR-ASG`)
- **FR-ASG-01:** Instructors define practical hardware/embedded lab assignments with instructions, rubric criteria, max score, passing score, allowed submission types (`file_upload`, `repo_url`, `text_report`, `demo_video_url`), and optional due date offset.
- **FR-ASG-02:** Students submit work (e.g., firmware ZIP, schematic PDF, breadboard demo video link, lab report) and can view submission status (`submitted`, `under_review`, `graded`, `resubmission_requested`).
- **FR-ASG-03:** Instructors review submissions via a dedicated grading queue, assign rubric scores, write technical feedback, and either pass or request resubmission.

#### 3.9 Certificates (`FR-CRT`)
- **FR-CRT-01:** Automatically generate a unique, immutable certificate upon meeting all course completion requirements.
- **FR-CRT-02:** Each certificate includes a unique verification code (e.g., `CERT-2026-XXXXXX`), student name, course title, instructor name, completion date, and QR code pointing to a public verification endpoint.
- **FR-CRT-03:** Render downloadable PDF certificates (server-generated or queued worker) and provide a public `/verify/:certificateCode` page for employers/institutions.
- **FR-CRT-04:** Admin ability to revoke a certificate (e.g., plagiarism or refunded enrollment) with revocation reason reflected on the verification page.

---

### B. Hardware E-Commerce Store

#### 3.10 Products (`FR-PRD`)
- **FR-PRD-01:** Support physical hardware products, hardware kits, and digital/physical **Bundles** (linking a hardware kit + a course).
- **FR-PRD-02:** Store rich hardware metadata: brand/manufacturer, part number (MPN), SKU, short/full description, gallery images, datasheet PDF URL, pinout image, key-value technical specifications (`voltage`, `mcu`, `interfaces`, `flash`, `dimensions`, `weightGrams`), RoHS/CE tags, and compatibility tags.
- **FR-PRD-03:** Support product statuses: `draft`, `active`, `out_of_stock`, `archived`.
- **FR-PRD-04:** Cross-link products to related courses ("Learn how to build with this kit").
- **FR-PRD-05:** Full-text search, faceted filtering (category, brand, price range, availability, technical specs like MCU/voltage), sorting, and verified-buyer product reviews.

#### 3.11 Categories (`FR-CAT`)
- **FR-CAT-01:** Hierarchical category trees supporting both `product` categories (e.g., Microcontrollers -> ESP32 / STM32 / Arduino; Sensors -> IMU / Lidar / Environmental; Robotics -> Motors / Chassis) and `course` categories (e.g., Embedded C, PCB Design, IoT Cloud, ROS2 Robotics).
- **FR-CAT-02:** Use materialized path (`ancestors` / `path`) for fast subtree queries and breadcrumbs without recursive joins.
- **FR-CAT-03:** Prevent deleting categories with active products/courses unless reassigned.

#### 3.12 Variants (`FR-VAR`)
- **FR-VAR-01:** Support products with multiple configurable variants (e.g., `Headers: Unsoldered | Pre-soldered`, `Flash: 4MB | 16MB`, `Pack Size: 1pc | 10pcs`, `Edition: Basic Kit | Pro Kit`).
- **FR-VAR-02:** Each variant has its own unique `sku`, `barcode`, `price`, `compareAtPrice`, `costPrice` (for profit reports), `weightGrams`, `attributes` map, `images`, and dedicated `inventory` record.
- **FR-VAR-03:** Single-SKU products seamlessly use a default single variant behind the scenes so cart, checkout, and inventory logic stays completely uniform.

#### 3.13 Cart (`FR-CRT-EC`)
- **FR-CART-01:** Support mixed carts containing **physical product variants**, **digital courses**, and **bundles**.
- **FR-CART-02:** Guest carts persist via browser storage / anonymous `cartToken` cookie and automatically **merge** into the user's database cart upon login/registration.
- **FR-CART-03:** Real-time validation of item availability, stock limits, course duplicate-enrollment prevention (block adding an already-enrolled course), and current pricing.
- **FR-CART-04:** Support applying/removing coupon codes with live subtotal, discount, shipping estimate, tax estimate, and grand total preview.

#### 3.14 Checkout (`FR-CHK`)
- **FR-CHK-01:** Multi-step validated checkout:
  1. Contact & Shipping Address (skipped automatically if cart is 100% digital courses).
  2. Shipping Method Selection (for physical items).
  3. Coupon & Order Summary Review.
  4. Payment Method Selection & Payment Initialization — dynamically displays only currently enabled, environment-ready, and cart-eligible payment methods (e.g., **Cash on Delivery is hidden and server-blocked whenever the cart contains any digital course or course+hardware bundle**).
- **FR-CHK-02:** Re-validate all prices, stock quantities, coupon eligibility, payment method eligibility, and enrollment eligibility strictly on the server before creating an order/payment transaction.
- **FR-CHK-03:** Reserve physical inventory for a configurable method-aware TTL during active checkout (e.g., 15–30 minutes for instant online gateway intents; configurable extended window for Fawry reference codes or pending manual InstaPay verification) so concurrent buyers cannot oversell the last item.
- **FR-CHK-04:** Enforce idempotency keys (`Idempotency-Key` header) on checkout submission to prevent duplicate orders on network retry or double-click.

#### 3.15 Orders (`FR-ORD`)
- **FR-ORD-01:** Persist immutable **Order Line Item Snapshots** (product/course title, SKU, attributes, unit price, tax, discount allocated) so future catalog edits never alter historical orders or invoices.
- **FR-ORD-02:** Separate **Payment Status** (`pending`, `processing`, `paid`, `failed`, `cancelled`, `partially_refunded`, `refunded`) strictly from **Fulfillment Status** (`unfulfilled`, `processing`, `packed`, `shipped`, `delivered`, `fulfilled_digital`, `cancelled`, `returned`). Digital items are enrolled and marked fulfilled **strictly upon server-confirmed `paid` status** (via verified gateway webhook/query or Admin manual verification — never on frontend callbacks or unverified receipt uploads). Physical-only COD orders are **never marked `paid` at creation**; fulfillment and delivery progress independently while `paymentStatus` remains `pending` until actual cash collection is confirmed.
- **FR-ORD-03:** Track full order status timeline/audit log, selected payment method, courier name, tracking number, and downloadable PDF invoice.
- **FR-ORD-04:** Support order cancellation (auto-releasing stock before shipment) and partial/full refund workflows (with optional LMS enrollment revocation for refunded courses).

#### 3.16 Inventory (`FR-INV`)
- **FR-INV-01:** Track per-variant inventory fields: `onHand` (physical warehouse stock), `reserved` (held by active checkouts/unshipped orders), `available` (`onHand - reserved`), `lowStockThreshold`, and `warehouseLocation` (bin/shelf code).
- **FR-INV-02:** Every stock change writes an immutable `InventoryMovement` ledger entry (`restock`, `reservation`, `reservation_release`, `sale_deduction`, `return_restock`, `damage_writeoff`, `manual_adjustment`) with actor ID, reference order ID, and reason.
- **FR-INV-03:** Trigger automated low-stock alerts in the Admin Dashboard when `available <= lowStockThreshold`.
- **FR-INV-04:** Background expiration job automatically releases expired checkout reservations back to `available`.

#### 3.17 Coupons (`FR-CPN`)
- **FR-CPN-01:** Support discount types: `percentage`, `fixed_amount`, `free_shipping`.
- **FR-CPN-02:** Support applicability scopes: `all`, `courses_only`, `products_only`, `specific_categories`, `specific_courses`, `specific_products`.
- **FR-CPN-03:** Enforce constraints: validity window (`startsAt`, `expiresAt`), minimum order amount, max discount cap (for percentage), global usage limit, per-user usage limit, and first-order-only flag.
- **FR-CPN-04:** Atomically record coupon redemptions to prevent race-condition abuse of single-use codes.

#### 3.18 Payments (`FR-PAY`)
- **FR-PAY-01 (Unified Abstraction & Independent Activation):** Implement a unified payment-provider abstraction (`IPaymentProvider`) with configurable, **independently activatable** payment methods. No third-party payment gateway is assumed to be approved or active during the foundation stage; gateway methods remain disabled until commercial onboarding is completed and server-side credentials are configured.
- **FR-PAY-02 (Paymob — Future Merchant Activation):** Support Paymob integration for:
  - Credit/debit cards (`paymob_card`).
  - **Vodafone Cash** (`paymob_vodafone_cash`) — **preferred integration path** for Vodafone Cash when supported and activated by Paymob; avoid building duplicate standalone Vodafone Cash integrations for the same payment method.
  - Other supported Egyptian/regional mobile wallets (`paymob_mobile_wallet`), subject to merchant onboarding and activation.
- **FR-PAY-03 (Fawry Accept — Future Merchant Activation):** Support Fawry Accept (`fawry_reference_code`) generating a time-limited Fawry reference code for cash payment at Fawry outlets, subject to merchant onboarding and activation.
- **FR-PAY-04 (InstaPay — Manual Verification First, Extensible Later):**
  - Initially support **manual bank-transfer submission** (`instapay_manual`) as a foundation-stage payment workflow: the customer transfers funds to the platform's configured recipient details and submits the **transaction reference** plus an **optional receipt** file.
  - **Commercial & Banking Limitation:** Using a personal InstaPay account for commercial payments is **not** automatically permitted; applicable bank terms and commercial/regulatory requirements **must be verified before production use**.
  - Payment **must remain `pending`** until an Administrator **independently verifies the transaction against an authoritative bank statement or account record** and explicitly approves the submission.
  - **Screenshots and uploaded receipts are supporting evidence only** — never sufficient proof by themselves, and must never trigger automatic payment confirmation.
  - **Secure Receipt Storage:** Optional receipt files must be uploaded to **private object storage** (never public URLs) via **short-lived signed upload/download URLs**, enforcing file size and MIME-type/magic-byte validation, strict ownership/Admin authorization checks, and safe untrusted-file handling (`Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`).
  - Keep the `instapay` provider architecture extensible for future authorized merchant QR or Request-to-Pay (RTP) API integration without redesigning Checkout or Orders.
- **FR-PAY-05 (Cash on Delivery — Physical Only):** Support Cash on Delivery (`cod`) strictly for **physical hardware orders (`hasDigitalItems === false`)**. COD must **never** be available for digital courses or Course + Hardware bundles containing digital courses (enforced in both method discovery and server-side checkout validation). COD orders must **not** be marked `paid` at creation; `paymentStatus` stays separate from fulfillment/delivery status and transitions to `paid` **only after actual cash collection is confirmed**, recording **who** confirmed collection, **when**, and the **amount** collected, while preventing duplicate COD settlement.
- **FR-PAY-06 (Lifecycle States & Server-Side Verification):** Track payment lifecycle states (`pending`, `processing`, `paid`, `failed`, `cancelled`, `partially_refunded`, `refunded`) where appropriate across `PaymentTransaction` and `Order`. Verify all online payments strictly **server-side** (via signed webhooks and/or server-to-server gateway status APIs) — **never trust frontend payment-success redirect callbacks**.
- **FR-PAY-07 (Idempotency & Duplicate Protection):** Enforce cryptographic webhook signature verification and idempotent event deduplication (`PaymentEvent` unique by `(provider, providerEventId)`), duplicate-payment protection (blocking double capture or reuse of submitted transaction references), and atomic transactional guards that prevent **duplicate course enrollment** and **duplicate order fulfillment**.
- **FR-PAY-08 (Safe Storage & Secret Isolation):** Store full `PaymentTransaction` records (provider intent/transaction IDs, reference codes, amounts, currency, fees, masked method summary, status, failure diagnostics, sanitized provider metadata) — **never** store raw card PAN/CVV (PCI-DSS SAQ-A via hosted/tokenized fields). Keep all gateway API keys, HMAC secrets, and merchant credentials **strictly in environment variables** (never in MongoDB or frontend bundles).
- **FR-PAY-09 (Manual Payment Review & Audit Trail):** Provide an Admin Manual Payment Review workflow for `instapay_manual` submissions (approve/reject with mandatory reason/notes) and COD settlement confirmation, recording every state transition and reviewer action in an immutable `AuditLog` and `Order.statusHistory`.

---

### C. Unified Administration, Identity & Intelligence

#### 3.19 Users (`FR-USR`)
- **FR-USR-01:** Registration (email + password, email verification, automatically assigning `['student', 'customer']` roles together), login, logout, password reset via time-limited signed token, refresh token rotation, and account session management ("Log out all devices").
- **FR-USR-02:** User profile management: avatar, bio, technical headline, social/GitHub links, saved shipping addresses, and notification preferences.
- **FR-USR-03:** Instructor onboarding workflow (application or Admin promotion) with public instructor profile page.
- **FR-USR-04:** Admin user management: search/filter users, inspect enrollments & order history, suspend/reactivate accounts, reset sessions.

#### 3.20 Roles (`FR-ROL`)
- **FR-ROL-01:** Support the 5 core roles (`guest`, `student`, `customer`, `instructor`, `admin`) with fine-grained permission sets stored and enforced consistently across API and UI.
- **FR-ROL-02:** Admin ability to assign/revoke roles on user accounts with audit logging (preventing self-demotion of the last Admin).
- **FR-ROL-03:** Enforce both RBAC (role permissions) and ABAC (resource ownership — e.g., an Instructor can only edit their own courses and grade submissions for their own courses).

#### 3.21 Analytics (`FR-ANL`)
- **FR-ANL-01:** **Unified Executive Overview (Admin):** Gross Merchandise Value (GMV), Course Revenue vs. Hardware Revenue split, Net Revenue, Average Order Value (AOV), Active Students, Enrollment Conversion Rate, Pending Orders, Low-Stock SKU count.
- **FR-ANL-02:** **LMS Analytics (Admin & Instructor-scoped):** Course enrollments over time, lesson drop-off funnel, average quiz scores, assignment grading SLA, completion rates, certificate issuance trends.
- **FR-ANL-03:** **E-Commerce Analytics (Admin):** Sales trends by period, top-selling products/kits, cart abandonment indicators, coupon ROI, order fulfillment turnaround time, gross margin estimates (`revenue - costPrice`).

#### 3.22 Reports (`FR-RPT`)
- **FR-RPT-01:** Generate filterable tabular reports with CSV and PDF export:
  - Sales & Revenue Report (by date range, product vs. course, payment method, tax collected)
  - Inventory Valuation & Stock Movement Report
  - Course Enrollment & Completion Report
  - Student Assessment & Certificate Issuance Report
  - Coupon Usage & Discount Impact Report
  - Instructor Performance Report *(course enrollments, completion rates, and ratings only in V1; instructor payouts and revenue sharing are out of scope for V1)*
- **FR-RPT-02:** Large report exports execute asynchronously and notify/provide a time-limited download link so API requests never time out.

#### 3.23 Settings (`FR-SET`)
- **FR-SET-01:** Centralized Admin Settings organized by domain tab:
  - **General:** Platform name, logo, support email, timezone, default language & bilingual **Arabic (`ar`, RTL) / English (`en`, LTR)** toggles, maintenance mode.
  - **Commerce:** **EGP-only currency in V1**, configurable tax rate/mode *(subject to applicable legal and tax requirements before production)*, Admin-configurable shipping zones, flat rates, and free-shipping threshold *(Bosta integration may be considered later)*, method-specific checkout reservation TTLs (online vs. Fawry reference / manual InstaPay), COD eligibility rules (physical-only enforced unconditionally).
  - **LMS:** Require admin approval for instructor courses, minimum video watch % for lesson completion, certificate template branding, max upload size.
  - **Payments & Integrations:** Independently enable/disable individual payment methods (`paymob_card`, `paymob_vodafone_cash`, `paymob_mobile_wallet`, `fawry_reference_code`, `instapay_manual`, `cod`), view merchant onboarding/credential readiness status, configure manual InstaPay recipient transfer instructions and reference expiry windows (all API secrets, HMAC keys, and merchant credentials live strictly in environment variables / secret manager, never in DB or client responses).
  - **Security & Notifications:** SMTP/email sender settings, password policy, login rate limits.
- **FR-SET-02:** Every settings mutation records an audit log entry (`who`, `when`, `before`, `after`).

---

## 4. Non-Functional Requirements (NFRs)

| Category | Requirement | Target / Mechanism |
|---|---|---|
| **Performance** | API latency (p95 read endpoints) | < 200ms with proper MongoDB indexing and lean projections |
| **Performance** | Frontend First Contentful Paint (FCP) | < 1.5s via Vite route-level code splitting & optimized assets |
| **Scalability** | Horizontal API scaling | Stateless Express instances (JWT + externalized Redis/Mongo session & job state) |
| **Availability** | Uptime & graceful degradation | 99.9% target; health/readiness probes (`/health/live`, `/health/ready`); graceful shutdown |
| **Security** | Authentication & Authorization | Argon2id/bcrypt password hashing, short-lived JWT access tokens (15m), HttpOnly rotating refresh tokens, strict RBAC/ABAC middleware |
| **Security** | Input & Transport Protection | Strict Zod schemas on all inputs, Helmet CSP/HSTS headers, CORS allowlist, rate limiting, Mongo query sanitization, file magic-byte validation |
| **Security** | Payment Compliance | PCI-DSS SAQ-A (tokenized client SDKs; zero card data touching backend) |
| **Data Integrity** | Financial & Inventory Accuracy | Integer minor units (cents/piasters) for all monetary fields; MongoDB transactions for checkout, stock reservation, and order confirmation |
| **Observability** | Logging & Auditing | Structured JSON logging (`pino`) with correlation `requestId`; immutable audit logs for admin, financial, and inventory mutations |
| **Maintainability** | Code Quality & Testing | Strict TypeScript (`strict: true`), ESLint + Prettier, unit/integration test coverage >= 80% on core domain services (pricing, inventory, auth, enrollment) |
| **Accessibility** | WCAG Compliance | WCAG 2.1 AA semantics, keyboard navigation, ARIA labels, accessible video player captions |
| **Responsive UI & Localization** | Multi-device & Bilingual RTL/LTR | Mobile-first Tailwind CSS layout supporting phones, tablets, and desktop workstations with full **Arabic (`ar`, RTL) and English (`en`, LTR)** support from Day 1 |

---

## 5. Core Cross-Domain Business Rules

1. **Money Precision (EGP-Only in V1):** V1 operates exclusively in **EGP**, with all prices, discounts, shipping costs, taxes, and refunds stored as **integers in piasters** (`EGP 499.50 -> 49950`) to eliminate IEEE-754 floating-point rounding errors.
2. **Server-Authoritative Totals:** Client-submitted prices or discount amounts are ignored; totals are always recomputed server-side from database records at checkout.
3. **Zero Overselling:** Checkout cannot proceed unless `inventory.onHand - inventory.reserved >= quantity` inside an atomic database operation.
4. **Duplicate Enrollment & Duplicate Fulfillment Prevention:** A user with an `active` or `completed` enrollment in Course X cannot repurchase Course X individually (or receive a duplicate enrollment from a bundle—bundle checkout flags/adjusts appropriately). Payment confirmation executes atomically and idempotently so neither course enrollment nor physical stock deduction/fulfillment can ever be triggered twice for the same order.
5. **Server-Verified Payments & Non-Auto-Confirmed Manual Transfers:** Frontend payment-success redirect callbacks are never trusted to confirm an order. Online payments require server-side cryptographic webhook verification or server-to-server status verification; manual InstaPay submissions remain `pending` until explicitly verified by an Admin (never confirmed automatically from an uploaded screenshot).
6. **Physical-Only COD Enforcement:** Cash on Delivery (`cod`) is strictly restricted to physical-only orders and is never permitted for digital courses or Course + Hardware bundles.
7. **Immutable Historical Records:** Orders, PaymentTransactions, PaymentEvents, Certificates, InventoryMovements, and AuditLogs are append-only/snapshot-based; editing or soft-deleting a Product or Course must never corrupt historical records.
8. **Hardware-Course Linking:** Soft-deleting a hardware product marks its link on courses as unavailable without breaking course rendering.
