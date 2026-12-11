# 04 — Database Entities & Relationships (MongoDB + Mongoose)

## 1. Data Modeling Principles

1. **Referencing vs. Embedding Strategy:**
   - **Embed** small, tightly bounded subdocuments that are always read/written with their parent and never queried independently (e.g., `User.addresses`, `Course.hardwareRequirements`, `Order.items` snapshots, `Product.specs`, `Quiz.questions` up to ~100 items, `Order.statusHistory`).
   - **Reference (`ObjectId`)** unbounded or independently queried collections (e.g., `Enrollments`, `LessonProgress`, `QuizAttempts`, `AssignmentSubmissions`, `ProductVariants`, `Inventory`, `InventoryMovements`, `Orders`, `PaymentTransactions`, `Reviews`).
2. **Monetary Precision:** Every price, subtotal, discount, tax, cost, and refund amount is stored as an **integer in minor units** — **EGP piasters** in V1 (e.g., `EGP 129.50` = `12950`, currency `'EGP'`).
3. **Soft Deletes & Auditability:** Core business entities (`User`, `Course`, `Product`, `ProductVariant`, `Category`, `Coupon`) support `deletedAt: Date | null` rather than hard deletion so historical Orders, Enrollments, and Certificates remain referentially intact.
4. **Timestamps:** All collections enable `{ timestamps: true }` (`createdAt`, `updatedAt`).

---

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
    USER ||--o{ REFRESH_SESSION : "has"
    USER ||--o{ COURSE : "instructs"
    USER ||--o{ ENROLLMENT : "enrolls in"
    USER ||--o{ QUIZ_ATTEMPT : "submits"
    USER ||--o{ ASSIGNMENT_SUBMISSION : "submits"
    USER ||--o{ CERTIFICATE : "earns"
    USER ||--o| CART : "owns"
    USER ||--o{ ORDER : "places"
    USER ||--o{ REVIEW : "writes"

    CATEGORY ||--o{ CATEGORY : "parent of"
    CATEGORY ||--o{ COURSE : "classifies"
    CATEGORY ||--o{ PRODUCT : "classifies"

    COURSE ||--o{ SECTION : "contains"
    SECTION ||--o{ LESSON : "contains"
    LESSON ||--o| VIDEO_ASSET : "streams"
    LESSON ||--o| QUIZ : "links"
    LESSON ||--o| ASSIGNMENT : "links"
    COURSE ||--o{ ENROLLMENT : "tracks"
    ENROLLMENT ||--o{ LESSON_PROGRESS : "records"
    COURSE ||--o{ CERTIFICATE : "awards"
    COURSE }o--o{ PRODUCT_VARIANT : "requires hardware"

    PRODUCT ||--o{ PRODUCT_VARIANT : "has SKUs"
    PRODUCT_VARIANT ||--|| INVENTORY : "tracked by"
    INVENTORY ||--o{ INVENTORY_MOVEMENT : "audited by"
    PRODUCT }o--o{ COURSE : "bundled with"

    CART }o--o| COUPON : "applies"
    ORDER ||--o{ PAYMENT_TRANSACTION : "paid via"
    PAYMENT_TRANSACTION ||--o{ PAYMENT_EVENT : "reconciled by"
    ORDER }o--o| COUPON : "redeems"
    COUPON ||--o{ COUPON_REDEMPTION : "tracks"
    ORDER ||--o{ ENROLLMENT : "grants"
```

---

## 3. Collection Schemas

### 3.1 Identity & Access Collections

#### `users`
| Field | Type | Constraints / Notes |
|---|---|---|
| `_id` | `ObjectId` | PK |
| `email` | `String` | Required, lowercase, trimmed, unique index |
| `passwordHash` | `String` | Required, `select: false` (Argon2id) |
| `firstName`, `lastName` | `String` | Required |
| `avatarUrl` | `String` | Optional |
| `phone` | `String` | Optional |
| `roles` | `String[]` | Enum `['student', 'customer', 'instructor', 'admin']`, default `['student', 'customer']` (assigned together on registration) |
| `preferredLanguage` | `String` | Enum `['ar', 'en']`, default `'ar'` (Arabic RTL & English LTR supported from Day 1) |
| `status` | `String` | Enum `['active', 'suspended', 'pending_verification']` |
| `isEmailVerified` | `Boolean` | Default `false` |
| `instructorProfile` | `Embedded` | `{ headline, bio, expertiseTags[], socialLinks, approvedAt }` *(instructor payouts & revenue sharing are out of scope for V1)* |
| `addresses` | `Embedded[]` | `[{ _id, label, recipientName, phone, line1, line2, city, state, postalCode, country, isDefault }]` |
| `lastLoginAt` | `Date` | Updated on login |
| `deletedAt` | `Date \| null` | Soft delete |

#### `refresh_sessions`
| Field | Type | Notes |
|---|---|---|
| `_id` | `ObjectId` | PK |
| `userId` | `ObjectId` | Ref `users`, indexed |
| `tokenFamilyId` | `String` | UUID shared across rotation chain (for reuse-detection revocation) |
| `tokenHash` | `String` | SHA-256 hash of opaque refresh token, unique |
| `userAgent`, `ipAddress` | `String` | Session telemetry |
| `expiresAt` | `Date` | TTL index (`expireAfterSeconds: 0`) |
| `revokedAt` | `Date \| null` | Set on logout or reuse detection |

#### `roles` *(System & Extensible Permission Catalog)*
| Field | Type | Notes |
|---|---|---|
| `_id` | `ObjectId` | PK |
| `code` | `String` | Unique (`guest`, `student`, `customer`, `instructor`, `admin`) |
| `name`, `description` | `String` | Human-readable metadata |
| `permissions` | `String[]` | Granular permission strings (`courses:create`, `orders:refund`, etc.) |
| `isSystem` | `Boolean` | Protects built-in roles from deletion |

---

### 3.2 Shared Taxonomy

#### `categories`
| Field | Type | Notes |
|---|---|---|
| `_id` | `ObjectId` | PK |
| `type` | `String` | Enum `['course', 'product']`, indexed |
| `name`, `slug` | `String` | Unique compound `(type, slug)` |
| `description`, `iconUrl` | `String` | Optional |
| `parentId` | `ObjectId \| null` | Ref `categories` |
| `ancestors` | `ObjectId[]` | Materialized ancestor chain for fast subtree filtering |
| `sortOrder` | `Number` | Default `0` |
| `isActive` | `Boolean` | Default `true` |

---

### 3.3 LMS Collections

#### `courses`
| Field | Type | Notes |
|---|---|---|
| `_id` | `ObjectId` | PK |
| `title`, `slug` | `String` | `slug` unique |
| `subtitle`, `description` | `String` | Rich description |
| `instructorId` | `ObjectId` | Ref `users`, indexed |
| `categoryId` | `ObjectId` | Ref `categories`, indexed |
| `domain` | `String` | Enum `['electronics', 'embedded', 'iot', 'robotics', 'pcb']` |
| `level` | `String` | Enum `['beginner', 'intermediate', 'advanced']` |
| `language` | `String` | Enum `['ar', 'en']`, default `'ar'` |
| `thumbnailUrl`, `promoVideoAssetId` | `String / ObjectId` | Media |
| `pricingType` | `String` | Enum `['free', 'paid']` |
| `price` | `Number` | Integer minor units (`0` if free) |
| `salePrice` | `Number \| null` | Optional promotional price |
| `currency` | `String` | ISO 4217 — `'EGP'` only in V1 |
| `status` | `String` | Enum `['draft', 'pending_review', 'published', 'archived']`, indexed |
| `prerequisites` | `String[]` | Technical prerequisites |
| `learningOutcomes` | `String[]` | Bullet outcomes |
| `hardwareRequirements` | `Embedded[]` | `[{ productId, variantId, quantity, isRequired, note }]` |
| `completionRules` | `Embedded` | `{ minVideoWatchPct: 85, requireAllQuizzesPass: true, requireAllAssignmentsPass: true }` |
| `stats` | `Embedded` | `{ totalLessons, totalDurationSec, enrollmentCount, averageRating, reviewCount }` |
| `tags` | `String[]` | E.g., `['esp32', 'freertos', 'spi', 'ros2']` |
| `publishedAt`, `deletedAt` | `Date \| null` | Lifecycle timestamps |

#### `sections`
| Field | Type | Notes |
|---|---|---|
| `_id` | `ObjectId` | PK |
| `courseId` | `ObjectId` | Ref `courses`, indexed |
| `title`, `description` | `String` | Section heading & objectives |
| `sortOrder` | `Number` | Ordered index `(courseId, sortOrder)` |
| `isPublished` | `Boolean` | Default `true` |

#### `lessons`
| Field | Type | Notes |
|---|---|---|
| `_id` | `ObjectId` | PK |
| `courseId`, `sectionId` | `ObjectId` | Refs, compound index `(courseId, sectionId, sortOrder)` |
| `title`, `slug` | `String` | Lesson metadata |
| `type` | `String` | Enum `['video', 'article', 'quiz', 'assignment', 'resource_pack']` |
| `sortOrder` | `Number` | Ordering within section |
| `isFreePreview` | `Boolean` | Allows Guest/non-enrolled access |
| `isRequiredForCertificate` | `Boolean` | Default `true` |
| `videoAssetId` | `ObjectId \| null` | Ref `video_assets` |
| `articleContent` | `String` | Sanitized Markdown / rich content |
| `quizId` | `ObjectId \| null` | Ref `quizzes` |
| `assignmentId` | `ObjectId \| null` | Ref `assignments` |
| `resources` | `Embedded[]` | `[{ title, kind: 'datasheet'|'schematic'|'bom'|'firmware'|'repo'|'other', url, fileSizeBytes }]` |
| `durationSec` | `Number` | Video duration or estimated reading time |

#### `video_assets`
| Field | Type | Notes |
|---|---|---|
| `_id` | `ObjectId` | PK |
| `ownerId` | `ObjectId` | Ref `users` (Instructor/Admin) |
| `courseId` | `ObjectId \| null` | Ref `courses` |
| `provider` | `String` | Enum `['local', 'bunny', 'cloudflare', 'mux', 's3']` *(V1: `'local'` dev adapter first, `'bunny'` Bunny Stream as planned production provider)* |
| `providerAssetId` | `String` | External asset ID, unique per provider |
| `status` | `String` | Enum `['uploading', 'processing', 'ready', 'failed']` |
| `durationSec` | `Number` | Populated via transcoding webhook |
| `hlsPlaybackPath` | `String` | Base path used to sign playback URLs |
| `thumbnailUrl` | `String` | Generated poster frame |
| `captions` | `Embedded[]` | `[{ lang, label, vttUrl }]` |
| `errorMessage` | `String \| null` | Failure diagnostics |

#### `enrollments`
| Field | Type | Notes |
|---|---|---|
| `_id` | `ObjectId` | PK |
| `userId` | `ObjectId` | Ref `users` |
| `courseId` | `ObjectId` | Ref `courses` — **Unique compound index `(userId, courseId)`** |
| `orderId` | `ObjectId \| null` | Ref `orders` (null for free/admin grants) |
| `source` | `String` | Enum `['free', 'purchase', 'bundle', 'admin_grant']` |
| `status` | `String` | Enum `['active', 'completed', 'suspended', 'refunded']` |
| `progressPct` | `Number` | `0..100` cached aggregate |
| `completedLessonsCount` | `Number` | Cached counter |
| `lastAccessedLessonId` | `ObjectId \| null` | For "Resume Learning" button |
| `enrolledAt`, `completedAt`, `expiresAt` | `Date \| null` | Lifecycle timestamps |

#### `lesson_progress`
| Field | Type | Notes |
|---|---|---|
| `_id` | `ObjectId` | PK |
| `enrollmentId` | `ObjectId` | Ref `enrollments` |
| `userId`, `courseId`, `lessonId` | `ObjectId` | **Unique compound index `(userId, lessonId)`** |
| `status` | `String` | Enum `['not_started', 'in_progress', 'completed']` |
| `lastPositionSec` | `Number` | Video resume timestamp |
| `maxWatchedPct` | `Number` | Highest watched percentage (`0..100`) |
| `completedAt` | `Date \| null` | Timestamp |

#### `quizzes` & `quiz_attempts`
- **`quizzes`:** `_id`, `courseId`, `lessonId`, `title`, `instructions`, `timeLimitSec`, `passingScorePct`, `maxAttempts`, `shuffleQuestions`, `showCorrectAnswersAfter`, `questions: [{ _id, type, prompt, codeSnippet?, imageUrl?, options: [{ id, text, isCorrect }], numericAnswer?: { value, tolerance, unit }, points, explanation }]`.
- **`quiz_attempts`:** `_id`, `quizId`, `courseId`, `userId`, `attemptNumber`, `status` (`in_progress`, `submitted`, `timed_out`), `answers: [{ questionId, selectedOptionIds, numericValue, textValue, isCorrect, pointsEarned }]`, `scoreEarned`, `maxScore`, `scorePct`, `passed`, `startedAt`, `submittedAt`.

#### `assignments` & `assignment_submissions`
- **`assignments`:** `_id`, `courseId`, `lessonId`, `title`, `instructions`, `allowedTypes` (`file_upload`, `repo_url`, `text_report`, `demo_video_url`), `maxScore`, `passingScore`, `rubric: [{ criterion, maxPoints, description }]`, `attachmentUrls[]`.
- **`assignment_submissions`:** `_id`, `assignmentId`, `courseId`, `userId`, `attemptNumber`, `textContent`, `repoUrl`, `demoVideoUrl`, `attachments: [{ fileName, fileUrl, mimeType, sizeBytes }]`, `status` (`submitted`, `under_review`, `graded`, `resubmission_requested`), `rubricScores: [{ criterion, points, comment }]`, `totalScore`, `passed`, `instructorFeedback`, `gradedBy`, `gradedAt`.

#### `certificates`
| Field | Type | Notes |
|---|---|---|
| `_id` | `ObjectId` | PK |
| `certificateCode` | `String` | Unique public code (e.g., `CERT-2026-9F4K2A`) |
| `userId`, `courseId`, `enrollmentId` | `ObjectId` | Unique `(userId, courseId)` |
| `recipientName` | `String` | Snapshot at issuance |
| `courseTitle`, `instructorName` | `String` | Snapshot at issuance |
| `issuedAt` | `Date` | Completion date |
| `pdfUrl` | `String` | Object storage URL of generated PDF |
| `status` | `String` | Enum `['valid', 'revoked']` |
| `revokedAt`, `revocationReason` | `Date / String` | Audit fields |

---

### 3.4 E-Commerce Collections

#### `products`
| Field | Type | Notes |
|---|---|---|
| `_id` | `ObjectId` | PK |
| `name`, `slug` | `String` | `slug` unique |
| `productType` | `String` | Enum `['physical', 'kit', 'bundle']` |
| `brand`, `mpn` | `String` | Manufacturer & Part Number |
| `categoryId` | `ObjectId` | Ref `categories`, indexed |
| `shortDescription`, `description` | `String` | Rich technical copy |
| `images` | `Embedded[]` | `[{ url, alt, isPrimary, sortOrder }]` |
| `datasheetUrl`, `pinoutImageUrl` | `String \| null` | Engineering assets |
| `specs` | `Embedded[]` | `[{ group, key, value, unit? }]` (indexed for faceted filtering) |
| `bundleCourseIds` | `ObjectId[]` | Courses automatically granted if `productType === 'bundle'` |
| `relatedCourseIds` | `ObjectId[]` | Cross-sell links ("Learn with this hardware") |
| `optionDefinitions` | `Embedded[]` | `[{ name: 'Headers', values: ['Unsoldered', 'Pre-soldered'] }]` |
| `minPrice`, `maxPrice` | `Number` | Denormalized from active variants for fast catalog sorting/filtering |
| `status` | `String` | Enum `['draft', 'active', 'archived']`, indexed |
| `stats` | `Embedded` | `{ averageRating, reviewCount, totalSold }` |
| `tags` | `String[]` | Search keywords |
| `deletedAt` | `Date \| null` | Soft delete |

#### `product_variants`
| Field | Type | Notes |
|---|---|---|
| `_id` | `ObjectId` | PK |
| `productId` | `ObjectId` | Ref `products`, indexed |
| `sku` | `String` | Unique uppercase SKU |
| `barcode` | `String \| null` | Optional EAN/UPC |
| `title` | `String` | E.g., `"ESP32-S3 DevKit — 16MB Flash / Pre-soldered"` |
| `attributes` | `Map<String, String>` | E.g., `{ Flash: '16MB', Headers: 'Pre-soldered' }` |
| `price` | `Number` | Integer minor units |
| `compareAtPrice` | `Number \| null` | Strikethrough MSRP |
| `costPrice` | `Number` | Integer minor units (`select: false` on public queries; used in Admin margin reports) |
| `weightGrams` | `Number` | For shipping calculation |
| `dimensionsCm` | `Embedded` | `{ length, width, height }` |
| `imageUrl` | `String \| null` | Variant-specific image |
| `isDefault`, `isActive` | `Boolean` | Default variant flag |

#### `inventory` & `inventory_movements`
- **`inventory`:**
  - `variantId` (`ObjectId`, unique ref `product_variants`), `productId` (`ObjectId`), `sku` (`String`, unique), `onHand` (`Number >= 0`), `reserved` (`Number >= 0`), `lowStockThreshold` (`Number`), `warehouseLocation` (`String`), `allowBackorder` (`Boolean`, default `false`), `version` (`Number`).
  - *Derived invariant:* `available = onHand - reserved` must never drop below `0` (unless `allowBackorder` is enabled).
- **`inventory_movements` (Immutable Append-Only Ledger):**
  - `variantId`, `sku`, `type` (`restock`, `reservation`, `reservation_release`, `sale_deduction`, `return_restock`, `damage_writeoff`, `manual_adjustment`), `quantityDelta`, `onHandAfter`, `reservedAfter`, `referenceType` (`order`, `manual`, `expiry_job`), `referenceId`, `reason`, `actorId`, `createdAt`.

#### `carts`
| Field | Type | Notes |
|---|---|---|
| `_id` | `ObjectId` | PK |
| `userId` | `ObjectId \| null` | Unique sparse index (authenticated cart) |
| `guestToken` | `String \| null` | Unique sparse index (anonymous session cart) |
| `items` | `Embedded[]` | `[{ _id, itemType: 'product_variant'|'course', productId?, variantId?, courseId?, quantity, addedAt }]` |
| `couponCode` | `String \| null` | Applied coupon |
| `expiresAt` | `Date` | TTL index on guest carts (e.g., 30 days) |

#### `coupons` & `coupon_redemptions`
- **`coupons`:** `code` (unique uppercase), `description`, `discountType` (`percentage`, `fixed_amount`, `free_shipping`), `discountValue`, `maxDiscountAmount`, `minOrderAmount`, `scope` (`all`, `courses_only`, `products_only`, `categories`, `courses`, `products`), `applicableIds[]`, `startsAt`, `expiresAt`, `maxTotalUses`, `usedCount`, `maxUsesPerUser`, `firstOrderOnly`, `isActive`.
- **`coupon_redemptions`:** `couponId`, `userId`, `orderId`, `discountApplied`, `redeemedAt` — indexed `(couponId, userId)` for per-user enforcement.

#### `orders`
| Field | Type | Notes |
|---|---|---|
| `_id` | `ObjectId` | PK |
| `orderNumber` | `String` | Unique human-readable (`ORD-2026-000142`) |
| `userId` | `ObjectId` | Ref `users`, indexed |
| `idempotencyKey` | `String` | **Partial unique index** `(userId, idempotencyKey)` where `idempotencyKey` is a non-empty string |
| `hasPhysicalItems`, `hasDigitalItems` | `Boolean` | Controls fulfillment pipeline |
| `items` | `Embedded[]` | Immutable snapshot: `[{ itemType, productId?, variantId?, courseId?, bundleCourseIds?, title, sku?, imageUrl?, attributes?, quantity, unitPrice, costPriceSnapshot, discountAllocated, lineTotal, fulfillmentStatus }]` |
| `pricing` | `Embedded` | `{ currency, subtotal, discountTotal, shippingTotal, taxTotal, grandTotal }` (all minor units) |
| `couponSnapshot` | `Embedded \| null` | `{ couponId, code, discountType, discountAmount }` |
| `shippingAddress` | `Embedded \| null` | Snapshot of recipient address |
| `shippingMethod` | `Embedded \| null` | `{ code, label, carrier, trackingNumber, shippedAt, deliveredAt }` |
| `paymentProvider` | `String` | Enum `['paymob', 'fawry', 'instapay', 'cod', 'mock']`, indexed |
| `paymentMethod` | `String` | Enum `['paymob_card', 'paymob_vodafone_cash', 'paymob_mobile_wallet', 'fawry_reference_code', 'instapay_manual', 'cod', 'mock']` (extensible for future `instapay_qr`, `instapay_rtp`), indexed |
| `paymentStatus` | `String` | Enum `['pending', 'processing', 'paid', 'failed', 'cancelled', 'partially_refunded', 'refunded']`, indexed |
| `fulfillmentStatus` | `String` | Enum `['unfulfilled', 'processing', 'packed', 'shipped', 'delivered', 'fulfilled_digital', 'cancelled', 'returned']` |
| `reservationExpiresAt` | `Date \| null` | Method-specific TTL used by expiry worker to release unpaid stock locks (short TTL for online intents; extended configurable TTL for Fawry reference codes & unsubmitted manual InstaPay orders) |
| `invoiceUrl` | `String \| null` | Generated PDF URL |
| `statusHistory` | `Embedded[]` | `[{ statusType, from, to, note, actorId, at }]` |

#### `payment_transactions`
| Field | Type | Notes |
|---|---|---|
| `_id` | `ObjectId` | PK |
| `orderId` | `ObjectId` | Ref `orders`, indexed |
| `userId` | `ObjectId` | Ref `users`, indexed |
| `provider` | `String` | Enum `['paymob', 'fawry', 'instapay', 'cod', 'mock']` |
| `paymentMethod` | `String` | Enum `['paymob_card', 'paymob_vodafone_cash', 'paymob_mobile_wallet', 'fawry_reference_code', 'instapay_manual', 'cod', 'mock']` *(extensible for `instapay_qr`, `instapay_rtp`)* |
| `type` | `String` | Enum `['charge', 'refund']` |
| `idempotencyKey` | `String` | **Partial unique index** `(orderId, type, idempotencyKey)` where `idempotencyKey` is a non-empty string |
| `providerIntentId` | `String \| null` | Gateway order/intention ID (e.g., Paymob intention/order ID, Fawry merchant ref), indexed |
| `providerTransactionId` | `String \| null` | Final gateway transaction ID — **partial unique compound index `(provider, providerTransactionId)`** with `partialFilterExpression: { providerTransactionId: { $type: 'string', $gt: '' } }` (never sparse alone; see Section 4.1) |
| `referenceCode` | `String \| null` | Customer-facing payment reference (e.g., Fawry Accept reference code, or future InstaPay QR/RTP reference), indexed |
| `referenceExpiresAt` | `Date \| null` | Expiration timestamp for Fawry outlet codes or manual transfer window |
| `amount` | `Number` | Integer minor units (EGP piasters in V1) |
| `refundedAmount` | `Number` | Cumulative refunded minor units (default `0`, must satisfy `<= amount`) |
| `gatewayFee` | `Number \| null` | Provider processing fee in minor units when reported |
| `currency` | `String` | ISO 4217 — `'EGP'` only in V1 |
| `status` | `String` | Enum `['pending', 'processing', 'paid', 'failed', 'cancelled', 'partially_refunded', 'refunded']`, indexed |
| `verificationSource` | `String \| null` | Enum `['webhook', 'server_query', 'admin_manual', 'cod_settlement', 'mock']` — proves confirmation never came from a client callback |
| `paymentMethodSummary` | `String \| null` | Safe display summary (e.g., `'Visa •••• 4242'`, `'Vodafone Cash •••• 1234'`, `'Fawry Ref #9482...'`, `'InstaPay Manual'`, `'Cash on Delivery'`) |
| `manualReview` | `Embedded \| null` | Used for `instapay_manual`: `{ required: Boolean, reviewStatus: 'awaiting_submission' \| 'pending_review' \| 'approved' \| 'rejected', transactionReference: String \| null, senderIdentifier?: String, receiptStorageKey?: String \| null, receiptMimeType?: String \| null, receiptSizeBytes?: Number \| null, submittedAt?: Date, reviewedBy?: ObjectId, reviewedAt?: Date, reviewNote?: String, rejectionReason?: String }`. **No public receipt URL is ever stored** (`receiptStorageKey` points strictly to private object storage). Enforces **partial unique compound index `(provider, manualReview.transactionReference)`** with `partialFilterExpression: { 'manualReview.transactionReference': { $type: 'string', $gt: '' } }` (see Section 4.1). |
| `codSettlement` | `Embedded \| null` | Used for physical-only `cod` orders (remains `null` at order creation; COD is **never** marked `paid` at creation): `{ confirmedBy: ObjectId, confirmedAt: Date, collectedAmount: Number, courierReference?: String, note?: String }`. Populated atomically once when actual cash collection is confirmed, preventing duplicate COD settlement. |
| `failureCode`, `failureMessage` | `String \| null` | Sanitized failure/rejection diagnostics |
| `rawMetadata` | `Mixed` | `select: false`; sanitized provider metadata only (**never** raw card PAN/CVV, API keys, or HMAC secrets; Admin-only visibility) |
| `paidAt` | `Date \| null` | Server-verified confirmation timestamp |

#### `payment_events` *(Immutable Webhook & Verification Idempotency Log)*
| Field | Type | Notes |
|---|---|---|
| `_id` | `ObjectId` | PK |
| `provider` | `String` | Enum `['paymob', 'fawry', 'instapay', 'mock']` |
| `providerEventId` | `String` | Gateway event/callback ID — **unique compound index `(provider, providerEventId)`** for webhook idempotency |
| `paymentTransactionId` | `ObjectId \| null` | Ref `payment_transactions` |
| `orderId` | `ObjectId \| null` | Ref `orders`, indexed |
| `eventType` | `String` | Normalized or provider event name (e.g., `paymob.transaction.paid`, `fawry.reference.paid`) |
| `signatureVerified` | `Boolean` | Must be `true` before any state mutation executes |
| `payloadHash` | `String` | SHA-256 hash of raw webhook payload for tamper/replay forensics |
| `status` | `String` | Enum `['received', 'processed', 'ignored_duplicate', 'rejected_signature', 'failed']` |
| `errorMessage` | `String \| null` | Processing error details if failed |
| `processedAt` | `Date \| null` | Completion timestamp |

---

### 3.5 Cross-Cutting, Analytics & Administration Collections

#### `reviews`
- `targetType` (`course` | `product`), `targetId`, `userId`, `rating` (`1..5`), `title`, `comment`, `isVerifiedPurchase`, `status` (`published`, `flagged`, `hidden`). Unique compound index `(userId, targetType, targetId)`.

#### `settings`
- Singleton (or keyed-by-group) document: `group` (`general`, `commerce`, `lms`, `payments`, `notifications`), `data` (Zod-validated config object), `updatedBy`, `updatedAt`.
- **`payments` group (Non-Secret Configuration Only):** Stores independent per-method activation configs (`methods: { paymob_card, paymob_vodafone_cash, paymob_mobile_wallet, fawry_reference_code, instapay_manual, cod }`), each with `{ isEnabled, onboardingStatus: 'not_configured' | 'pending_kyc' | 'sandbox' | 'live', displayLabel, sortOrder, reservationTtlMinutes }`, plus safe manual InstaPay transfer instructions (recipient InstaPay address/bank details, instructions text). **No API keys, HMAC secrets, or merchant security keys are ever persisted in `settings`** — all credentials reside exclusively in environment variables.

#### `audit_logs`
- Immutable log: `actorId`, `actorRoles[]`, `action` (e.g., `roles.assign`, `inventory.adjust`, `payment.manual_approved`, `payment.manual_rejected`, `payment.cod_collected`, `order.refund`, `settings.update`), `resourceType`, `resourceId`, `before`, `after`, `ipAddress`, `requestId`, `createdAt`.

#### `analytics_daily_snapshots` & `report_exports`
- **`analytics_daily_snapshots`:** Pre-aggregated daily UTC buckets (`date`, `grossRevenue`, `courseRevenue`, `hardwareRevenue`, `ordersCount`, `newUsersCount`, `newEnrollmentsCount`, `certificatesIssued`, `refundsTotal`).
- **`report_exports`:** Tracks async report jobs (`reportType`, `filters`, `format: 'csv'|'pdf'`, `status`, `fileUrl`, `requestedBy`, `expiresAt`).

---

## 4. Indexing Strategy Summary

| Collection | Key Indexes | Purpose |
|---|---|---|
| `users` | `{ email: 1 }` (unique), `{ roles: 1, status: 1 }` | Fast login & admin role filtering |
| `courses` | `{ slug: 1 }` (unique), `{ status: 1, domain: 1, level: 1, price: 1 }`, `{ instructorId: 1 }`, Text index `(title, subtitle, tags)` | Public catalog search & instructor studio |
| `products` | `{ slug: 1 }` (unique), `{ status: 1, categoryId: 1, minPrice: 1 }`, `{ 'specs.key': 1, 'specs.value': 1 }`, Text index `(name, brand, mpn, tags)` | Faceted electronics catalog filtering |
| `product_variants` | `{ sku: 1 }` (unique), `{ productId: 1, isActive: 1 }` | SKU lookups & product detail rendering |
| `inventory` | `{ variantId: 1 }` (unique), `{ onHand: 1, reserved: 1, lowStockThreshold: 1 }` | Atomic checkout & low-stock alerts |
| `enrollments` | `{ userId: 1, courseId: 1 }` (unique), `{ courseId: 1, status: 1 }` | Enrollment verification & course rosters |
| `lesson_progress` | `{ userId: 1, lessonId: 1 }` (unique), `{ enrollmentId: 1, status: 1 }` | Player resume & completion calculation |
| `orders` | `{ orderNumber: 1 }` (unique), `{ userId: 1, idempotencyKey: 1 }` (**partial unique** where `idempotencyKey` is non-empty string), `{ userId: 1, createdAt: -1 }`, `{ paymentStatus: 1, reservationExpiresAt: 1 }`, `{ paymentMethod: 1, paymentStatus: 1 }`, `{ fulfillmentStatus: 1, createdAt: -1 }` | Customer history, idempotency, expiry job, payment/fulfillment ops |
| `payment_transactions` | `{ orderId: 1, createdAt: -1 }`, `{ orderId: 1, type: 1, idempotencyKey: 1 }` (**partial unique**), `{ provider: 1, providerTransactionId: 1 }` (**partial unique**), `{ provider: 1, 'manualReview.transactionReference': 1 }` (**partial unique**), `{ 'manualReview.reviewStatus': 1, createdAt: 1 }`, `{ referenceCode: 1 }` (partial on non-empty string) | Order payment lookup, duplicate-payment & duplicate-reference protection without `null` collisions, Admin manual review queue, Fawry reference lookup |
| `payment_events` | `{ provider: 1, providerEventId: 1 }` (unique), `{ orderId: 1, createdAt: -1 }` | Webhook idempotency & reconciliation diagnostics |
| `refresh_sessions` | `{ expiresAt: 1 }` (TTL), `{ tokenFamilyId: 1 }` | Auto-cleanup & token-theft family revocation |

### 4.1 Partial Unique Index Design & Edge-Case Behavior (`payment_transactions`)

In MongoDB, a `sparse: true` option on a **compound** index only omits documents when **all** indexed fields are missing. Because `provider` is always present on every `payment_transactions` document, a compound unique sparse index on `{ provider: 1, providerTransactionId: 1 }` or `{ provider: 1, 'manualReview.transactionReference': 1 }` would still index documents whose reference field is `null` or missing—causing false `E11000 duplicate key` failures on the second unpaid/pending transaction for the same provider.

Therefore, all optional compound reference indexes **must use partial unique indexes (`partialFilterExpression`)**, paired with server-side normalization (trimming whitespace and converting empty strings `""` to `null` or omitting the field before persistence):

```ts
// 1. Unique gateway transaction ID per provider (only when valid non-empty string)
paymentTransactionSchema.index(
  { provider: 1, providerTransactionId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      providerTransactionId: { $type: 'string', $gt: '' },
    },
  }
);

// 2. Unique manual transfer reference per provider (only when valid non-empty string)
paymentTransactionSchema.index(
  { provider: 1, 'manualReview.transactionReference': 1 },
  {
    unique: true,
    partialFilterExpression: {
      'manualReview.transactionReference': { $type: 'string', $gt: '' },
    },
  }
);
```

#### Expected Behavior & Edge-Case Examples

| Scenario | Stored Document Values | Index Inclusion | Outcome |
|---|---|---|---|
| **Missing / `null` reference (multiple pending orders)** | Doc A: `{ provider: 'instapay', manualReview: { transactionReference: null } }` <br> Doc B: `{ provider: 'instapay', manualReview: { transactionReference: null } }` | Neither matches `$type: 'string', $gt: ''` (excluded from index) | **Allowed** — unlimited pending `instapay_manual` orders can await customer submission without colliding. |
| **Missing gateway transaction ID (`cod` or newly initialized `paymob`)** | Doc A: `{ provider: 'cod', providerTransactionId: null }` <br> Doc B: `{ provider: 'cod', providerTransactionId: null }` | Excluded from index | **Allowed** — multiple `cod` or in-flight `paymob` transactions coexist cleanly. |
| **Whitespace / empty string submitted** | Client sends `"   "` -> normalized server-side to `null` (and rejected by Zod on manual submission) | Excluded from index | **Safe** — cannot cause false `""` collisions or bypass uniqueness validation. |
| **Duplicate manual InstaPay reference** | Doc A: `{ provider: 'instapay', manualReview: { transactionReference: 'IPN-2026-88412' } }` <br> Doc B: `{ provider: 'instapay', manualReview: { transactionReference: 'IPN-2026-88412' } }` | Both match partial filter | **Rejected (`E11000`)** -> API returns `409 DUPLICATE_PAYMENT_REFERENCE`. |
| **Duplicate gateway transaction capture** | Doc A: `{ provider: 'paymob', providerTransactionId: 'PM-994012' }` <br> Doc B: `{ provider: 'paymob', providerTransactionId: 'PM-994012' }` | Both match partial filter | **Rejected (`E11000`)** -> caught by idempotency / duplicate-payment guard; no second capture or fulfillment occurs. |
| **Same reference string across two different providers** | Doc A: `{ provider: 'paymob', providerTransactionId: '12345' }` <br> Doc B: `{ provider: 'fawry', providerTransactionId: '12345' }` | Distinct compound keys | **Allowed** — uniqueness is scoped cleanly per provider. |

---

## 5. MongoDB ACID Transaction Boundaries

MongoDB must run as a **Replica Set** (including locally via Docker) to execute multi-document transactions for:
1. **Checkout Initialization:** Validate payment method eligibility (enabled, env-ready, no `cod` for digital items) & stock -> Atomically increment `inventory.reserved` -> Write `inventory_movements` -> Create `Order` (`paymentStatus: 'pending'`, **including COD — never `paid` at creation**) + `PaymentTransaction` (`status: 'pending'`).
2. **Server-Verified Payment Capture (Paymob / Fawry Webhook or Server Query):** Record `PaymentEvent` (unique `(provider, providerEventId)`) -> Guard `Order.paymentStatus !== 'paid'` -> Update `PaymentTransaction` & `Order` to `'paid'` (`verificationSource: 'webhook' | 'server_query'`) -> Decrement `inventory.onHand` & `inventory.reserved` + ledger (once) -> Idempotently upsert `Enrollments` (for courses & bundles, unique `(userId, courseId)`) -> Record `CouponRedemption` & increment `Coupon.usedCount` -> Clear `Cart`.
3. **Admin Manual Payment Verification (`instapay_manual` Approve / Reject):**
   - *Approve (after independent verification against an authoritative bank statement/account record):* Guard `PaymentTransaction.status === 'pending'` & `manualReview.reviewStatus === 'pending_review'` -> Update `manualReview.reviewStatus = 'approved'`, `PaymentTransaction.status = 'paid'`, `Order.paymentStatus = 'paid'` (`verificationSource: 'admin_manual'`) -> Deduct reserved physical stock + ledger -> Idempotently upsert `Enrollments` -> Record `CouponRedemption` -> Append immutable `AuditLog` & `Order.statusHistory`.
   - *Reject:* Mark `manualReview.reviewStatus = 'rejected'`, `PaymentTransaction.status = 'failed'`, `Order.paymentStatus = 'failed'` -> Release `inventory.reserved` + ledger -> Append immutable `AuditLog` & `Order.statusHistory`.
4. **COD Cash Settlement Confirmation (`cod` Physical-Only):** Guard `Order.paymentMethod === 'cod'`, `Order.paymentStatus === 'pending'`, and `PaymentTransaction.codSettlement === null` (reject already-settled orders with `409 PAYMENT_ALREADY_CONFIRMED` to prevent duplicate settlement) -> Validate `collectedAmount` against order total -> Populate `codSettlement: { confirmedBy, confirmedAt, collectedAmount, courierReference, note }` -> Mark `PaymentTransaction` & `Order` `'paid'` (`verificationSource: 'cod_settlement'`) without coupling to or overwriting `Order.fulfillmentStatus` -> Append immutable `AuditLog` & `Order.statusHistory`.
5. **Order Cancellation / Reservation Expiry:** Mark `Order` & pending `PaymentTransaction` `'cancelled'` -> Release `inventory.reserved` + ledger.
6. **Refund with Optional Course Revocation:** Create refund `PaymentTransaction` (`type: 'refund'`) -> Increment `refundedAmount` & update `Order.paymentStatus` (`partially_refunded` or `refunded`) -> Optionally mark `Enrollment.status = 'refunded'` & revoke `Certificate` -> Append immutable `AuditLog`.
