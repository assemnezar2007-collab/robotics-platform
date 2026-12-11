# 08 — Technical Risks & Mitigations

A production LMS + Hardware E-Commerce platform sits at the intersection of **financial transactions**, **physical warehouse concurrency**, **protected video delivery**, and **complex multi-role access control**. Below are the highest-impact technical risks and our engineered mitigations.

---

## Risk Matrix Summary

| ID | Risk Area | Likelihood | Impact | Severity |
|---|---|---|---|---|
| R-01 | Hardware inventory overselling under concurrent checkouts | High | Critical | **Critical** |
| R-02 | Duplicate charges, forged frontend callbacks, or duplicate fulfillment/enrollments from flaky webhooks | Medium | Critical | **Critical** |
| R-03 | Video piracy / unauthorized access to paid course videos | High | High | **High** |
| R-04 | Client-side price, coupon, or quiz tampering | High | Critical | **Critical** |
| R-05 | Token theft (XSS) & broken role/ownership authorization (IDOR/BOLA) | Medium | Critical | **Critical** |
| R-06 | MongoDB schema/performance degradation as analytics & logs grow | Medium | High | **High** |
| R-07 | Abandoned checkouts, unpaid Fawry codes, or unsubmitted manual transfers locking scarce hardware stock | High | High | **High** |
| R-08 | Large file uploads (4K videos, firmware ZIPs, PDFs) exhausting Node.js memory | High | High | **High** |
| R-09 | Catalog edits corrupting historical orders, invoices, or certificates | Medium | High | **High** |
| R-10 | Payment gateway lock-in, duplicate wallet integrations, or premature merchant coupling | Medium | Medium | **Medium** |
| R-11 | Malicious file uploads in student lab assignments or manual payment receipts (malware, polyglots, path traversal) | Medium | High | **High** |
| R-12 | Mixed cart / bundle edge cases (already-enrolled courses, partial refunds, COD on digital) | High | Medium | **Medium** |
| R-13 | Fraudulent or duplicate manual InstaPay transfer submissions & screenshot forgery | High | Critical | **Critical** |
| R-14 | Unapproved/misconfigured payment gateways activated pre-onboarding or credential leakage | Medium | High | **High** |

---

## Detailed Risks & Engineered Solutions

### R-01 — Inventory Overselling Under Concurrent Checkouts
- **Scenario:** Two customers try to buy the last STM32 Robotics Kit at the exact same millisecond. Naive `read -> check -> update` logic allows both to succeed, resulting in `-1` stock.
- **Solution:**
  1. Perform atomic conditional updates inside a MongoDB transaction:
     ```ts
     Inventory.findOneAndUpdate(
       { variantId, $expr: { $gte: [{ $subtract: ['$onHand', '$reserved'] }, qty] } },
       { $inc: { reserved: qty } },
       { session, new: true }
     )
     ```
  2. If `null` is returned, abort the transaction immediately and return `409 INSUFFICIENT_STOCK`.
  3. Record every reservation/deduction in an immutable `inventory_movements` ledger for full reconciliation.

### R-02 — Webhook Retries, Forged Frontend Callbacks, Out-of-Order Events & Duplicate Fulfillment
- **Scenario:** User double-clicks "Pay Now", tampers with a frontend `?success=true` redirect URL, or Paymob/Fawry delivers the same payment confirmation webhook 3 times—risking spoofed confirmations, duplicate orders, double stock deduction, or duplicate course enrollments.
- **Solution:**
  1. **Never trust frontend payment-success callbacks:** Redirect URLs are purely UX hints; the frontend only polls `GET /api/v1/orders/:id/payment-status`. There is no client-callable endpoint to confirm payment.
  2. Require an `Idempotency-Key` UUID header on `POST /checkout/session`, `POST /payments/:id/manual-submission`, `POST /admin/payments/:id/verify`, `POST /admin/orders/:id/cod-collect`, and `POST /admin/orders/:id/refund`, backed by **partial unique indexes** (`partialFilterExpression` on non-empty string keys) on `orders` and `payment_transactions`.
  3. Verify cryptographic webhook signatures (e.g., Paymob HMAC-SHA512, Fawry SHA-256) strictly against raw request body buffers and verify payment status server-side.
  4. Insert into `payment_events` with a unique index on `(provider, providerEventId)` **inside the same MongoDB transaction** as order confirmation, stock deduction, and enrollment creation. Duplicate webhook deliveries hit duplicate-key gracefully and return `200 OK` without re-executing side effects.
  5. Guard transitions with `Order.paymentStatus !== 'paid'` and a **partial unique index** `(provider, providerTransactionId)` (`partialFilterExpression: { providerTransactionId: { $type: 'string', $gt: '' } }`) on `payment_transactions` to prevent duplicate payment capture and duplicate fulfillment without colliding on `null`/missing references; use idempotent `upsert` with unique compound index `(userId, courseId)` on `enrollments` to prevent duplicate course enrollment.

### R-03 — Unauthorized Video Access & Bandwidth Abuse
- **Scenario:** Non-enrolled users share direct MP4 links or scrape lesson videos; or routing video streams through Node.js crashes the API server.
- **Solution:**
  1. Never host or proxy raw videos through Express. Use an HLS streaming provider (`IVideoProvider`) with AES-128/DRM segment encryption.
  2. `GET /lessons/:lessonId/playback` strictly verifies active `Enrollment` (or `isFreePreview`) before minting a **short-lived signed HLS token (15–30 min TTL)** bound to allowed referrer domains.
  3. Disable right-click/direct download attributes and monitor abnormal token-minting rates per user via Redis rate limiting.

### R-04 — Client-Side Price, Coupon & Quiz Answer Tampering
- **Scenario:** Attacker modifies checkout payload prices to `$0.01`, reuses a single-use coupon across parallel requests, or inspects network responses to extract quiz answers.
- **Solution:**
  1. Checkout endpoints accept only `{ items: [{ itemType, variantId/courseId, quantity }], couponCode, addressId, shippingMethodCode }`—**never** prices or totals. All math runs server-side in integer minor units.
  2. Coupon usage limits are enforced with atomic conditional `$inc` (`usedCount < maxTotalUses`) + `coupon_redemptions` checks inside the checkout/capture transaction.
  3. Quiz retrieval endpoints (`GET /quizzes/:id/take`) use explicit projection/DTO serialization that strips `isCorrect`, `numericAnswer`, and `explanation`; grading executes exclusively on the server.

### R-05 — XSS Token Theft & Broken Object-Level Authorization (IDOR / BOLA)
- **Scenario:** An XSS bug steals JWTs from `localStorage`, or Instructor A calls `PATCH /courses/<instructorB_courseId>` to hijack Instructor B's course.
- **Solution:**
  1. Store Access JWTs **in JavaScript memory only**; store Refresh Tokens in `HttpOnly`, `Secure`, `SameSite=Lax` cookies with rotation and reuse-detection family revocation.
  2. Enforce dual-layer authorization: RBAC middleware (`requirePermission`) + mandatory service-layer ownership checks (`actor.id === resource.ownerId || actor.hasRole('admin')`).
  3. Sanitize all rich Markdown/HTML descriptions (course descriptions, lesson articles, assignment reports) with DOMPurify/sanitize-html before rendering.
  4. Include automated negative authorization tests (testing 401/403 across all 5 roles) in CI.

### R-06 — MongoDB Query & Analytics Performance Degradation
- **Scenario:** Running heavy aggregation pipelines across millions of `orders`, `lesson_progress`, and `inventory_movements` documents on every Admin Dashboard load slows down live customer checkouts.
- **Solution:**
  1. Enforce explicit compound indexes for every query path (verified via `explain()` in Phase 8).
  2. Use `.lean()` and strict field projections on all read queries.
  3. Pre-aggregate historical dashboard KPIs nightly into `analytics_daily_snapshots`, combining pre-computed history with only today's lightweight live delta.
  4. Offload large CSV/PDF report exports to the separate `worker.ts` process using MongoDB cursors (`batchSize`) rather than loading full datasets into memory.

### R-07 — Abandoned Checkouts, Unpaid Fawry Codes & Unsubmitted Manual Transfers Locking Scarce Hardware Stock
- **Scenario:** Bots or distracted shoppers initiate checkouts, generate Fawry reference codes they never pay at an outlet, or open manual InstaPay orders without transferring funds—locking limited robotics kits indefinitely.
- **Solution:**
  1. Assign every pending checkout order a method-aware `reservationExpiresAt` timestamp (configurable in Settings: e.g., **15–30 minutes** for instant online Paymob intents, and a bounded **24–48 hour** window for Fawry reference codes and unsubmitted manual InstaPay orders).
  2. Run a scheduled `releaseExpiredReservations` worker job every 2 minutes that finds expired `pending` orders, transitions them to `cancelled`, and atomically decrements `inventory.reserved` with an `inventory_movements` entry (`reservation_release`).
  3. Rate-limit `POST /checkout/session` and cap concurrent open `pending` physical orders per user/IP to prevent reservation-exhaustion DoS attacks.

### R-08 — Large Media & Engineering File Uploads Blocking Node.js
- **Scenario:** Multiple instructors uploading 2 GB 1080p lab videos or students uploading 100 MB firmware archives through Express multipart middleware triggers Out-Of-Memory (OOM) crashes.
- **Solution:**
  1. Use **Direct-to-Storage Presigned Upload URLs** (S3/R2 for images, datasheets, assignment files; TUS/Direct Upload URLs for Video CDN).
  2. Express only authorizes the upload, generates the time-limited/size-limited presigned URL, and records metadata on completion—zero file bytes stream through Node.js.

### R-09 — Catalog Edits Corrupting Historical Orders & Certificates
- **Scenario:** An Admin deletes an old Arduino kit or changes a course title/price, breaking old invoices, accounting reports, or previously issued student certificates.
- **Solution:**
  1. Persist **immutable snapshots** on `orders.items[]`, `orders.shippingAddress`, `orders.couponSnapshot`, and `certificates` (`recipientName`, `courseTitle`, `instructorName`) at the moment of creation.
  2. Use **soft deletes (`deletedAt`)** on Products, Variants, Courses, Categories, and Users.

### R-10 — Payment Gateway Lock-In, Duplicate Integrations & Premature Merchant Coupling
- **Scenario:** At the foundation stage, no commercial registration, tax card, or approved merchant account exists yet; hardcoding a single gateway blocks launch, while integrating Vodafone Cash separately from Paymob introduces duplicate maintenance and reconciliation bugs. Similarly, upgrading InstaPay later from manual verification to authorized QR / Request-to-Pay could force checkout rewrites.
- **Solution:**
  1. Isolate all third-party integrations behind unified TypeScript interfaces (`IPaymentProvider`, `IVideoProvider`, `IStorageProvider`, `IEmailProvider`) and a `PaymentProviderRegistry`.
  2. Support independent activation per payment method so foundation-ready methods (`instapay_manual`, physical-only `cod`) run immediately while `paymob` (`paymob_card`, `paymob_vodafone_cash`, `paymob_mobile_wallet`) and `fawry` (`fawry_reference_code`) activate cleanly post-onboarding without modifying Checkout or Order services.
  3. Route **Vodafone Cash** through **Paymob** when supported and activated—explicitly prohibiting duplicate standalone Vodafone Cash integrations.
  4. Keep the `instapay` provider abstraction extensible so future authorized merchant QR or Request-to-Pay (`instapay_qr` / `instapay_rtp`) plugs in alongside or replaces `instapay_manual` without schema or checkout redesign.

### R-11 — Malicious File Uploads & Receipt Exposure (Student Assignments & Manual Payment Receipts)
- **Scenario:** A user uploads an executable disguised as a `.pdf` or `.zip`, uploads an SVG containing embedded `<script>` tags as a lab submission or manual InstaPay receipt, or guesses/shares a public URL to view another customer's bank receipt.
- **Solution:**
  1. **Private Object Storage & No Public Receipt URLs:** Store all manual payment receipts in a **private object-storage bucket/prefix** (storing only `receiptStorageKey` in MongoDB — never public URLs). Mint **short-lived signed upload (`PUT`) and download (`GET`) URLs** only after strict **file ownership (`paymentTransaction.userId === actor.id`) or Admin authorization checks**.
  2. **Strict Validation:** Restrict allowed MIME types & extensions per upload context (assignments: `.pdf`, `.zip`, `.png`, `.jpg`, `.ino`, `.c`, `.h`, `.kicad_sch`; manual payment receipts: strictly `.png`, `.jpg`, `.jpeg`, `.webp`, `.pdf` — zero SVG/HTML/executables), enforce strict per-file size limits (e.g., 5 MB for receipts) in presigned upload policies, and validate binary magic bytes.
  3. **Safe Untrusted-File Serving:** Serve all user-uploaded files from a **separate isolated storage domain** with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff` so untrusted content can never execute inline on the main application origin.

### R-12 — Mixed Cart, Bundle & COD Settlement Edge Cases
- **Scenario:** A user already owns Course A and tries to buy a "Course A + ESP32 Kit Bundle"; selects **Cash on Delivery (COD)** for a cart containing a digital course; or an operator accidentally settles a COD order twice or marks it paid before cash is collected.
- **Solution:**
  1. **Physical-Only COD Policy:** Hide `cod` in `GET /payments/methods` AND unconditionally reject `paymentMethod: 'cod'` on the server (`422 COD_NOT_ALLOWED_FOR_DIGITAL`) whenever `cart.hasDigitalItems === true` (including standalone courses and Course + Hardware bundles).
  2. **COD State Separation & Duplicate Settlement Prevention:** Never mark COD orders `paid` at creation (`paymentStatus: 'pending'`, separate from `fulfillmentStatus`). Only mark `paid` via `POST /admin/orders/:id/cod-collect` after actual cash collection is confirmed, recording `confirmedBy`, `confirmedAt`, and `collectedAmount` in `codSettlement` + `AuditLog`, with atomic guards (`paymentStatus === 'pending' && codSettlement === null`) rejecting duplicate settlement (`409 PAYMENT_ALREADY_CONFIRMED`).
  3. **Duplicate Course Check:** Cart & checkout services check active `enrollments` and block adding an already-owned course (for bundles, clearly warn the user they already own the included course and offer the standalone hardware kit instead).
  4. **Partial Refunds:** Order items track individual `fulfillmentStatus` and `refundedAmount`, allowing Admin to refund a returned sensor without revoking the accompanying course (or explicitly toggle course revocation when refunding a course/bundle).

### R-13 — Fraudulent/Duplicate Manual InstaPay Submissions, Screenshot Forgery & Banking Compliance
- **Scenario:** A malicious buyer edits an InstaPay screenshot in an image editor or re-submits a legitimate past InstaPay transaction reference across multiple orders; or the platform accepts live commercial payments into a personal InstaPay account without verifying bank terms and commercial regulations.
- **Solution:**
  1. **Bank Terms & Commercial Compliance Gate:** Using a personal InstaPay account for commercial payments is **not** automatically permitted; applicable bank terms of service and commercial/regulatory requirements **must be verified before production use**.
  2. **Authoritative Bank Verification & Zero Auto-Confirmation:** Uploading a receipt or submitting a transaction reference **never** marks an order `paid` or grants course enrollment. Screenshots and receipts are **supporting evidence only**, never sufficient proof by themselves; `paymentStatus` remains strictly `pending` (`manualReview.reviewStatus: 'pending_review'`) until an Admin **independently verifies the transfer against an authoritative bank statement or account record**.
  3. **Duplicate Reference Rejection (Partial Unique Index):** Enforce a **partial unique compound index** on `(provider, manualReview.transactionReference)` with `partialFilterExpression: { 'manualReview.transactionReference': { $type: 'string', $gt: '' } }` (not a sparse compound index, since `provider` is always present), rejecting reused references with `409 DUPLICATE_PAYMENT_REFERENCE` while allowing multiple pending orders with `null`/missing references.
  4. **Mandatory Audit Trail:** Every manual approval or rejection requires an authenticated Admin calling `POST /api/v1/admin/payments/:id/verify` with an `Idempotency-Key` and records `reviewedBy`, `reviewedAt`, `reviewNote`/`rejectionReason`, and an immutable `AuditLog` entry.
  5. **Private Receipt Storage:** Optional receipts are stored strictly in private object storage with short-lived signed upload/download URLs and ownership/Admin authorization checks (zero public URLs; see R-11).

### R-14 — Premature Gateway Activation & Payment Credential Leakage
- **Scenario:** Before commercial registration, tax card, and merchant KYC are completed, an operator enables Paymob or Fawry in Admin Settings without valid credentials—breaking checkout—or pastes API keys/HMAC secrets into MongoDB `settings`, or leaves the `mock` payment provider reachable in production.
- **Solution:**
  1. **Environment-Only Secrets:** All gateway credentials (Paymob API key, HMAC secret, Integration IDs; Fawry Merchant Code & Security Key; future InstaPay API keys) live **exclusively in environment variables** validated by `env.ts`—never in MongoDB `settings`, `payment_transactions.rawMetadata`, logs, or frontend bundles.
  2. **Dual Activation Gate:** A gateway payment method is offered at checkout only if **both** its Admin Settings flag is enabled **and** `provider.isConfigured()` confirms required server-side environment variables are present.
  3. **Production Mock Guard:** Hard-block registration and invocation of the `mock` payment provider whenever `NODE_ENV === 'production'`.
