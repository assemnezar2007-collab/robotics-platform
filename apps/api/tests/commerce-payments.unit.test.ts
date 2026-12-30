import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { Types } from 'mongoose';
import { API_ERROR_CODES } from '@robotics-platform/shared';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { createLogger } from '../src/logger/logger.js';
import { toPaymentTransactionDto } from '../src/modules/payments/payment.dto.js';
import type { PaymentTransactionRecord } from '../src/modules/payments/payment-transaction.model.js';
import { PaymentProviderRegistry } from '../src/providers/payments/index.js';

describe('Phase 4 PaymentProviderRegistry & Webhook Raw-Body Security (unit)', () => {
  it('hard-disables mock in production and keeps Paymob/Fawry disabled until merchant credentials exist', () => {
    const prodRegistry = new PaymentProviderRegistry({
      isProduction: true,
      mockWebhookSecret: 'secret-min-32-characters-for-prod-check',
      enableMockInNonProd: true,
      enabledMethodsOverride: { mock: true },
    });

    const prodMethods = prodRegistry.listEligibleMethods({
      hasPhysicalItems: true,
      hasDigitalItems: false,
      grandTotal: 100_000,
    });
    const methodIds = prodMethods.map((m) => m.method);
    assert.ok(methodIds.includes('instapay_manual'));
    assert.ok(methodIds.includes('cod'));
    assert.ok(!methodIds.includes('mock'));
    assert.ok(!methodIds.includes('paymob_card'));
    assert.ok(!methodIds.includes('fawry_reference_code'));

    assert.throws(
      () =>
        prodRegistry.resolveForCheckout({
          method: 'mock',
          hasPhysicalItems: true,
          hasDigitalItems: false,
          grandTotal: 100_000,
        }),
      (err: { code?: string; statusCode?: number }) =>
        err.statusCode === 422 &&
        err.code === API_ERROR_CODES.PAYMENT_METHOD_UNAVAILABLE
    );

    assert.throws(
      () =>
        prodRegistry.resolveForCheckout({
          method: 'paymob_card',
          hasPhysicalItems: false,
          hasDigitalItems: true,
          grandTotal: 100_000,
        }),
      (err: { code?: string; statusCode?: number }) =>
        err.statusCode === 422 &&
        err.code === API_ERROR_CODES.PAYMENT_METHOD_UNAVAILABLE
    );
  });

  it('blocks COD for digital courses/bundles (COD_NOT_ALLOWED_FOR_DIGITAL) and orders above EGP 5,000 cap (PAYMENT_LIMIT_EXCEEDED)', () => {
    const devRegistry = new PaymentProviderRegistry({
      isProduction: false,
      mockWebhookSecret: 'dev-secret-min-32-characters-testing',
      codMaxOrderAmountPiasters: 500_000,
    });

    // Mixed cart (physical + digital) hides COD from eligible methods and throws on resolve
    const mixedMethods = devRegistry.listEligibleMethods({
      hasPhysicalItems: true,
      hasDigitalItems: true,
      grandTotal: 200_000,
    });
    assert.ok(!mixedMethods.some((m) => m.method === 'cod'));

    assert.throws(
      () =>
        devRegistry.resolveForCheckout({
          method: 'cod',
          hasPhysicalItems: true,
          hasDigitalItems: true,
          grandTotal: 200_000,
        }),
      (err: { code?: string; statusCode?: number }) =>
        err.statusCode === 422 &&
        err.code === API_ERROR_CODES.COD_NOT_ALLOWED_FOR_DIGITAL
    );

    // Physical-only order exceeding COD cap fails with PAYMENT_LIMIT_EXCEEDED
    assert.throws(
      () =>
        devRegistry.resolveForCheckout({
          method: 'cod',
          hasPhysicalItems: true,
          hasDigitalItems: false,
          grandTotal: 600_000,
        }),
      (err: { code?: string; statusCode?: number }) =>
        err.statusCode === 422 &&
        err.code === API_ERROR_CODES.PAYMENT_LIMIT_EXCEEDED
    );
  });

  it('preserves exact wire bytes on POST /api/v1/webhooks/payments/mock and rejects invalid HMAC with 401 INVALID_WEBHOOK_SIGNATURE before DB', async () => {
    const env = parseEnv({
      NODE_ENV: 'test',
      JWT_ACCESS_SECRET: 'unit-test-phase4-jwt-secret-min-32-chars',
    });
    const logger = createLogger(env);

    const app = createApp({
      env,
      logger,
      rateLimit: { onRedisUnavailable: 'memory-fallback' },
    });

    const server = await new Promise<http.Server>((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    try {
      const addr = server.address();
      assert.ok(addr && typeof addr !== 'string');
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      const res = await fetch(`${baseUrl}/api/v1/webhooks/payments/mock`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-mock-payment-signature': 'bad-signature',
        },
        body: '{\n  "eventId": "evt_1",\n  "status": "paid"\n}',
      });
      assert.equal(res.status, 401);
      const body = (await res.json()) as { error?: { code?: string } };
      assert.equal(body.error?.code, API_ERROR_CODES.INVALID_WEBHOOK_SIGNATURE);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('strips internal Admin reviewNote from non-Admin payment DTOs while exposing it only to Admins (docs/06-rbac-matrix.md §4 #3)', () => {
    const now = new Date();
    const record: PaymentTransactionRecord = {
      _id: new Types.ObjectId(),
      orderId: new Types.ObjectId(),
      userId: new Types.ObjectId(),
      provider: 'instapay',
      paymentMethod: 'instapay_manual',
      type: 'charge',
      idempotencyKey: '00000000-0000-4000-8000-000000000001',
      providerIntentId: 'ipm_ORD-2026-001',
      providerTransactionId: null,
      referenceCode: null,
      referenceExpiresAt: null,
      amount: 100_000,
      refundedAmount: 0,
      gatewayFee: null,
      currency: 'EGP',
      status: 'paid',
      verificationSource: 'admin_manual',
      paymentMethodSummary: 'InstaPay Manual Transfer',
      manualReview: {
        required: true,
        reviewStatus: 'approved',
        transactionReference: 'IPN-2026-999',
        senderIdentifier: 'user@instapay',
        receiptStorageKey: 'private/payment-receipts/tx1/rec.png',
        receiptMimeType: 'image/png',
        receiptSizeBytes: 1234,
        submittedAt: now,
        submissionIdempotencyKey: '00000000-0000-4000-8000-000000000002',
        verifyIdempotencyKey: '00000000-0000-4000-8000-000000000003',
        reviewedBy: new Types.ObjectId(),
        reviewedAt: now,
        reviewNote: 'INTERNAL BANK ACCOUNT #12345 MATCHED',
        rejectionReason: null,
      },
      codSettlement: null,
      failureCode: null,
      failureMessage: null,
      rawMetadata: { internalSecret: 'never-expose' },
      paidAt: now,
      createdAt: now,
      updatedAt: now,
    };

    const customerDto = toPaymentTransactionDto(record);
    assert.equal(customerDto.manualReview?.reviewNote, null);
    assert.equal(customerDto.manualReview?.hasReceipt, true);
    assert.equal('rawMetadata' in customerDto, false);
    assert.equal('receiptStorageKey' in (customerDto.manualReview ?? {}), false);

    const adminDto = toPaymentTransactionDto(record, {
      includeAdminFields: true,
    });
    assert.equal(
      adminDto.manualReview?.reviewNote,
      'INTERNAL BANK ACCOUNT #12345 MATCHED'
    );
  });
});
