import { z } from 'zod';
import { CURRENCY_EGP, piastersSchema } from '../utils/money.js';
import { objectIdParamSchema } from './user.schema.js';

export const CART_ITEM_TYPES = ['product_variant', 'course'] as const;
export type CartItemType = (typeof CART_ITEM_TYPES)[number];
export const cartItemTypeSchema = z.enum(CART_ITEM_TYPES);

export const COUPON_DISCOUNT_TYPES = [
  'percentage',
  'fixed_amount',
  'free_shipping',
] as const;
export type CouponDiscountType = (typeof COUPON_DISCOUNT_TYPES)[number];
export const couponDiscountTypeSchema = z.enum(COUPON_DISCOUNT_TYPES);

export const COUPON_SCOPES = [
  'all',
  'courses_only',
  'products_only',
  'categories',
  'courses',
  'products',
] as const;
export type CouponScope = (typeof COUPON_SCOPES)[number];
export const couponScopeSchema = z.enum(COUPON_SCOPES);

export const PAYMENT_PROVIDERS = [
  'paymob',
  'fawry',
  'instapay',
  'cod',
  'mock',
] as const;
export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];
export const paymentProviderSchema = z.enum(PAYMENT_PROVIDERS);

export const PAYMENT_METHODS = [
  'paymob_card',
  'paymob_vodafone_cash',
  'paymob_mobile_wallet',
  'fawry_reference_code',
  'instapay_manual',
  'cod',
  'mock',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const paymentMethodSchema = z.enum(PAYMENT_METHODS);

export const PAYMENT_STATUSES = [
  'pending',
  'processing',
  'paid',
  'failed',
  'cancelled',
  'partially_refunded',
  'refunded',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export const paymentStatusSchema = z.enum(PAYMENT_STATUSES);

export const FULFILLMENT_STATUSES = [
  'unfulfilled',
  'processing',
  'packed',
  'shipped',
  'delivered',
  'fulfilled_digital',
  'cancelled',
  'returned',
] as const;
export type FulfillmentStatus = (typeof FULFILLMENT_STATUSES)[number];
export const fulfillmentStatusSchema = z.enum(FULFILLMENT_STATUSES);

export const PAYMENT_VERIFICATION_SOURCES = [
  'webhook',
  'server_query',
  'admin_manual',
  'cod_settlement',
  'mock',
] as const;
export type PaymentVerificationSource =
  (typeof PAYMENT_VERIFICATION_SOURCES)[number];
export const paymentVerificationSourceSchema = z.enum(
  PAYMENT_VERIFICATION_SOURCES
);

export const MANUAL_REVIEW_STATUSES = [
  'awaiting_submission',
  'pending_review',
  'approved',
  'rejected',
] as const;
export type ManualReviewStatus = (typeof MANUAL_REVIEW_STATUSES)[number];
export const manualReviewStatusSchema = z.enum(MANUAL_REVIEW_STATUSES);

export const PAYMENT_TRANSACTION_TYPES = ['charge', 'refund'] as const;
export type PaymentTransactionType = (typeof PAYMENT_TRANSACTION_TYPES)[number];
export const paymentTransactionTypeSchema = z.enum(PAYMENT_TRANSACTION_TYPES);

export const PAYMENT_RECEIPT_ALLOWED_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;
export const paymentReceiptMimeSchema = z.enum(PAYMENT_RECEIPT_ALLOWED_MIMES);
export const MAX_PAYMENT_RECEIPT_BYTES = 10 * 1024 * 1024; // 10 MB

export const idempotencyKeySchema = z
  .string()
  .trim()
  .uuid('Idempotency-Key header must be a valid UUID');

export const couponCodeSchema = z
  .string()
  .trim()
  .min(3, 'Coupon code must be at least 3 characters')
  .max(40, 'Coupon code must not exceed 40 characters')
  .regex(/^[A-Za-z0-9_-]+$/, 'Coupon code may only contain letters, digits, hyphens, and underscores')
  .transform((v) => v.toUpperCase());

// --- Cart Schemas ---

export const addCartItemRequestSchema = z
  .object({
    itemType: cartItemTypeSchema,
    variantId: objectIdParamSchema.optional(),
    courseId: objectIdParamSchema.optional(),
    quantity: z.number().int().min(1).max(100).default(1),
  })
  .strict()
  .refine(
    (d) =>
      d.itemType === 'product_variant'
        ? Boolean(d.variantId) && !d.courseId
        : Boolean(d.courseId) && !d.variantId && d.quantity === 1,
    {
      message:
        'Provide variantId for product_variant items, or courseId with quantity 1 for course items',
    }
  );

export type AddCartItemRequestDto = z.infer<typeof addCartItemRequestSchema>;

export const updateCartItemRequestSchema = z
  .object({
    quantity: z.number().int().min(1).max(100),
  })
  .strict();

export type UpdateCartItemRequestDto = z.infer<
  typeof updateCartItemRequestSchema
>;

export const applyCouponRequestSchema = z
  .object({
    code: couponCodeSchema,
  })
  .strict();

export type ApplyCouponRequestDto = z.infer<typeof applyCouponRequestSchema>;

export const mergeCartRequestSchema = z
  .object({
    guestToken: z.string().trim().min(16).max(128),
  })
  .strict();

export type MergeCartRequestDto = z.infer<typeof mergeCartRequestSchema>;

export const hydratedCartItemDtoSchema = z
  .object({
    id: z.string().min(1),
    itemType: cartItemTypeSchema,
    productId: z.string().nullable(),
    variantId: z.string().nullable(),
    courseId: z.string().nullable(),
    slug: z.string().min(1),
    title: z.string().min(1),
    titleAr: z.string().nullable(),
    sku: z.string().nullable(),
    imageUrl: z.string().nullable(),
    quantity: z.number().int().min(1),
    unitPrice: piastersSchema,
    lineTotal: piastersSchema,
    isPhysical: z.boolean(),
    isDigital: z.boolean(),
    stockWarning: z.string().nullable(),
    availableQuantity: z.number().int().min(0).nullable(),
  })
  .strict();

export type HydratedCartItemDto = z.infer<typeof hydratedCartItemDtoSchema>;

export const hydratedCartDtoSchema = z
  .object({
    id: z.string().min(1),
    guestToken: z.string().nullable(),
    items: z.array(hydratedCartItemDtoSchema),
    couponCode: z.string().nullable(),
    hasPhysicalItems: z.boolean(),
    hasDigitalItems: z.boolean(),
    currency: z.literal(CURRENCY_EGP),
    subtotal: piastersSchema,
    discountTotal: piastersSchema,
    estimatedShippingTotal: piastersSchema,
    estimatedTaxTotal: piastersSchema,
    estimatedGrandTotal: piastersSchema,
    couponWarning: z.string().nullable(),
  })
  .strict();

export type HydratedCartDto = z.infer<typeof hydratedCartDtoSchema>;

// --- Coupon Schemas ---

export const createCouponRequestSchema = z
  .object({
    code: couponCodeSchema,
    description: z.string().trim().max(240).optional(),
    discountType: couponDiscountTypeSchema,
    discountValue: z.number().int().min(0).max(1_000_000_000),
    maxDiscountAmount: piastersSchema.nullable().optional(),
    minOrderAmount: piastersSchema.default(0),
    scope: couponScopeSchema.default('all'),
    applicableIds: z.array(objectIdParamSchema).max(200).default([]),
    startsAt: z.string().datetime().nullable().optional(),
    expiresAt: z.string().datetime().nullable().optional(),
    maxTotalUses: z.number().int().min(1).max(1_000_000).nullable().optional(),
    maxUsesPerUser: z.number().int().min(1).max(1000).default(1),
    firstOrderOnly: z.boolean().default(false),
    isActive: z.boolean().default(true),
  })
  .strict()
  .refine(
    (d) =>
      d.discountType === 'percentage'
        ? d.discountValue >= 1 && d.discountValue <= 100
        : d.discountType === 'fixed_amount'
          ? d.discountValue >= 100
          : d.discountValue === 0,
    {
      path: ['discountValue'],
      message:
        'Percentage coupons must be 1..100, fixed_amount >= 100 piasters, free_shipping must be 0',
    }
  )
  .refine(
    (d) =>
      !d.startsAt ||
      !d.expiresAt ||
      new Date(d.startsAt).getTime() < new Date(d.expiresAt).getTime(),
    {
      path: ['expiresAt'],
      message: 'expiresAt must be after startsAt',
    }
  );

export type CreateCouponRequestDto = z.infer<typeof createCouponRequestSchema>;

// Explicit update schema without `.default(...)` to avoid Zod v4 partial clobbering
export const updateCouponRequestSchema = z
  .object({
    description: z.string().trim().max(240).nullable().optional(),
    discountType: couponDiscountTypeSchema.optional(),
    discountValue: z.number().int().min(0).max(1_000_000_000).optional(),
    maxDiscountAmount: piastersSchema.nullable().optional(),
    minOrderAmount: piastersSchema.optional(),
    scope: couponScopeSchema.optional(),
    applicableIds: z.array(objectIdParamSchema).max(200).optional(),
    startsAt: z.string().datetime().nullable().optional(),
    expiresAt: z.string().datetime().nullable().optional(),
    maxTotalUses: z.number().int().min(1).max(1_000_000).nullable().optional(),
    maxUsesPerUser: z.number().int().min(1).max(1000).optional(),
    firstOrderOnly: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one coupon field must be provided',
  });

export type UpdateCouponRequestDto = z.infer<typeof updateCouponRequestSchema>;

export const couponDtoSchema = z
  .object({
    id: z.string().min(1),
    code: z.string().min(1),
    description: z.string().nullable(),
    discountType: couponDiscountTypeSchema,
    discountValue: z.number().int().min(0),
    maxDiscountAmount: piastersSchema.nullable(),
    minOrderAmount: piastersSchema,
    scope: couponScopeSchema,
    applicableIds: z.array(z.string()),
    startsAt: z.string().datetime().nullable(),
    expiresAt: z.string().datetime().nullable(),
    maxTotalUses: z.number().int().nullable(),
    usedCount: z.number().int().min(0),
    maxUsesPerUser: z.number().int().min(1),
    firstOrderOnly: z.boolean(),
    isActive: z.boolean(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type CouponDto = z.infer<typeof couponDtoSchema>;

// --- Checkout, Order & Payment Schemas ---

export const checkoutShippingAddressSchema = z
  .object({
    recipientName: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(7).max(25),
    country: z.string().trim().min(2).max(80).default('Egypt'),
    city: z.string().trim().min(2).max(80),
    line1: z.string().trim().min(3).max(200),
    line2: z.string().trim().max(200).nullable().optional(),
    postalCode: z.string().trim().max(30).nullable().optional(),
  })
  .strict();

export type CheckoutShippingAddressDto = z.infer<
  typeof checkoutShippingAddressSchema
>;

export const checkoutPreviewRequestSchema = z
  .object({
    shippingAddress: checkoutShippingAddressSchema.optional(),
    couponCode: couponCodeSchema.nullable().optional(),
  })
  .strict();

export type CheckoutPreviewRequestDto = z.infer<
  typeof checkoutPreviewRequestSchema
>;

export const checkoutSessionRequestSchema = z
  .object({
    paymentMethod: paymentMethodSchema,
    shippingAddress: checkoutShippingAddressSchema.optional(),
    couponCode: couponCodeSchema.nullable().optional(),
    customerNote: z.string().trim().max(400).optional(),
  })
  .strict();

export type CheckoutSessionRequestDto = z.infer<
  typeof checkoutSessionRequestSchema
>;

export const publicPaymentMethodDtoSchema = z
  .object({
    method: paymentMethodSchema,
    provider: paymentProviderSchema,
    displayLabel: z.string().min(1),
    displayLabelAr: z.string().min(1),
    description: z.string().min(1),
    descriptionAr: z.string().min(1),
    requiresManualReview: z.boolean(),
    physicalOnly: z.boolean(),
    reservationTtlMinutes: z.number().int().min(5),
    instructions: z.string().nullable(),
    instructionsAr: z.string().nullable(),
  })
  .strict();

export type PublicPaymentMethodDto = z.infer<
  typeof publicPaymentMethodDtoSchema
>;

export const checkoutPreviewDtoSchema = z
  .object({
    currency: z.literal(CURRENCY_EGP),
    hasPhysicalItems: z.boolean(),
    hasDigitalItems: z.boolean(),
    items: z.array(hydratedCartItemDtoSchema),
    subtotal: piastersSchema,
    discountTotal: piastersSchema,
    shippingTotal: piastersSchema,
    taxTotal: piastersSchema,
    grandTotal: piastersSchema,
    couponCode: z.string().nullable(),
    eligiblePaymentMethods: z.array(publicPaymentMethodDtoSchema),
  })
  .strict();

export type CheckoutPreviewDto = z.infer<typeof checkoutPreviewDtoSchema>;

export const orderItemSnapshotDtoSchema = z
  .object({
    itemType: cartItemTypeSchema,
    productId: z.string().nullable(),
    variantId: z.string().nullable(),
    courseId: z.string().nullable(),
    bundleCourseIds: z.array(z.string()),
    title: z.string().min(1),
    titleAr: z.string().nullable(),
    sku: z.string().nullable(),
    imageUrl: z.string().nullable(),
    quantity: z.number().int().min(1),
    unitPrice: piastersSchema,
    discountAllocated: piastersSchema,
    lineTotal: piastersSchema,
    fulfillmentStatus: fulfillmentStatusSchema,
  })
  .strict();

export type OrderItemSnapshotDto = z.infer<typeof orderItemSnapshotDtoSchema>;

export const orderPricingDtoSchema = z
  .object({
    currency: z.literal(CURRENCY_EGP),
    subtotal: piastersSchema,
    discountTotal: piastersSchema,
    shippingTotal: piastersSchema,
    taxTotal: piastersSchema,
    grandTotal: piastersSchema,
  })
  .strict();

export const orderStatusHistoryItemDtoSchema = z
  .object({
    statusType: z.enum(['payment', 'fulfillment']),
    from: z.string().nullable(),
    to: z.string().min(1),
    note: z.string().nullable(),
    actorId: z.string().nullable(),
    at: z.string().datetime(),
  })
  .strict();

export const orderDtoSchema = z
  .object({
    id: z.string().min(1),
    orderNumber: z.string().min(1),
    userId: z.string().min(1),
    hasPhysicalItems: z.boolean(),
    hasDigitalItems: z.boolean(),
    items: z.array(orderItemSnapshotDtoSchema),
    pricing: orderPricingDtoSchema,
    couponSnapshot: z
      .object({
        couponId: z.string().min(1),
        code: z.string().min(1),
        discountType: couponDiscountTypeSchema,
        discountAmount: piastersSchema,
      })
      .nullable(),
    shippingAddress: checkoutShippingAddressSchema.nullable(),
    shippingMethod: z
      .object({
        code: z.string().min(1),
        label: z.string().min(1),
        carrier: z.string().nullable(),
        trackingNumber: z.string().nullable(),
        shippedAt: z.string().datetime().nullable(),
        deliveredAt: z.string().datetime().nullable(),
      })
      .nullable(),
    paymentProvider: paymentProviderSchema,
    paymentMethod: paymentMethodSchema,
    paymentStatus: paymentStatusSchema,
    fulfillmentStatus: fulfillmentStatusSchema,
    refundedTotal: piastersSchema.default(0),
    reservationExpiresAt: z.string().datetime().nullable(),
    statusHistory: z.array(orderStatusHistoryItemDtoSchema),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type OrderDto = z.infer<typeof orderDtoSchema>;

export const manualReviewDtoSchema = z
  .object({
    required: z.boolean(),
    reviewStatus: manualReviewStatusSchema,
    transactionReference: z.string().nullable(),
    senderIdentifier: z.string().nullable(),
    hasReceipt: z.boolean(),
    receiptMimeType: z.string().nullable(),
    receiptSizeBytes: z.number().int().min(0).nullable(),
    submittedAt: z.string().datetime().nullable(),
    reviewedBy: z.string().nullable(),
    reviewedAt: z.string().datetime().nullable(),
    reviewNote: z.string().nullable(),
    rejectionReason: z.string().nullable(),
  })
  .strict();

export const codSettlementDtoSchema = z
  .object({
    confirmedBy: z.string().min(1),
    confirmedAt: z.string().datetime(),
    collectedAmount: piastersSchema,
    courierReference: z.string().nullable(),
    note: z.string().nullable(),
  })
  .strict();

export const paymentTransactionDtoSchema = z
  .object({
    id: z.string().min(1),
    orderId: z.string().min(1),
    userId: z.string().min(1),
    provider: paymentProviderSchema,
    paymentMethod: paymentMethodSchema,
    type: paymentTransactionTypeSchema,
    providerIntentId: z.string().nullable(),
    providerTransactionId: z.string().nullable(),
    referenceCode: z.string().nullable(),
    referenceExpiresAt: z.string().datetime().nullable(),
    amount: piastersSchema,
    refundedAmount: piastersSchema,
    currency: z.literal(CURRENCY_EGP),
    status: paymentStatusSchema,
    verificationSource: paymentVerificationSourceSchema.nullable(),
    paymentMethodSummary: z.string().nullable(),
    manualReview: manualReviewDtoSchema.nullable(),
    codSettlement: codSettlementDtoSchema.nullable(),
    failureCode: z.string().nullable(),
    failureMessage: z.string().nullable(),
    paidAt: z.string().datetime().nullable(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type PaymentTransactionDto = z.infer<typeof paymentTransactionDtoSchema>;

export const checkoutSessionResponseDtoSchema = z
  .object({
    order: orderDtoSchema,
    paymentTransaction: paymentTransactionDtoSchema,
    nextAction: z
      .object({
        type: z.enum([
          'redirect',
          'manual_transfer',
          'reference_code',
          'cod_pending',
          'mock_confirm',
        ]),
        redirectUrl: z.string().nullable(),
        referenceCode: z.string().nullable(),
        instructions: z.string().nullable(),
        instructionsAr: z.string().nullable(),
      })
      .strict(),
  })
  .strict();

export type CheckoutSessionResponseDto = z.infer<
  typeof checkoutSessionResponseDtoSchema
>;

export const manualReceiptUploadUrlRequestSchema = z
  .object({
    fileName: z.string().trim().min(1).max(180),
    mimeType: paymentReceiptMimeSchema,
    sizeBytes: z.number().int().min(1).max(MAX_PAYMENT_RECEIPT_BYTES),
  })
  .strict();

export type ManualReceiptUploadUrlRequestDto = z.infer<
  typeof manualReceiptUploadUrlRequestSchema
>;

export const manualReceiptUploadUrlResponseSchema = z
  .object({
    receiptStorageKey: z.string().min(1),
    uploadUrl: z.string().min(1),
    method: z.literal('PUT'),
    headers: z.record(z.string(), z.string()),
    expiresAt: z.string().datetime(),
  })
  .strict();

export type ManualReceiptUploadUrlResponseDto = z.infer<
  typeof manualReceiptUploadUrlResponseSchema
>;

export const manualPaymentSubmissionRequestSchema = z
  .object({
    transactionReference: z
      .string()
      .trim()
      .min(4, 'Transaction reference must be at least 4 characters')
      .max(120, 'Transaction reference is too long'),
    senderIdentifier: z.string().trim().min(2).max(120).optional(),
    receiptStorageKey: z.string().trim().min(5).max(260).nullable().optional(),
    receiptMimeType: paymentReceiptMimeSchema.nullable().optional(),
    receiptSizeBytes: z
      .number()
      .int()
      .min(1)
      .max(MAX_PAYMENT_RECEIPT_BYTES)
      .nullable()
      .optional(),
  })
  .strict();

export type ManualPaymentSubmissionRequestDto = z.infer<
  typeof manualPaymentSubmissionRequestSchema
>;

export const adminVerifyManualPaymentRequestSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    reviewNote: z
      .string()
      .trim()
      .min(5, 'Audit verification note is required (min 5 characters)')
      .max(500),
    rejectionReason: z.string().trim().min(3).max(300).optional(),
  })
  .strict()
  .refine(
    (d) => d.decision === 'approve' || Boolean(d.rejectionReason?.trim()),
    {
      path: ['rejectionReason'],
      message: 'rejectionReason is required when rejecting a manual payment',
    }
  );

export type AdminVerifyManualPaymentRequestDto = z.infer<
  typeof adminVerifyManualPaymentRequestSchema
>;

export const adminCodCollectRequestSchema = z
  .object({
    collectedAmount: piastersSchema,
    courierReference: z.string().trim().max(120).optional(),
    note: z.string().trim().max(400).optional(),
  })
  .strict();

export type AdminCodCollectRequestDto = z.infer<
  typeof adminCodCollectRequestSchema
>;

export const adminUpdateFulfillmentRequestSchema = z
  .object({
    fulfillmentStatus: fulfillmentStatusSchema,
    carrier: z.string().trim().max(120).nullable().optional(),
    trackingNumber: z.string().trim().max(120).nullable().optional(),
    note: z.string().trim().max(400).optional(),
  })
  .strict();

export type AdminUpdateFulfillmentRequestDto = z.infer<
  typeof adminUpdateFulfillmentRequestSchema
>;

export const adminRefundOrderRequestSchema = z
  .object({
    amount: piastersSchema
      .refine((v) => v > 0, 'Refund amount must be greater than 0')
      .optional(),
    reason: z
      .string()
      .trim()
      .min(5, 'Refund reason must be at least 5 characters')
      .max(400),
    restockPhysicalItems: z.boolean().default(false),
    revokeEnrollments: z.boolean().default(true),
    revokeCertificates: z.boolean().default(true),
    externalRefundReference: z.string().trim().max(120).optional(),
  })
  .strict();

export type AdminRefundOrderRequestDto = z.infer<
  typeof adminRefundOrderRequestSchema
>;

export const couponAnalyticsDtoSchema = z
  .object({
    couponId: z.string().min(1),
    code: z.string().min(1),
    discountType: couponDiscountTypeSchema,
    isActive: z.boolean(),
    usedCount: z.number().int().min(0),
    maxTotalUses: z.number().int().nullable(),
    totalDiscountGranted: piastersSchema,
    uniqueUsers: z.number().int().min(0),
  })
  .strict();

export type CouponAnalyticsDto = z.infer<typeof couponAnalyticsDtoSchema>;

export const listAdminOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  paymentStatus: paymentStatusSchema.optional(),
  paymentMethod: paymentMethodSchema.optional(),
  fulfillmentStatus: fulfillmentStatusSchema.optional(),
  q: z.string().trim().min(1).max(120).optional(),
});

export type ListAdminOrdersQueryDto = z.infer<
  typeof listAdminOrdersQuerySchema
>;

export const listManualReviewsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  reviewStatus: manualReviewStatusSchema.optional(),
});

export type ListManualReviewsQueryDto = z.infer<
  typeof listManualReviewsQuerySchema
>;
