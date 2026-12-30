# 02 — Security Audit & OWASP API Top 10 Verification Checklist

> **Authoritative Reference:** `docs/06-rbac-matrix.md`, `docs/07-roadmap.md` (Phase 8), `docs/08-risks-and-mitigations.md`.

---

## 1. OWASP API Security Top 10 (2023) Control Mapping

| OWASP Risk | Platform Control & Enforcement | Verified In |
|---|---|---|
| **API1: Broken Object Level Authorization (BOLA/IDOR)** | Dual-layer RBAC middleware (`requireAllPermissions`/`requireAnyPermission`) + service-layer owner ABAC (`order.userId === auth.userId`, `course.instructorId === auth.userId`, `submission.userId === auth.userId`, private receipt owner check). | `rbac.middleware.ts`, `order.service.ts`, `course.service.ts`, `assignment.service.ts`, `payment.service.ts` |
| **API2: Broken Authentication** | Argon2id password hashing; short-lived memory-only Access JWTs (15m); `HttpOnly` + `Secure` + `SameSite` Refresh Token cookies with family rotation & reuse detection; `tokenVersion` revocation on password change / logout-all; strict auth rate limiters. | `auth.service.ts`, `jwt.ts`, `auth-lifecycle.test.ts`, `auth-security-remediation.test.ts` |
| **API3: Broken Object Property Level Authorization (BOPLA)** | Strict `.strict()` Zod input schemas rejecting mass assignment (`roles`, `status`, `price`, secret keys); explicit DTO serializers stripping `passwordHash`, `costPrice`, `reviewNote` (non-admin), quiz `isCorrect`/`numericAnswer`/`explanation`, private `storageKey`, and internal certificate IDs. | `packages/shared/src/schemas/*`, `assessments.unit.test.ts`, `commerce-payments.unit.test.ts`, `catalog-inventory.unit.test.ts` |
| **API4: Unrestricted Resource Consumption** | Redis-backed rate limiters (`generalApiLimiter`, per-operation auth limiters, `checkoutSessionLimiter`, `videoPlaybackLimiter`, `reportExportLimiter`), `100kb` JSON body cap, pagination `limit` caps, max 3 pending physical orders per user, and direct-to-storage presigned uploads (zero large media buffered in Node). | `app.ts`, `rate-limit.middleware.ts`, `order.service.ts`, `security-hardening.unit.test.ts` |
| **API5: Broken Function Level Authorization** | Default-deny RBAC middleware across all `/admin/*`, `/instructor/*`, `/analytics/*`, `/reports/*`, and `/inventory/*` endpoints; core admin permissions protected against accidental removal. | `rbac.middleware.ts`, `roles.service.ts`, `analytics.routes.ts`, `reports.routes.ts` |
| **API6: Unrestricted Access to Sensitive Business Flows** | Server-side integer piaster pricing; atomic `$expr` inventory reservation inside MongoDB transactions (R-01); atomic coupon `$lt` claims (R-04); mandatory `Idempotency-Key` on checkout, manual payment, verify, COD collect, and refund; physical-only COD & EGP 5,000 cap. | `inventory.service.ts`, `coupon.service.ts`, `order.service.ts`, `payment.service.ts` |
| **API7: Server-Side Request Forgery (SSRF)** | Strict URL validation (`isSafeAssetUrl` allowing only `https://`, `http://`, or relative `/api/...`), anchored storage-key regex preventing path traversal (`..`), no server-side fetching of arbitrary user-provided URLs. | `safe-url.ts`, `local-storage.provider.ts`, `payment.service.ts`, `assignment.service.ts` |
| **API8: Security Misconfiguration** | `helmet()` with explicit API CSP (`default-src 'none'`), `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: same-site`, production HSTS (`max-age=31536000; includeSubDomains; preload`), `X-Powered-By` disabled, strict `CORS_ORIGINS` (wildcards rejected in `env.ts`), fail-closed `env.ts` in production. | `app.ts`, `env.ts`, `docker/nginx.conf`, `security-hardening.unit.test.ts` |
| **API9: Improper Inventory Management** | Versioned `/api/v1/*` routing, explicit `404` catch-all middleware, `mock` payment provider & webhook hard-disabled when `NODE_ENV=production`. | `routes/v1/index.ts`, `payment-registry.ts`, `security-hardening.unit.test.ts` |
| **API10: Unsafe Consumption of APIs** | Raw-body HMAC signature verification strictly BEFORE DB writes on payment & video webhooks (`express.json()` bypassed on `/api/v1/webhooks/*`); external gateway refunds executed outside MongoDB transactions (`prepareExternalRefund`); idempotent `payment_events` unique `(provider, providerEventId)`. | `app.ts`, `payment.service.ts`, `video.routes.ts` |

---

## 2. Additional Hardening Controls Verified

- **CSV Formula Injection Defense (OWASP):** `formatCsvCell()` in `apps/api/src/modules/reports/report-formatter.ts` prefixes leading `=`, `+`, `-`, `@`, `\t`, `\r` (and whitespace-prefixed formula triggers) with `'` before RFC-4180 quoting.
- **HTML Injection in Emails:** `escapeHtml()` applied to customer/carrier/tracking strings in `buildShippingNotificationEmail()` (`order.service.ts`).
- **Log & Audit Secret Redaction:**
  - Pino redacts `password`, `token`, `accessToken`, `refreshToken`, `secret`, `hmacSecret`, `webhookSecret`, `paymobApiKey`, `paymobHmacSecret`, `fawrySecurityKey`, `bunnyApiKey`, `s3SecretAccessKey`, `smtpPass`, `authorization`, `cookie`, and webhook signature headers (`apps/api/src/logger/logger.ts`).
  - `AuditService` strips sensitive keys and redacts Argon2 hashes, JWTs, Bearer tokens, credential URIs, and API keys (`apps/api/src/modules/audit/audit.service.ts`).
- **Zero Secrets in Database Settings:** All 5 settings group schemas use `.strict()` Zod validation; `mock` is unconditionally forced `isEnabled: false` in production across writes, DB reads, and Redis cache reads (`settings.service.ts`).
- **Automated Pre-Release Verification Commands:**
  ```bash
  npm run typecheck
  npm run build
  npm run test:shared
  npm run test:unit --workspace=@robotics-platform/api
  npm run test:web
  npm audit --omit=dev --audit-level=high
  # With Docker Desktop / Replica Set + Redis running:
  npm run test:api
  ```
