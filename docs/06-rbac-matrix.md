# 06 — Role & Permission Matrix (RBAC + ABAC)

## 1. Hybrid Authorization Model

We implement **RBAC (Role-Based Access Control)** layered with **ABAC (Attribute-Based / Ownership Access Control)**:

1. **Multi-Role Capability (`user.roles: Role[]`):**
   - A user can hold multiple roles simultaneously (e.g., a newly registered user receives `['student', 'customer']`, and an educator holds `['instructor', 'student', 'customer']`).
   - Effective permissions are the **union** of permissions across all roles assigned to the user.
2. **Permission Naming Convention:**
   - Format: `<resource>:<action>[:<scope>]`
   - Examples: `courses:create`, `courses:update:own`, `courses:update:any`, `courses:publish`, `orders:read:own`, `orders:refund:any`, `inventory:adjust`.
3. **Two-Layer Enforcement:**
   - **Middleware Layer (RBAC):** `requirePermission('courses:update')` verifies the user possesses either `:own` or `:any` permission before reaching the controller.
   - **Service Layer (ABAC):** If the user only holds `:own` (not `:any`), the service validates resource ownership or enrollment (e.g., `course.instructorId.equals(actor.id)` or `enrollment.status === 'active'`).

---

## 2. Role Definitions

| Role | Scope & Purpose | Default Assignment |
|---|---|---|
| **Guest** | Unauthenticated visitor browsing public catalogs, watching free lesson previews, verifying certificates, managing anonymous cart. | Implicit when no JWT is present |
| **Student** | Authenticated learner enrolling in courses, streaming paid lessons, tracking progress, taking quizzes, submitting assignments, earning certificates. | Assigned automatically on registration together with `Customer` (`['student', 'customer']`) |
| **Customer** | Authenticated buyer managing addresses, persistent cart, checkout, order history, shipment tracking, returns, and product reviews. | Assigned automatically on registration together with `Student` (`['student', 'customer']`) |
| **Instructor** | Technical educator authoring courses, sections, lessons, videos, quizzes, lab assignments, grading student submissions, and viewing own course analytics. | Granted via Admin approval / Instructor onboarding |
| **Admin** | Platform operator with full administrative authority over users, roles, LMS approvals, store catalog, inventory, orders, coupons, payments, reports, analytics, and settings. | Seeded / promoted by existing Admin |

---

## 3. Complete Role & Permission Matrix

**Legend:**
- **Full** = Full access across all records (`:any`)
- **Own** = Scoped strictly to resources owned by the actor (created by, ordered by, or enrolled in)
- **Pub** = Publicly published / preview-only records
- **Enr** = Requires active `Enrollment` in the target course
- **Ver** = Requires verified purchase/enrollment
- **—** = Denied (`403 Forbidden` / `401 Unauthorized`)

| Module | Capability / Action | Guest | Student | Customer | Instructor | Admin |
|---|---|---:|---:|---:|---:|---:|
| **Courses** | Browse published courses & syllabus | Pub | Pub | Pub | Pub | Full |
| | Create / edit / delete courses | — | — | — | Own | Full |
| | Submit course for review | — | — | — | Own | Full |
| | Approve / publish / archive any course | — | — | — | — | Full |
| | Write course review | — | Ver | — | — | Full |
| **Sections & Lessons** | View free preview lessons | Pub | Pub | Pub | Pub | Full |
| | View full enrolled lesson & resources | — | Enr | — | Own | Full |
| | Create / edit / reorder / delete | — | — | — | Own | Full |
| **Video Hosting** | Request direct upload URL / manage asset | — | — | — | Own | Full |
| | Request signed HLS playback token | Pub (preview) | Enr | — | Own | Full |
| **Enrollments** | Self-enroll in free course | — | Own | — | Own | Full |
| | View own enrollments | — | Own | — | Own | Full |
| | View enrolled students roster | — | — | — | Own Course | Full |
| | Manually grant / suspend / revoke enrollment | — | — | — | — | Full |
| **Progress** | Update lesson watch position / completion | — | Enr (Own) | — | — | Full |
| | View student course progress | — | Own | — | Own Course | Full |
| **Quizzes** | Create / edit quiz & answer keys | — | — | — | Own | Full |
| | Start & submit quiz attempt | — | Enr (Own) | — | — | Full |
| | View quiz attempts & scores | — | Own | — | Own Course | Full |
| **Assignments** | Create / edit assignment & rubric | — | — | — | Own | Full |
| | Upload & submit lab assignment | — | Enr (Own) | — | — | Full |
| | Grade submissions & give feedback | — | — | — | Own Course | Full |
| **Certificates** | Publicly verify certificate by code | Pub | Pub | Pub | Pub | Pub |
| | Claim & download own certificate | — | Enr (Own) | — | — | Full |
| | Revoke / reissue certificate | — | — | — | — | Full |
| **Products & Variants** | Browse active products, specs, datasheets | Pub | Pub | Pub | Pub | Full |
| | Create / edit / archive products & SKUs | — | — | — | — | Full |
| | View `costPrice` & margin fields | — | — | — | — | Full |
| | Write product review | — | — | Ver | — | Full |
| **Categories** | Browse active category trees | Pub | Pub | Pub | Pub | Full |
| | Create / edit / reorder / delete categories | — | — | — | — | Full |
| **Inventory** | View public availability (`in_stock` / `low` / `out`) | Pub | Pub | Pub | Pub | Full |
| | View exact warehouse quantities & ledger | — | — | — | — | Full |
| | Restock / adjust / write-off stock | — | — | — | — | Full |
| **Cart** | Manage anonymous cart (token) | Own | — | — | — | — |
| | Manage persistent cart & merge guest cart | — | Own | Own | Own | Full |
| **Coupons** | Validate & apply active coupon to cart | Own | Own | Own | Own | Full |
| | Create / edit / deactivate / view coupon usage | — | — | — | — | Full |
| **Checkout** | Preview totals & initiate payment session | — | Own | Own | Own | Full |
| **Orders** | View own order history, tracking & invoice | — | Own | Own | Own | Full |
| | Cancel own unshipped order | — | Own | Own | Own | Full |
| | View all orders & update fulfillment/tracking | — | — | — | — | Full |
| | Process partial/full refunds | — | — | — | — | Full |
| **Payments** | View enabled & cart-eligible payment methods | Pub | Pub / Own | Pub / Own | Pub / Own | Full |
| | Initiate payment & poll server payment status for own order | — | Own | Own | Own | Full |
| | Submit manual InstaPay transfer reference & upload optional private receipt (`payments:manual:submit:own`) | — | Own | Own | Own | Full |
| | Request short-lived signed download URL for uploaded receipt (`payments:receipt:read:own` / `:any`) | — | Own | Own | Own | Full |
| | View manual InstaPay review queue & approve/reject manual payments (`payments:manual:verify`) | — | — | — | — | Full |
| | Confirm COD cash collection / settlement (`payments:cod:settle`) | — | — | — | — | Full |
| | View all payment transactions, sanitized `rawMetadata` & webhook event logs (`payments:read:any`) | — | — | — | — | Full |
| **Users** | Manage own profile, password, addresses | — | Own | Own | Own | Full |
| | Apply for Instructor role | — | Own | Own | — | — |
| | Search/view/suspend any user | — | — | — | — | Full |
| **Roles** | View role definitions & assign user roles | — | — | — | — | Full |
| **Analytics** | View own courses analytics | — | — | — | Own | Full |
| | View unified executive, LMS & store analytics | — | — | — | — | Full |
| **Reports** | Generate & export CSV/PDF reports | — | — | — | Own Course* | Full |
| **Settings & Audit** | Read safe public settings | Pub | Pub | Pub | Pub | Full |
| | Modify platform settings & view audit logs | — | — | — | — | Full |

*\*Instructor report exports are strictly scoped to their own courses' enrollments and grades (optional Phase 7 enhancement).*

---

## 4. Critical Security Invariants & Guardrails

1. **Last-Admin Lockout Protection:** The `roles.service` refuses to remove the `admin` role or suspend a user if they are the last active `admin` in the database.
2. **Self-Enrollment & Self-Purchase Guardrails:**
   - Instructors cannot submit public reviews on their own courses.
   - Students cannot access quiz answer keys (`options[].isCorrect`) via any API endpoint—DTO serialization strips them before transmission.
3. **Privileged Field Stripping & Private Payment Asset Isolation:**
   - `ProductVariant.costPrice`, `Order.items[].costPriceSnapshot`, `User.passwordHash`, `PaymentTransaction.rawMetadata`, `PaymentEvent` webhook logs, and internal Admin review notes are explicitly excluded from all non-Admin responses.
   - **Private Receipt Authorization:** Uploaded manual payment receipts are stored strictly in private object storage (never public URLs). Requesting a short-lived signed upload or download URL enforces strict ABAC ownership (`paymentTransaction.userId.equals(actor.id)`) or `admin` role (`payments:receipt:read:any`); ordinary users can never access another user's receipt or raw storage keys.
   - **Admin-Only Settlement & Verification Authority:** Only `admin` users holding `payments:manual:verify` or `payments:cod:settle` may approve/reject manual InstaPay submissions or confirm COD cash collection. Ordinary users (`student`, `customer`, `instructor`) can submit payment evidence only for their own pending orders and can never self-confirm payment.
4. **Role Mutation Session Refresh:**
   - When an Admin revokes a user's role or suspends an account, the system immediately revokes all active `refresh_sessions` for that user and sets a short-lived Redis revocation flag so even existing access tokens (remaining <15m TTL) are rejected immediately on high-risk routes.
5. **Frontend Guards Are UX Only:**
   - React Router `<RequireRole>` guards improve user experience by hiding unauthorized views and redirecting cleanly, **never** replacing backend middleware and service-level ABAC checks.
