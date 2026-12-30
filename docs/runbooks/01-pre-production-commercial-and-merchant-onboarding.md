# 01 — Pre-Production Commercial, Banking & Merchant Onboarding Runbook (Egypt V1)

> **Authoritative Reference:** `docs/README.md` (Locked V1 Decisions), `docs/07-roadmap.md` (Phase 8), `docs/08-risks-and-mitigations.md` (R-10, R-13, R-14).

---

## 1. Mandatory Pre-Launch Legal, Tax & Banking Compliance Gate

Before accepting **live commercial payments in EGP**, the business owner MUST complete and document the following external compliance requirements:

1. **Commercial Registration & Tax Card (Egypt):**
   - Obtain valid Commercial Register (*السجل التجاري*) and Tax Card (*البطاقة الضريبية*).
   - Confirm whether VAT (14%) applies to digital courses vs. physical electronics hardware, and update `taxRatePct` in **Admin -> Platform Settings -> Commerce (EGP)** only after legal/accounting sign-off.
2. **Manual InstaPay Banking Compliance (`instapay_manual`):**
   - **CRITICAL WARNING (R-13):** Personal InstaPay accounts are **NOT** automatically permitted for commercial business collections by Egyptian banks. Verify your bank's Terms of Service and Central Bank of Egypt (CBE) commercial payment requirements before routing live customer transfers to any account.
   - Only display the non-secret account label and transfer instructions in `Admin Settings -> Payments` (`manualInstapayAccountLabel`, `manualInstapayInstructions`, `manualInstapayInstructionsAr`).
   - **Operational SOP:** Admin reviewers MUST verify every `pending_review` transfer against an authoritative bank statement / banking portal record before approving in `/admin/payments`. Screenshots alone are supporting evidence only.
3. **Cash on Delivery (`cod`) Policy:**
   - Strictly restricted to physical-only orders (`hasDigitalItems === false`).
   - Default V1 cap: **EGP 5,000** (`codMaxOrderPiasters: 500000`).
   - Orders are NEVER marked paid at checkout; cash settlement MUST be confirmed by Admin via `POST /api/v1/admin/orders/:id/cod-collect` after courier reconciliation.

---

## 2. Staged Merchant & Infrastructure Activation Checklist

> **Adapter Readiness Note:** In V1 Foundation, `PaymobPaymentProvider`, `FawryPaymentProvider`, `S3StorageProvider`, and `BunnyStreamVideoProvider` (`createDirectUploadIntent` / `verifyAndParseWebhook`) intentionally fail closed with `503 ServiceUnavailableError` until their live vendor HTTP/SDK integrations are completed alongside merchant onboarding and sandbox credential provisioning.

The platform enforces a **Dual Activation Gate** (`docs/08-risks-and-mitigations.md` R-14):
1. Server-side credentials MUST exist in environment variables (`apps/api/.env.production` or secret manager) — **NEVER** in MongoDB `settings`.
2. Admin must move the method's `onboardingStatus` from `not_configured` / `pending_kyc` to `sandbox` or `live` before `isEnabled: true` is accepted (`422` otherwise).

### Stage A — Paymob Activation (`paymob_card`, `paymob_vodafone_cash`, `paymob_mobile_wallet`)
> **Architecture Rule:** Vodafone Cash MUST be routed through Paymob when activated — do NOT build a duplicate standalone Vodafone Cash integration.

1. Complete Paymob Egypt merchant KYC (Commercial Register, Tax Card, business bank IBAN, website domain & refund policy).
2. Configure environment variables on the API server only:
   - `PAYMOB_API_KEY`
   - `PAYMOB_HMAC_SECRET`
   - `PAYMOB_CARD_INTEGRATION_ID`
   - `PAYMOB_WALLET_INTEGRATION_ID`
   - `PAYMOB_IFRAME_ID`
3. Register the production webhook URL in Paymob Dashboard:
   - `POST https://<api-domain>/api/v1/webhooks/payments/paymob`
4. Verify end-to-end in `sandbox`:
   - Confirm HMAC-SHA512 signature validation rejects tampered payloads (`401 INVALID_WEBHOOK_SIGNATURE`).
   - Confirm duplicate webhook delivery is idempotently ignored (`200 OK`, zero double stock deduction / zero double enrollment).
5. Switch `onboardingStatus` -> `live` and toggle `isEnabled: true` in `/admin/settings` -> **Payments**.

### Stage B — Fawry Accept Activation (`fawry_reference_code`)
1. Complete Fawry Accept merchant onboarding & obtain Merchant Code and Security Key.
2. Configure environment variables on the API server only:
   - `FAWRY_MERCHANT_CODE`
   - `FAWRY_SECURITY_KEY`
   - `FAWRY_BASE_URL`
3. Register callback URL:
   - `POST https://<api-domain>/api/v1/webhooks/payments/fawry`
4. Verify stock reservation TTL (`reservationTtlMinutes: 1440` = 24h) aligns with Fawry reference expiry and that `reservation-expiry.worker.ts` releases unpaid stock cleanly.
5. Switch `onboardingStatus` -> `live` and enable `fawry_reference_code` in `/admin/settings`.

### Stage C — Production Video Delivery (Bunny Stream — `IVideoProvider`)
1. Create a Bunny Stream Video Library with **Token Authentication** and **Allowed Referrers** enabled (`docs/08-risks-and-mitigations.md` R-03).
2. Configure environment variables on the API server only:
   - `BUNNY_STREAM_LIBRARY_ID`
   - `BUNNY_STREAM_API_KEY`
   - `BUNNY_STREAM_CDN_HOSTNAME`
   - `BUNNY_STREAM_TOKEN_AUTH_KEY`
   - `BUNNY_STREAM_WEBHOOK_SECRET`
3. Register transcoding webhook:
   - `POST https://<api-domain>/api/v1/webhooks/video`
4. Verify signed HLS playback URLs respect the configured short-lived TTL (30–600 seconds in `BunnyStreamVideoProvider`) and non-enrolled users receive `403 NOT_ENROLLED`.

### Stage D — Production Object Storage (S3 / Cloudflare R2 — `IStorageProvider`)
1. Provision a **private bucket** for receipts (`private/payment-receipts/*`) and lab assignment submissions (`private/assignment-submissions/*`), and a separate public CDN bucket/origin for product images and course thumbnails (`docs/08-risks-and-mitigations.md` R-11).
2. Configure environment variables:
   - `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_PUBLIC_BASE_URL`.
3. Enforce bucket CORS allowing presigned `PUT` only from `APP_WEB_URL` and `Content-Disposition: attachment` for untrusted student/receipt files.

### Stage E — Future Authorized Extensions (Post-V1 / Post-Onboarding)
- **Authorized InstaPay Merchant QR / Request-to-Pay (`instapay_qr` / `instapay_rtp`):** Implement a new `IPaymentProvider` adapter under `apps/api/src/providers/payments/` and register it in `PaymentProviderRegistry` without altering checkout or order schemas.
- **Bosta Courier API Integration (Post-V1):** Wire automated waybill creation and delivery webhook syncing into `OrdersService` fulfillment transitions while retaining COD settlement audit checks.
- **International Payments (Stripe / Multi-Currency):** Strictly Post-V1 per `docs/README.md`.
