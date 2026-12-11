# 05 — API Architecture

## 1. REST Design Standards

- **Base Path & Versioning:** `/api/v1/...` (URI versioning enables non-breaking future v2 evolution).
- **Content-Type:** `application/json; charset=utf-8` (except webhook raw body verification and multipart/presigned file transfers).
- **Date & Money Format:**
  - All timestamps in **ISO-8601 UTC** (`2026-12-11T12:00:00.000Z`).
  - All monetary values in **integer minor units** — **EGP piasters only in V1** (`currency: "EGP"`).
- **Localization:** Clients may pass `Accept-Language: ar | en` for localized validation/error messages and bilingual catalog fields (Arabic RTL & English LTR supported from Day 1).
- **Idempotency:** Mutating financial/order endpoints (`POST /checkout/session`, `POST /payments/:id/manual-submission`, `POST /admin/payments/:id/verify`, `POST /admin/orders/:id/cod-collect`, `POST /admin/orders/:id/refund`) require an `Idempotency-Key` UUID header.

---

## 2. Standard Response & Error Envelopes

### Success Response
```json
{
  "success": true,
  "data": { "id": "675a...", "title": "STM32 Bare-Metal Mastery" },
  "meta": {
    "requestId": "req_01JEX..."
  }
}
```

### Paginated List Response
```json
{
  "success": true,
  "data": [ ... ],
  "meta": {
    "requestId": "req_01JEX...",
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 148,
      "totalPages": 8,
      "hasNext": true,
      "hasPrev": false
    }
  }
}
```

### Error Response
```json
{
  "success": false,
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Only 2 units available for SKU ESP32-S3-DEVKIT-16MB.",
    "details": [
      { "field": "items[0].quantity", "issue": "Requested 5, available 2" }
    ]
  },
  "meta": {
    "requestId": "req_01JEX..."
  }
}
```

### Standard HTTP Status Code Mapping
| Status | Usage | Canonical Codes |
|---|---|---|
| `200 OK` | Successful GET/PATCH/PUT/action | — |
| `201 Created` | Resource created | — |
| `202 Accepted` | Async job queued (report export, video transcode) | — |
| `400 Bad Request` | Malformed request / Zod validation error | `VALIDATION_ERROR`, `INVALID_COUPON` |
| `401 Unauthorized` | Missing, expired, or invalid JWT / webhook signature | `UNAUTHORIZED`, `TOKEN_EXPIRED`, `INVALID_WEBHOOK_SIGNATURE` |
| `403 Forbidden` | Authenticated but lacks RBAC/ABAC permission | `FORBIDDEN`, `NOT_ENROLLED` |
| `404 Not Found` | Resource missing or soft-deleted | `RESOURCE_NOT_FOUND` |
| `409 Conflict` | Duplicate email/SKU/payment ref, already enrolled/paid, insufficient stock | `DUPLICATE_RESOURCE`, `INSUFFICIENT_STOCK`, `ALREADY_ENROLLED`, `DUPLICATE_PAYMENT_REFERENCE`, `PAYMENT_ALREADY_CONFIRMED` |
| `422 Unprocessable` | Valid schema but violates domain state or payment rule | `INVALID_STATE_TRANSITION`, `PAYMENT_METHOD_UNAVAILABLE`, `COD_NOT_ALLOWED_FOR_DIGITAL` |
| `429 Too Many Requests` | Rate limit exceeded | `RATE_LIMITED` |
| `500 Internal Error` | Unexpected server error (sanitized in prod) | `INTERNAL_SERVER_ERROR` |

### Query Parameter Standards
- Pagination: `?page=1&limit=20` (max `limit=100`)
- Sorting: `?sort=-createdAt` (`-` prefix = descending) or `?sort=price`
- Search: `?q=esp32+lidar`
- Filtering: `?domain=embedded&level=intermediate&minPrice=1000&maxPrice=10000&inStock=true`

---

## 3. Complete Endpoint Catalog (`/api/v1`)

### 3.1 System & Health
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/health/live` | Public | Liveness probe |
| `GET` | `/health/ready` | Public | Readiness probe (MongoDB + Redis check) |

### 3.2 Authentication (`/auth`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/auth/register` | Guest | Register account & send email verification |
| `POST` | `/auth/login` | Guest | Authenticate; returns access JWT + sets HttpOnly refresh cookie |
| `POST` | `/auth/refresh` | Cookie | Rotate refresh token & issue fresh access JWT |
| `POST` | `/auth/logout` | Auth | Revoke current refresh session & clear cookie |
| `POST` | `/auth/logout-all` | Auth | Revoke all active sessions for current user |
| `POST` | `/auth/verify-email` | Public | Verify email via signed token |
| `POST` | `/auth/forgot-password` | Guest | Request password reset email (rate-limited, anti-enumeration) |
| `POST` | `/auth/reset-password` | Guest | Set new password using reset token & revoke old sessions |
| `GET` | `/auth/me` | Auth | Current user profile, roles, and resolved permission list |

### 3.3 Users & Roles (`/users`, `/roles`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `PATCH` | `/users/me` | Auth | Update own profile, avatar, bio |
| `PATCH` | `/users/me/password` | Auth | Change password (requires current password) |
| `GET/POST` | `/users/me/addresses` | Auth | List / add saved shipping addresses |
| `PATCH/DELETE` | `/users/me/addresses/:addrId` | Auth | Update / remove shipping address |
| `POST` | `/users/me/instructor-application` | Auth | Apply to become an Instructor |
| `GET` | `/users` | Admin | List/search/filter all users |
| `GET` | `/users/:id` | Admin | Inspect user details, orders, enrollments |
| `PATCH` | `/users/:id/status` | Admin | Suspend or reactivate user account |
| `PUT` | `/users/:id/roles` | Admin | Assign/revoke roles on user (audited) |
| `GET` | `/roles` | Admin | List roles & their permission matrices |
| `PATCH` | `/roles/:code/permissions` | Admin | Update configurable permissions for a role |

### 3.4 Categories (`/categories`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/categories` | Public | List categories (`?type=course\|product&tree=true`) |
| `GET` | `/categories/:slug` | Public | Category details + breadcrumb ancestors |
| `POST` | `/categories` | Admin | Create category |
| `PATCH` | `/categories/:id` | Admin | Update category / move parent |
| `DELETE` | `/categories/:id` | Admin | Soft-delete category (blocked if non-empty) |

### 3.5 Courses, Sections & Lessons (`/courses`, `/sections`, `/lessons`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/courses` | Public | Browse/search/filter published courses |
| `GET` | `/courses/:slug` | Public | Course landing details, public syllabus, required hardware kits, reviews |
| `GET` | `/courses/instructor/mine` | Instructor / Admin | List courses owned by current instructor |
| `POST` | `/courses` | Instructor / Admin | Create draft course |
| `PATCH` | `/courses/:id` | Owner Instructor / Admin | Update course details & hardware links |
| `POST` | `/courses/:id/submit-review` | Owner Instructor | Submit draft for Admin approval |
| `PATCH` | `/courses/:id/status` | Admin | Approve (`published`), reject (`draft`), or archive course |
| `DELETE` | `/courses/:id` | Owner Instructor / Admin | Soft-delete course |
| `POST` | `/courses/:courseId/sections` | Owner Instructor / Admin | Add section |
| `PATCH` | `/sections/:sectionId` | Owner Instructor / Admin | Update section |
| `PATCH` | `/courses/:courseId/sections/reorder` | Owner Instructor / Admin | Bulk reorder sections |
| `DELETE` | `/sections/:sectionId` | Owner Instructor / Admin | Delete section |
| `POST` | `/sections/:sectionId/lessons` | Owner Instructor / Admin | Add lesson |
| `GET` | `/lessons/:lessonId` | Enrolled / Preview / Owner / Admin | Get full lesson content & resources |
| `PATCH` | `/lessons/:lessonId` | Owner Instructor / Admin | Update lesson |
| `PATCH` | `/sections/:sectionId/lessons/reorder` | Owner Instructor / Admin | Reorder lessons |
| `DELETE` | `/lessons/:lessonId` | Owner Instructor / Admin | Delete lesson |
| `GET/POST` | `/courses/:courseId/reviews` | Public (GET) / Enrolled Student (POST) | Read or submit verified course review |

### 3.6 Video Hosting (`/videos`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/videos/upload-intent` | Instructor / Admin | Create video asset & return direct upload URL/token |
| `GET` | `/videos/:assetId/status` | Owner Instructor / Admin | Poll transcoding status |
| `GET` | `/lessons/:lessonId/playback` | Enrolled / Free Preview / Owner / Admin | Issue short-lived signed HLS playback URL + resume position |
| `DELETE` | `/videos/:assetId` | Owner Instructor / Admin | Delete video asset from provider & DB |
| `POST` | `/webhooks/video` | Provider Signed | Receive transcoding completion / failure webhooks |

### 3.7 Enrollments & Progress (`/enrollments`, `/progress`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/courses/:courseId/enroll` | Student | Self-enroll in a free course |
| `GET` | `/enrollments/me` | Student | List my enrolled courses with progress % |
| `GET` | `/enrollments/me/:courseId` | Student | Detailed enrollment & per-lesson progress map |
| `POST` | `/admin/enrollments` | Admin | Manually grant enrollment to a user |
| `PATCH` | `/admin/enrollments/:id/status` | Admin | Suspend / revoke / reactivate enrollment |
| `PATCH` | `/progress/lessons/:lessonId` | Enrolled Student | Update video watch position / mark lesson completed |

### 3.8 Quizzes (`/quizzes`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/lessons/:lessonId/quiz` | Owner Instructor / Admin | Create/attach quiz to lesson |
| `PATCH` | `/quizzes/:quizId` | Owner Instructor / Admin | Update quiz settings & questions |
| `GET` | `/quizzes/:quizId/take` | Enrolled Student | Fetch sanitized quiz (no correct answers) |
| `POST` | `/quizzes/:quizId/attempts` | Enrolled Student | Start timed quiz attempt |
| `POST` | `/quiz-attempts/:attemptId/submit` | Student (Owner) | Submit answers for server-side grading |
| `GET` | `/quizzes/:quizId/attempts/me` | Enrolled Student | View own attempt history & scores |

### 3.9 Assignments (`/assignments`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `POST` | `/lessons/:lessonId/assignment` | Owner Instructor / Admin | Create lab assignment & rubric |
| `PATCH` | `/assignments/:assignmentId` | Owner Instructor / Admin | Update assignment |
| `POST` | `/assignments/:assignmentId/upload-url` | Enrolled Student | Presigned upload URL for firmware/schematic/report file |
| `POST` | `/assignments/:assignmentId/submissions` | Enrolled Student | Submit lab assignment |
| `GET` | `/assignments/:assignmentId/submissions/me` | Enrolled Student | View own submissions & instructor feedback |
| `GET` | `/instructor/submissions` | Instructor / Admin | Grading queue (filter by course, status) |
| `PATCH` | `/submissions/:submissionId/grade` | Course Instructor / Admin | Grade submission with rubric scores & feedback |

### 3.10 Certificates (`/certificates`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/certificates/me` | Student | List earned certificates |
| `POST` | `/courses/:courseId/certificate/claim` | Enrolled Student | Trigger certificate issuance if completion criteria met |
| `GET` | `/certificates/verify/:code` | Public | Public verification endpoint (status, recipient, course, date) |
| `PATCH` | `/admin/certificates/:id/revoke` | Admin | Revoke certificate with reason |

### 3.11 Products, Variants & Inventory (`/products`, `/variants`, `/inventory`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/products` | Public | Search/filter products (category, brand, specs, price, inStock, type) |
| `GET` | `/products/:slug` | Public | Full product details, specs, variants (with stock availability), related courses |
| `POST` | `/products` | Admin | Create product |
| `PATCH` | `/products/:id` | Admin | Update product & technical specs |
| `DELETE` | `/products/:id` | Admin | Soft-delete product |
| `POST` | `/products/:productId/variants` | Admin | Add SKU variant + initialize inventory record |
| `PATCH` | `/variants/:variantId` | Admin | Update variant price, cost, attributes, status |
| `DELETE` | `/variants/:variantId` | Admin | Soft-delete variant |
| `GET` | `/inventory` | Admin | List SKU stock levels (`?lowStockOnly=true`) |
| `POST` | `/inventory/:variantId/adjust` | Admin | Restock, write-off, or manual adjustment (writes ledger) |
| `GET` | `/inventory/:variantId/movements` | Admin | Paginated immutable inventory audit trail |
| `GET/POST` | `/products/:productId/reviews` | Public / Verified Buyer | Read or submit product review |

### 3.12 Cart, Coupons, Checkout, Orders & Payments
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/cart` | Guest / Auth | Get hydrated cart with live prices & stock warnings |
| `POST` | `/cart/items` | Guest / Auth | Add product variant or course to cart |
| `PATCH` | `/cart/items/:itemId` | Guest / Auth | Update quantity (physical items) |
| `DELETE` | `/cart/items/:itemId` | Guest / Auth | Remove item from cart |
| `POST` | `/cart/merge` | Auth | Merge guest cart token into authenticated user cart |
| `POST` | `/cart/coupon` | Guest / Auth | Validate & apply coupon code |
| `DELETE` | `/cart/coupon` | Guest / Auth | Remove coupon |
| `POST` | `/checkout/preview` | Auth | Compute server-authoritative totals (shipping, tax, discounts) & cart-eligible payment methods |
| `GET` | `/payments/methods` | Public / Auth | List currently enabled & env-configured payment methods (filtered by cart contents when authenticated; excludes `cod` if cart has digital courses; includes safe manual InstaPay transfer instructions when active) |
| `POST` | `/checkout/session` | Auth (`Idempotency-Key`) | Validate method eligibility, reserve stock (method-aware TTL), create pending order + payment transaction, initialize provider session/reference |
| `GET` | `/orders/me` | Customer | List my orders |
| `GET` | `/orders/:id` | Owner Customer / Admin | Full order details, payment method/status, shipment tracking, invoice URL |
| `GET` | `/orders/:id/payment-status` | Owner Customer / Admin | Server-authoritative payment status check (used after gateway redirects; frontend callbacks never confirm payment) |
| `POST` | `/orders/:id/cancel` | Owner Customer (if unshipped) / Admin | Cancel order & release stock |
| `POST` | `/payments/:id/manual-receipt-upload-url` | Owner Customer | Verify ownership & pending state, validate MIME allowlist & max size, and issue **short-lived presigned PUT URL** + private `receiptStorageKey` (private object storage; no public URLs) |
| `POST` | `/payments/:id/manual-submission` | Owner Customer (`Idempotency-Key`) | Submit manual InstaPay transaction reference & optional private `receiptStorageKey`; keeps payment `pending` (`manualReview.reviewStatus: pending_review`) until Admin independently verifies against bank records |
| `GET` | `/payments/:id/manual-receipt-download-url` | Owner Customer / Admin | Verify file ownership (`paymentTransaction.userId === actor.id`) or Admin role and mint a **short-lived signed GET URL** (`Content-Disposition: attachment`); never exposes permanent or public receipt URLs |
| `GET` | `/admin/orders` | Admin | List/filter all orders (by paymentStatus, paymentMethod, fulfillmentStatus) |
| `PATCH` | `/admin/orders/:id/fulfillment` | Admin | Update fulfillment status, carrier, tracking number (independent of `paymentStatus`) |
| `POST` | `/admin/orders/:id/cod-collect` | Admin (`Idempotency-Key`) | Confirm actual cash collection for physical-only COD order (`collectedAmount`, optional courier ref/note); records `confirmedBy`, `confirmedAt`, `collectedAmount`, transitions `paymentStatus -> paid` (blocks duplicate settlement with `409 PAYMENT_ALREADY_CONFIRMED`, audit logged) |
| `POST` | `/admin/orders/:id/refund` | Admin (`Idempotency-Key`) | Execute full/partial refund (gateway API or recorded manual refund + optional enrollment revocation) |
| `GET/POST/PATCH/DELETE` | `/admin/coupons` | Admin | Full coupon lifecycle management |
| `GET` | `/admin/payments` | Admin | View payment transactions, provider metadata (sanitized), and webhook event logs |
| `GET` | `/admin/payments/manual-reviews` | Admin | Queue of manual InstaPay submissions filterable by `reviewStatus` (`pending_review`, `approved`, `rejected`) |
| `POST` | `/admin/payments/:id/verify` | Admin (`Idempotency-Key`) | Approve or reject manual InstaPay submission after independent verification against authoritative bank statement/account record, with mandatory audit note (approval atomically confirms payment, deducts stock, and grants enrollments) |
| `POST` | `/webhooks/payments/:provider` | Provider Signed | Cryptographically verified idempotent webhooks (`paymob`, `fawry`, future authorized `instapay`) using raw request body |

#### 3.12.1 Payment API Security & Verification Invariants
- **No Frontend Callback Confirmation:** There is intentionally **no** client-callable endpoint to mark an order or payment as `paid`. Gateway redirect pages only poll `GET /orders/:id/payment-status`.
- **Independent Method Activation:** `POST /checkout/session` rejects disabled or unconfigured gateway methods (`422 PAYMENT_METHOD_UNAVAILABLE`), assuming zero gateways are approved during the foundation stage.
- **Physical-Only COD & Strict Separation of Settlement:** `POST /checkout/session` unconditionally rejects `paymentMethod: 'cod'` with `422 COD_NOT_ALLOWED_FOR_DIGITAL` whenever the cart contains any digital course or course+hardware bundle. COD orders are **never** marked `paid` at creation; `paymentStatus` remains separate from `fulfillmentStatus` until `POST /admin/orders/:id/cod-collect` records who confirmed collection, when, and the collected amount (rejecting duplicate settlement with `409 PAYMENT_ALREADY_CONFIRMED`).
- **Manual InstaPay Limitations & Non-Auto-Confirmation:** Using a personal InstaPay account for commercial payments is **not** automatically permitted (bank terms & commercial requirements must be verified before production). `POST /payments/:id/manual-submission` never transitions `paymentStatus` to `paid`; screenshots/receipts are supporting evidence only, and only an Admin calling `POST /admin/payments/:id/verify` after independently verifying the transaction against an authoritative bank statement/account record can approve payment. Duplicate transaction references are rejected via a MongoDB **partial unique index** with `409 DUPLICATE_PAYMENT_REFERENCE`.
- **Private Receipt Storage & Signed URLs:** Receipts are stored exclusively in private object storage with zero public URLs, strict file size & MIME/magic-byte validation, ownership/Admin authorization checks, short-lived signed upload/download URLs, and safe untrusted-file headers (`Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`).

### 3.13 Analytics, Reports, Settings & Audit (`/analytics`, `/reports`, `/settings`)
| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/analytics/admin/overview` | Admin | Executive KPIs (GMV, course vs. hardware revenue, orders, students, low-stock) |
| `GET` | `/analytics/admin/commerce` | Admin | Sales trends, top products, margin, coupon ROI |
| `GET` | `/analytics/admin/lms` | Admin | Enrollments, completion rates, top courses, certificate metrics |
| `GET` | `/analytics/instructor/overview` | Instructor | Scoped analytics for own courses (enrollments, completion, quiz averages, ratings) |
| `GET` | `/reports/:type` | Admin | Query tabular report (`sales`, `inventory`, `enrollments`, `certificates`, `coupons`, `instructors` — academic/course metrics only in V1; payouts out of scope) |
| `POST` | `/reports/:type/export` | Admin | Queue async CSV/PDF export (`202 Accepted`) |
| `GET` | `/reports/exports` | Admin | List recent report exports & download links |
| `GET` | `/settings/public` | Public | Safe public config (site name, currency, shipping thresholds, enabled payment method display metadata — zero secrets) |
| `GET` | `/admin/settings` | Admin | Full platform settings by group |
| `PATCH` | `/admin/settings/:group` | Admin | Update settings group (Zod validated + audit logged) |
| `GET` | `/admin/audit-logs` | Admin | Filterable security & operational audit log |
