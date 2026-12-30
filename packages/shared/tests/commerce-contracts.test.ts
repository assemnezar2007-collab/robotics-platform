import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addCartItemRequestSchema,
  adminRefundOrderRequestSchema,
  adminVerifyManualPaymentRequestSchema,
  couponAnalyticsDtoSchema,
  createCouponRequestSchema,
  manualPaymentSubmissionRequestSchema,
  paymentTransactionDtoSchema,
  updateCouponRequestSchema,
} from '../src/index.js';

describe('Shared Phase 4 Cart, Coupon, Checkout & Payments Zod contracts', () => {
  it('enforces cart item invariants (product_variant requires variantId; course requires quantity 1)', () => {
    assert.equal(
      addCartItemRequestSchema.safeParse({
        itemType: 'product_variant',
        variantId: '507f1f77bcf86cd799439011',
        quantity: 3,
      }).success,
      true
    );

    assert.equal(
      addCartItemRequestSchema.safeParse({
        itemType: 'course',
        courseId: '507f1f77bcf86cd799439012',
        quantity: 2,
      }).success,
      false
    );

    assert.equal(
      addCartItemRequestSchema.safeParse({
        itemType: 'course',
        courseId: '507f1f77bcf86cd799439012',
        quantity: 1,
      }).success,
      true
    );
  });

  it('normalizes coupon codes to uppercase, enforces discount bounds, and avoids Zod v4 default clobbering on PATCH', () => {
    const created = createCouponRequestSchema.parse({
      code: '  robot-15  ',
      discountType: 'percentage',
      discountValue: 15,
    });
    assert.equal(created.code, 'ROBOT-15');
    assert.equal(created.isActive, true);

    assert.equal(
      createCouponRequestSchema.safeParse({
        code: 'OVER100',
        discountType: 'percentage',
        discountValue: 105,
      }).success,
      false
    );

    const patched = updateCouponRequestSchema.parse({ isActive: false });
    assert.deepEqual(patched, { isActive: false });
    assert.equal(updateCouponRequestSchema.safeParse({}).success, false);
  });

  it('enforces manual InstaPay submission & Admin verification note rules and strips rawMetadata from payment DTO', () => {
    assert.equal(
      manualPaymentSubmissionRequestSchema.safeParse({
        transactionReference: '   ',
      }).success,
      false
    );

    assert.equal(
      adminVerifyManualPaymentRequestSchema.safeParse({
        decision: 'reject',
        reviewNote: 'Checked bank statement — no matching transfer found.',
      }).success,
      false
    );

    assert.equal(
      adminVerifyManualPaymentRequestSchema.safeParse({
        decision: 'reject',
        reviewNote: 'Checked bank statement — no matching transfer found.',
        rejectionReason: 'Transfer reference not found on bank statement',
      }).success,
      true
    );

    const invalidWithSecrets = paymentTransactionDtoSchema.safeParse({
      id: '507f1f77bcf86cd799439011',
      orderId: '507f1f77bcf86cd799439012',
      userId: '507f1f77bcf86cd799439013',
      provider: 'instapay',
      paymentMethod: 'instapay_manual',
      type: 'charge',
      providerIntentId: null,
      providerTransactionId: null,
      referenceCode: null,
      referenceExpiresAt: null,
      amount: 150000,
      refundedAmount: 0,
      currency: 'EGP',
      status: 'pending',
      verificationSource: null,
      paymentMethodSummary: 'InstaPay Manual',
      manualReview: null,
      codSettlement: null,
      failureCode: null,
      failureMessage: null,
      paidAt: null,
      createdAt: '2026-12-28T10:00:00.000Z',
      updatedAt: '2026-12-28T10:00:00.000Z',
      rawMetadata: { secret: 'must-fail-strict' },
    });
    assert.equal(invalidWithSecrets.success, false);
  });

  it('validates Phase 6 adminRefundOrderRequestSchema and couponAnalyticsDtoSchema strictly', () => {
    // Rejects zero amount and short reason
    assert.equal(
      adminRefundOrderRequestSchema.safeParse({
        amount: 0,
        reason: 'Customer requested cancellation',
      }).success,
      false
    );
    assert.equal(
      adminRefundOrderRequestSchema.safeParse({
        reason: 'no',
      }).success,
      false
    );

    const parsedFull = adminRefundOrderRequestSchema.parse({
      reason: 'Customer returned unopened STM32 dev kit',
      restockPhysicalItems: true,
    });
    assert.equal(parsedFull.amount, undefined);
    assert.equal(parsedFull.restockPhysicalItems, true);
    assert.equal(parsedFull.revokeEnrollments, true);
    assert.equal(parsedFull.revokeCertificates, true);

    const analytics = couponAnalyticsDtoSchema.parse({
      couponId: '507f1f77bcf86cd799439011',
      code: 'ROBOT20',
      discountType: 'percentage',
      isActive: true,
      usedCount: 12,
      maxTotalUses: 100,
      totalDiscountGranted: 240_000,
      uniqueUsers: 11,
    });
    assert.equal(analytics.code, 'ROBOT20');
  });
});
