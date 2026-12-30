import crypto from 'node:crypto';
import mongoose, {
  Types,
  type ClientSession,
  type Connection,
} from 'mongoose';
import {
  API_ERROR_CODES,
  CURRENCY_EGP,
  PERMISSIONS,
  type AdminCodCollectRequestDto,
  type AdminRefundOrderRequestDto,
  type AdminUpdateFulfillmentRequestDto,
  type CheckoutPreviewDto,
  type CheckoutPreviewRequestDto,
  type CheckoutSessionRequestDto,
  type CheckoutSessionResponseDto,
  type ListAdminOrdersQueryDto,
  type OrderDto,
  type PaginationMeta,
  type PaymentTransactionDto,
  type PaymentVerificationSource,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableEntityError,
  ValidationError,
} from '../../errors/index.js';
import type { IEmailProvider } from '../../providers/email/email.interface.js';
import type { PaymentProviderRegistry } from '../../providers/payments/index.js';
import { withTransaction } from '../../utils/transaction.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import type { CartService } from '../cart/cart.service.js';
import type {
  CouponsService,
  UserOrderHistoryChecker,
} from '../coupons/coupon.service.js';
import type { EnrollmentsService } from '../enrollments/enrollment.service.js';
import type { InventoryService } from '../inventory/inventory.service.js';
import type {
  OrderPaymentCallbacks,
  PaymentsService,
} from '../payments/payment.service.js';
import type { UsersService } from '../users/users.service.js';
import { generateOrderInvoicePdf } from './invoice-pdf.js';
import { toOrderDto } from './order.dto.js';
import { getOrderModel, type OrderRecord } from './order.model.js';

const DEFAULT_MAX_PENDING_PHYSICAL_ORDERS = 3;

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 11000
  );
}

function buildPagination(
  page: number,
  limit: number,
  total: number
): PaginationMeta {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    page,
    limit,
    total,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1,
  };
}

function generateOrderNumber(): string {
  const year = new Date().getUTCFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `ORD-${year}-${suffix}`;
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildShippingNotificationEmail(params: {
  to: string;
  orderNumber: string;
  carrier: string;
  trackingNumber: string;
}): { to: string; subject: string; text: string; html: string } {
  const safeOrderNum = escapeHtml(params.orderNumber);
  const safeCarrier = escapeHtml(params.carrier);
  const safeTracking = escapeHtml(params.trackingNumber);
  return {
    to: params.to,
    subject: `Order ${params.orderNumber} Shipped / تم شحن طلبك ${params.orderNumber}`,
    text: `Your order ${params.orderNumber} has shipped via ${params.carrier}. Tracking number: ${params.trackingNumber}.`,
    html: `<p>Your order <strong>${safeOrderNum}</strong> has shipped via <strong>${safeCarrier}</strong>.</p><p>Tracking number: <code>${safeTracking}</code></p>`,
  };
}

export interface OrderCertificateRevoker {
  revokeCertificatesForOrder(
    auth: AuthContext,
    params: {
      userId: string;
      courseIds: readonly string[];
      orderId: string;
      reason: string;
    },
    session?: ClientSession
  ): Promise<Array<{ id: string; certificateCode: string }>>;
  recordRefundCertificateRevocationAudits(
    auth: AuthContext,
    revoked: ReadonlyArray<{ id: string; certificateCode: string }>,
    orderId: string,
    reason: string,
    meta?: RequestMetadata
  ): Promise<void>;
}

export interface OrdersServiceDeps {
  cartService: CartService;
  inventoryService: InventoryService;
  enrollmentsService: EnrollmentsService;
  couponsService: CouponsService;
  paymentsService: PaymentsService;
  paymentRegistry: PaymentProviderRegistry;
  usersService: UsersService;
  auditService: AuditService;
  emailProvider?: IEmailProvider;
  maxPendingPhysicalOrders?: number;
  connection?: Connection;
}

export class OrdersService
  implements OrderPaymentCallbacks, UserOrderHistoryChecker
{
  private readonly cartService: CartService;
  private readonly inventoryService: InventoryService;
  private readonly enrollmentsService: EnrollmentsService;
  private readonly couponsService: CouponsService;
  private readonly paymentsService: PaymentsService;
  private readonly paymentRegistry: PaymentProviderRegistry;
  private readonly usersService: UsersService;
  private readonly auditService: AuditService;
  private readonly emailProvider: IEmailProvider | undefined;
  private certificatesRevoker: OrderCertificateRevoker | null = null;
  private readonly maxPendingPhysicalOrders: number;
  private readonly connection: Connection;
  private initPromise: Promise<void> | null = null;

  constructor(deps: OrdersServiceDeps) {
    this.cartService = deps.cartService;
    this.inventoryService = deps.inventoryService;
    this.enrollmentsService = deps.enrollmentsService;
    this.couponsService = deps.couponsService;
    this.paymentsService = deps.paymentsService;
    this.paymentRegistry = deps.paymentRegistry;
    this.usersService = deps.usersService;
    this.auditService = deps.auditService;
    this.emailProvider = deps.emailProvider;
    this.maxPendingPhysicalOrders =
      deps.maxPendingPhysicalOrders ?? DEFAULT_MAX_PENDING_PHYSICAL_ORDERS;
    this.connection = deps.connection ?? mongoose.connection;

    this.paymentsService.setOrderCallbacks(this);
    this.couponsService.setOrderHistoryChecker(this);
  }

  setCertificatesRevoker(revoker: OrderCertificateRevoker): void {
    this.certificatesRevoker = revoker;
  }

  private get OrderModel() {
    return getOrderModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = this.OrderModel.init()
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  async getOrderDtoById(
    orderId: Types.ObjectId,
    session?: ClientSession
  ): Promise<OrderDto | null> {
    await this.ensureModelsReady();
    const q = this.OrderModel.findById(orderId);
    if (session) q.session(session);
    const rec = await q.lean<OrderRecord | null>().exec();
    return rec ? toOrderDto(rec) : null;
  }

  async onManualEvidenceSubmitted(orderId: Types.ObjectId): Promise<void> {
    await this.ensureModelsReady();
    // Prevent expiry worker from auto-cancelling orders with submitted InstaPay transfer evidence (R-07)
    await this.OrderModel.updateOne(
      { _id: orderId, paymentStatus: 'pending' },
      { $set: { reservationExpiresAt: null } }
    ).exec();
  }

  private async buildIdempotentReplayResponse(
    existingOrder: OrderRecord
  ): Promise<CheckoutSessionResponseDto> {
    const existingTx =
      await this.paymentsService.getLatestTransactionForOrder(
        existingOrder._id,
        { includeAdminFields: false }
      );
    if (!existingTx) {
      throw new ConflictError(
        'Existing idempotent order found without a payment transaction'
      );
    }
    const cfg = this.paymentRegistry
      .listEligibleMethods({
        hasPhysicalItems: existingOrder.hasPhysicalItems,
        hasDigitalItems: existingOrder.hasDigitalItems,
      })
      .find((m) => m.method === existingOrder.paymentMethod);

    return {
      order: toOrderDto(existingOrder),
      paymentTransaction: existingTx,
      nextAction: {
        type:
          existingOrder.paymentMethod === 'instapay_manual'
            ? 'manual_transfer'
            : existingOrder.paymentMethod === 'cod'
              ? 'cod_pending'
              : existingOrder.paymentMethod === 'mock'
                ? 'mock_confirm'
                : 'reference_code',
        redirectUrl: null,
        referenceCode: existingTx.referenceCode,
        instructions: cfg?.instructions ?? null,
        instructionsAr: cfg?.instructionsAr ?? null,
      },
    };
  }

  async hasVerifiedProductPurchase(
    userId: string,
    productId: string
  ): Promise<boolean> {
    await this.ensureModelsReady();
    const exists = await this.OrderModel.exists({
      userId: new Types.ObjectId(userId),
      paymentStatus: { $in: ['paid', 'partially_refunded'] },
      'items.productId': new Types.ObjectId(productId),
    }).exec();
    return Boolean(exists);
  }

  async hasPriorPaidOrder(userId: string): Promise<boolean> {
    await this.ensureModelsReady();
    const exists = await this.OrderModel.exists({
      userId: new Types.ObjectId(userId),
      paymentStatus: { $in: ['paid', 'partially_refunded', 'refunded'] },
    }).exec();
    return Boolean(exists);
  }

  async previewCheckout(
    auth: AuthContext,
    dto: CheckoutPreviewRequestDto
  ): Promise<CheckoutPreviewDto> {
    const hydrated = await this.cartService.hydrateCartInternal(
      { userId: auth.userId },
      dto.couponCode !== undefined ? { couponOverride: dto.couponCode } : {}
    );

    const eligiblePaymentMethods = this.paymentRegistry.listEligibleMethods({
      hasPhysicalItems: hydrated.cart.hasPhysicalItems,
      hasDigitalItems: hydrated.cart.hasDigitalItems,
      grandTotal: hydrated.cart.estimatedGrandTotal,
    });

    return {
      currency: CURRENCY_EGP,
      hasPhysicalItems: hydrated.cart.hasPhysicalItems,
      hasDigitalItems: hydrated.cart.hasDigitalItems,
      items: hydrated.cart.items,
      subtotal: hydrated.cart.subtotal,
      discountTotal: hydrated.cart.discountTotal,
      shippingTotal: hydrated.cart.estimatedShippingTotal,
      taxTotal: hydrated.cart.estimatedTaxTotal,
      grandTotal: hydrated.cart.estimatedGrandTotal,
      couponCode: hydrated.cart.couponCode,
      eligiblePaymentMethods,
    };
  }

  async createCheckoutSession(
    auth: AuthContext,
    dto: CheckoutSessionRequestDto,
    idempotencyKey: string,
    meta: RequestMetadata = {}
  ): Promise<CheckoutSessionResponseDto> {
    await this.ensureModelsReady();

    const userObjectId = new Types.ObjectId(auth.userId);

    // 1. Idempotency replay check for (userId, idempotencyKey)
    const existingOrder = await this.OrderModel.findOne({
      userId: userObjectId,
      idempotencyKey,
    })
      .lean<OrderRecord | null>()
      .exec();

    if (existingOrder) {
      return this.buildIdempotentReplayResponse(existingOrder);
    }

    // 2. Hydrate & validate cart contents
    const hydrated = await this.cartService.hydrateCartInternal(
      { userId: auth.userId },
      dto.couponCode !== undefined ? { couponOverride: dto.couponCode } : {}
    );

    if (hydrated.checkoutItems.length === 0) {
      throw new UnprocessableEntityError('Cannot checkout with an empty cart');
    }

    // Fail closed if either explicit or cart-saved coupon became ineligible
    if (hydrated.cart.couponWarning) {
      throw new UnprocessableEntityError(
        hydrated.cart.couponWarning,
        API_ERROR_CODES.COUPON_INVALID
      );
    }

    // FR-CHK-02 / R-12: Prevent re-purchasing any course the user already owns
    for (const item of hydrated.checkoutItems) {
      if (item.itemType === 'course' && item.courseId) {
        const alreadyEnrolled =
          await this.enrollmentsService.hasActiveEnrollment(
            auth.userId,
            item.courseId
          );
        if (alreadyEnrolled) {
          throw new ConflictError(
            'You are already enrolled in one or more courses in your cart',
            API_ERROR_CODES.ALREADY_ENROLLED
          );
        }
      }
    }

    const stockIssue = hydrated.checkoutItems.find((i) => i.stockWarning);
    if (stockIssue) {
      throw new ConflictError(
        `Insufficient stock for ${stockIssue.title}: ${stockIssue.stockWarning}`,
        API_ERROR_CODES.INSUFFICIENT_STOCK
      );
    }

    if (hydrated.cart.hasPhysicalItems && !dto.shippingAddress) {
      throw new ValidationError(
        [
          {
            field: 'shippingAddress',
            issue: 'Shipping address is required for orders containing physical hardware',
          },
        ],
        'Shipping address is required for physical hardware orders'
      );
    }

    // 3. Validate payment method eligibility (enforces COD physical-only, COD cap, enabled gateways)
    const { config: methodConfig } = this.paymentRegistry.resolveForCheckout({
      method: dto.paymentMethod,
      hasPhysicalItems: hydrated.cart.hasPhysicalItems,
      hasDigitalItems: hydrated.cart.hasDigitalItems,
      grandTotal: hydrated.cart.estimatedGrandTotal,
    });

    // 4. Enforce max concurrent pending physical orders per user
    if (hydrated.cart.hasPhysicalItems) {
      const pendingPhysicalCount = await this.OrderModel.countDocuments({
        userId: userObjectId,
        hasPhysicalItems: true,
        paymentStatus: { $in: ['pending', 'processing'] },
      }).exec();
      if (pendingPhysicalCount >= this.maxPendingPhysicalOrders) {
        throw new UnprocessableEntityError(
          `You cannot have more than ${this.maxPendingPhysicalOrders} pending physical orders at once`,
          API_ERROR_CODES.PAYMENT_LIMIT_EXCEEDED
        );
      }
    }

    const userContact = await this.usersService.getUserContactSummary(
      auth.userId
    );
    const orderObjectId = new Types.ObjectId();
    const orderNumber = generateOrderNumber();
    const reservationExpiresAt = new Date(
      Date.now() + methodConfig.reservationTtlMinutes * 60 * 1000
    );

    // 5. Atomic MongoDB transaction: reserve stock -> claim coupon -> create Order -> create PaymentTransaction
    let result: {
      order: OrderDto;
      paymentTransaction: PaymentTransactionDto;
      nextAction: CheckoutSessionResponseDto['nextAction'];
    };
    try {
      result = await withTransaction<{
        order: OrderDto;
        paymentTransaction: PaymentTransactionDto;
        nextAction: CheckoutSessionResponseDto['nextAction'];
      }>(
        async (session) => {
          for (const item of hydrated.checkoutItems) {
            if (item.itemType === 'product_variant' && item.variantId) {
              await this.inventoryService.reserveStock(
                {
                  variantId: new Types.ObjectId(item.variantId),
                  quantity: item.quantity,
                  orderId: orderObjectId.toString(),
                  actorId: auth.userId,
                  reason: `Checkout reservation for ${orderNumber}`,
                },
                session
              );
            }
          }

          if (
            hydrated.couponId &&
            hydrated.cart.couponCode &&
            hydrated.couponDiscountType
          ) {
            await this.couponsService.claimCouponForOrder(
              {
                couponId: new Types.ObjectId(hydrated.couponId),
                userId: userObjectId,
                orderId: orderObjectId,
                discountApplied: hydrated.cart.discountTotal,
              },
              session
            );
          }

        const [createdOrder] = await this.OrderModel.create(
          [
            {
              _id: orderObjectId,
              orderNumber,
              userId: userObjectId,
              idempotencyKey,
              hasPhysicalItems: hydrated.cart.hasPhysicalItems,
              hasDigitalItems: hydrated.cart.hasDigitalItems,
              items: hydrated.checkoutItems.map((item) => ({
                itemType: item.itemType,
                productId: item.productId
                  ? new Types.ObjectId(item.productId)
                  : null,
                variantId: item.variantId
                  ? new Types.ObjectId(item.variantId)
                  : null,
                courseId: item.courseId
                  ? new Types.ObjectId(item.courseId)
                  : null,
                bundleCourseIds: item.bundleCourseIds.map(
                  (id) => new Types.ObjectId(id)
                ),
                title: item.title,
                titleAr: item.titleAr,
                sku: item.sku,
                imageUrl: item.imageUrl,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
                costPriceSnapshot: item.costPriceSnapshot,
                discountAllocated: 0,
                lineTotal: item.lineTotal,
                fulfillmentStatus: 'unfulfilled',
              })),
              pricing: {
                currency: CURRENCY_EGP,
                subtotal: hydrated.cart.subtotal,
                discountTotal: hydrated.cart.discountTotal,
                shippingTotal: hydrated.cart.estimatedShippingTotal,
                taxTotal: hydrated.cart.estimatedTaxTotal,
                grandTotal: hydrated.cart.estimatedGrandTotal,
              },
              couponSnapshot:
                hydrated.couponId &&
                hydrated.cart.couponCode &&
                hydrated.couponDiscountType
                  ? {
                      couponId: new Types.ObjectId(hydrated.couponId),
                      code: hydrated.cart.couponCode,
                      discountType: hydrated.couponDiscountType,
                      discountAmount: hydrated.cart.discountTotal,
                    }
                  : null,
              shippingAddress:
                hydrated.cart.hasPhysicalItems && dto.shippingAddress
                  ? {
                      recipientName: dto.shippingAddress.recipientName,
                      phone: dto.shippingAddress.phone,
                      country: dto.shippingAddress.country,
                      city: dto.shippingAddress.city,
                      line1: dto.shippingAddress.line1,
                      line2: dto.shippingAddress.line2 ?? null,
                      postalCode: dto.shippingAddress.postalCode ?? null,
                    }
                  : null,
              shippingMethod: hydrated.cart.hasPhysicalItems
                ? {
                    code: 'standard_egypt',
                    label: 'Standard Shipping (Egypt)',
                    carrier: null,
                    trackingNumber: null,
                    shippedAt: null,
                    deliveredAt: null,
                  }
                : null,
              paymentProvider: methodConfig.provider,
              paymentMethod: methodConfig.method,
              // CRITICAL: Always starts as pending (including COD)
              paymentStatus: 'pending',
              fulfillmentStatus: 'unfulfilled',
              stockReserved: hydrated.cart.hasPhysicalItems,
              stockCommitted: false,
              reservationExpiresAt:
                methodConfig.method === 'cod' ? null : reservationExpiresAt,
              statusHistory: [
                {
                  statusType: 'payment',
                  from: null,
                  to: 'pending',
                  note: dto.customerNote ?? 'Order initialized at checkout',
                  actorId: userObjectId,
                  at: new Date(),
                },
              ],
            },
          ],
          { session }
        );

        if (!createdOrder) {
          throw new Error('Failed to create order record');
        }

        const { transaction, intentResult } =
          await this.paymentsService.createInitialTransaction(
            {
              orderId: createdOrder._id,
              orderNumber,
              userId: userObjectId,
              customerEmail:
                userContact?.email ?? `user-${auth.userId}@robotics-platform.local`,
              customerName:
                dto.shippingAddress?.recipientName ??
                userContact?.fullName ??
                auth.userId,
              customerPhone: dto.shippingAddress?.phone ?? null,
              provider: methodConfig.provider,
              paymentMethod: methodConfig.method,
              amount: createdOrder.pricing.grandTotal,
              idempotencyKey,
              expiresAt: reservationExpiresAt,
            },
            session
          );

        // Clear cart immediately for offline/manual methods so customer starts fresh
        if (
          methodConfig.method === 'cod' ||
          methodConfig.method === 'instapay_manual'
        ) {
          await this.cartService.clearUserCart(userObjectId, session);
        }

          return {
            order: toOrderDto(createdOrder.toObject()),
            paymentTransaction: transaction,
            nextAction: intentResult.nextAction,
          };
        },
        { connection: this.connection }
      );
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const committed = await this.OrderModel.findOne({
          userId: userObjectId,
          idempotencyKey,
        })
          .lean<OrderRecord | null>()
          .exec();
        if (committed) {
          return this.buildIdempotentReplayResponse(committed);
        }
      }
      throw error;
    }

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'orders.created',
      resourceType: 'order',
      resourceId: result.order.id,
      after: {
        orderNumber: result.order.orderNumber,
        paymentMethod: result.order.paymentMethod,
        grandTotal: result.order.pricing.grandTotal,
      },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return result;
  }

  /**
   * Transactional server-verified payment confirmation.
   * Atomically deducts reserved stock ONCE, grants course/bundle enrollments idempotently,
   * records coupon redemption, and clears user cart.
   */
  async confirmOrderPaid(
    params: {
      orderId: Types.ObjectId;
      verificationSource: PaymentVerificationSource;
      actorId: string | null;
      note: string;
      preserveFulfillmentStatus?: boolean;
    },
    session: ClientSession
  ): Promise<OrderDto> {
    await this.ensureModelsReady();

    const order = await this.OrderModel.findById(params.orderId)
      .session(session)
      .exec();
    if (!order) {
      throw new NotFoundError('Order not found');
    }

    // Idempotent guard: already paid -> return without re-deducting stock
    if (order.paymentStatus === 'paid') {
      return toOrderDto(order.toObject());
    }

    if (
      order.paymentStatus === 'cancelled' ||
      order.fulfillmentStatus === 'cancelled'
    ) {
      throw new UnprocessableEntityError(
        'Cannot confirm payment on a cancelled order',
        API_ERROR_CODES.INVALID_STATE_TRANSITION
      );
    }

    const prevPaymentStatus = order.paymentStatus;
    order.paymentStatus = 'paid';
    order.reservationExpiresAt = null;
    order.statusHistory.push({
      statusType: 'payment',
      from: prevPaymentStatus,
      to: 'paid',
      note: `${params.note} [${params.verificationSource}]`,
      actorId: params.actorId ? new Types.ObjectId(params.actorId) : null,
      at: new Date(),
    });

    // Deduct reserved physical stock strictly ONCE
    if (order.stockReserved && !order.stockCommitted) {
      for (const item of order.items) {
        if (item.itemType === 'product_variant' && item.variantId) {
          await this.inventoryService.commitReservedStock(
            {
              variantId: item.variantId,
              quantity: item.quantity,
              orderId: order._id.toString(),
              actorId: params.actorId,
              reason: `Confirmed sale deduction for ${order.orderNumber}`,
            },
            session
          );
        }
      }
      order.stockReserved = false;
      order.stockCommitted = true;
    }

    // Idempotently grant LMS enrollments for purchased courses & hardware bundles
    const directCourseIds: Types.ObjectId[] = [];
    const bundleCourseIds: Types.ObjectId[] = [];
    for (const item of order.items) {
      if (item.itemType === 'course' && item.courseId) {
        directCourseIds.push(item.courseId);
        item.fulfillmentStatus = 'fulfilled_digital';
      } else if (item.bundleCourseIds.length > 0) {
        bundleCourseIds.push(...item.bundleCourseIds);
      }
    }

    if (directCourseIds.length > 0) {
      await this.enrollmentsService.grantOrderEnrollments(
        {
          userId: order.userId,
          orderId: order._id,
          courseIds: directCourseIds,
          source: 'purchase',
        },
        session
      );
    }
    if (bundleCourseIds.length > 0) {
      await this.enrollmentsService.grantOrderEnrollments(
        {
          userId: order.userId,
          orderId: order._id,
          courseIds: bundleCourseIds,
          source: 'bundle',
        },
        session
      );
    }

    // Digital-only orders auto-transition fulfillmentStatus unless preserving COD fulfillment
    if (
      !params.preserveFulfillmentStatus &&
      !order.hasPhysicalItems &&
      order.hasDigitalItems
    ) {
      const prevFulfillment = order.fulfillmentStatus;
      order.fulfillmentStatus = 'fulfilled_digital';
      order.statusHistory.push({
        statusType: 'fulfillment',
        from: prevFulfillment,
        to: 'fulfilled_digital',
        note: 'Digital course enrollments unlocked upon verified payment',
        actorId: params.actorId ? new Types.ObjectId(params.actorId) : null,
        at: new Date(),
      });
    }

    if (order.couponSnapshot) {
      await this.couponsService.recordRedemption(
        {
          couponId: order.couponSnapshot.couponId,
          userId: order.userId,
          orderId: order._id,
          discountApplied: order.couponSnapshot.discountAmount,
        },
        session
      );
    }

    await order.save({ session });
    await this.cartService.clearUserCart(order.userId, session);

    return toOrderDto(order.toObject());
  }

  async markOrderPaymentFailed(
    params: {
      orderId: Types.ObjectId;
      actorId: string | null;
      note: string;
    },
    session: ClientSession
  ): Promise<OrderDto> {
    await this.ensureModelsReady();

    const order = await this.OrderModel.findById(params.orderId)
      .session(session)
      .exec();
    if (!order) {
      throw new NotFoundError('Order not found');
    }

    const prevStatus = order.paymentStatus;
    order.paymentStatus = 'failed';
    order.reservationExpiresAt = null;
    order.statusHistory.push({
      statusType: 'payment',
      from: prevStatus,
      to: 'failed',
      note: params.note,
      actorId: params.actorId ? new Types.ObjectId(params.actorId) : null,
      at: new Date(),
    });

    if (order.stockReserved && !order.stockCommitted) {
      for (const item of order.items) {
        if (item.itemType === 'product_variant' && item.variantId) {
          await this.inventoryService.releaseReservedStock(
            {
              variantId: item.variantId,
              quantity: item.quantity,
              orderId: order._id.toString(),
              actorId: params.actorId,
              reason: `Payment failed/rejected release for ${order.orderNumber}`,
            },
            session
          );
        }
      }
      order.stockReserved = false;
    }

    if (order.couponSnapshot) {
      await this.couponsService.releaseCouponForOrder(
        {
          couponId: order.couponSnapshot.couponId,
          orderId: order._id,
        },
        session
      );
    }

    await order.save({ session });
    return toOrderDto(order.toObject());
  }

  async cancelOrderFromPayment(
    params: {
      orderId: Types.ObjectId;
      actorId: string | null;
      note: string;
      referenceType?: 'order' | 'expiry_job';
    },
    session: ClientSession
  ): Promise<OrderDto> {
    await this.ensureModelsReady();

    const order = await this.OrderModel.findById(params.orderId)
      .session(session)
      .exec();
    if (!order) {
      throw new NotFoundError('Order not found');
    }

    const prevPayment = order.paymentStatus;
    const prevFulfillment = order.fulfillmentStatus;
    order.paymentStatus = 'cancelled';
    order.fulfillmentStatus = 'cancelled';
    order.reservationExpiresAt = null;
    order.statusHistory.push({
      statusType: 'payment',
      from: prevPayment,
      to: 'cancelled',
      note: params.note,
      actorId: params.actorId ? new Types.ObjectId(params.actorId) : null,
      at: new Date(),
    });
    if (prevFulfillment !== 'cancelled') {
      order.statusHistory.push({
        statusType: 'fulfillment',
        from: prevFulfillment,
        to: 'cancelled',
        note: params.note,
        actorId: params.actorId ? new Types.ObjectId(params.actorId) : null,
        at: new Date(),
      });
    }

    if (order.stockReserved && !order.stockCommitted) {
      for (const item of order.items) {
        if (item.itemType === 'product_variant' && item.variantId) {
          await this.inventoryService.releaseReservedStock(
            {
              variantId: item.variantId,
              quantity: item.quantity,
              orderId: order._id.toString(),
              ...(params.referenceType
                ? { referenceType: params.referenceType }
                : {}),
              actorId: params.actorId,
              reason: params.note,
            },
            session
          );
        }
      }
      order.stockReserved = false;
    }

    if (order.couponSnapshot) {
      await this.couponsService.releaseCouponForOrder(
        {
          couponId: order.couponSnapshot.couponId,
          orderId: order._id,
        },
        session
      );
    }

    await order.save({ session });
    return toOrderDto(order.toObject());
  }

  async listMyOrders(auth: AuthContext): Promise<OrderDto[]> {
    await this.ensureModelsReady();
    const records = await this.OrderModel.find({
      userId: new Types.ObjectId(auth.userId),
    })
      .sort({ createdAt: -1 })
      .lean<OrderRecord[]>()
      .exec();
    return records.map(toOrderDto);
  }

  async getOrderDetail(
    auth: AuthContext,
    orderId: string
  ): Promise<{ order: OrderDto; paymentTransaction: PaymentTransactionDto | null }> {
    await this.ensureModelsReady();
    const record = await this.OrderModel.findById(new Types.ObjectId(orderId))
      .lean<OrderRecord | null>()
      .exec();
    if (!record) {
      throw new NotFoundError('Order not found');
    }

    const canReadAny = auth.permissions.includes(PERMISSIONS.ORDERS_READ_ANY);
    if (!canReadAny && record.userId.toString() !== auth.userId) {
      throw new ForbiddenError('You do not have permission to view this order');
    }

    const includeAdminFields =
      auth.permissions.includes(PERMISSIONS.PAYMENTS_READ_ANY) ||
      auth.permissions.includes(PERMISSIONS.PAYMENTS_MANUAL_VERIFY);

    const tx = await this.paymentsService.getLatestTransactionForOrder(
      record._id,
      { includeAdminFields }
    );
    return { order: toOrderDto(record), paymentTransaction: tx };
  }

  async getOrderPaymentStatus(
    auth: AuthContext,
    orderId: string
  ): Promise<{
    orderId: string;
    orderNumber: string;
    paymentStatus: OrderDto['paymentStatus'];
    fulfillmentStatus: OrderDto['fulfillmentStatus'];
    paymentMethod: OrderDto['paymentMethod'];
    paymentTransaction: PaymentTransactionDto | null;
  }> {
    const { order, paymentTransaction } = await this.getOrderDetail(
      auth,
      orderId
    );
    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      paymentStatus: order.paymentStatus,
      fulfillmentStatus: order.fulfillmentStatus,
      paymentMethod: order.paymentMethod,
      paymentTransaction,
    };
  }

  async cancelOrder(
    auth: AuthContext,
    orderId: string,
    meta: RequestMetadata = {}
  ): Promise<OrderDto> {
    await this.ensureModelsReady();

    const cancelled = await withTransaction<OrderDto>(
      async (session) => {
        const order = await this.OrderModel.findById(new Types.ObjectId(orderId))
          .session(session)
          .exec();
        if (!order) {
          throw new NotFoundError('Order not found');
        }

        const isAdmin = auth.permissions.includes(PERMISSIONS.ORDERS_UPDATE_ANY);
        if (!isAdmin && order.userId.toString() !== auth.userId) {
          throw new ForbiddenError('You do not own this order');
        }

        if (order.paymentStatus === 'paid') {
          throw new UnprocessableEntityError(
            'Paid orders cannot be cancelled directly; request a refund instead'
          );
        }
        if (
          order.fulfillmentStatus === 'shipped' ||
          order.fulfillmentStatus === 'delivered'
        ) {
          throw new UnprocessableEntityError(
            'Shipped or delivered orders cannot be cancelled'
          );
        }
        if (order.paymentStatus === 'cancelled') {
          return toOrderDto(order.toObject());
        }

        await this.paymentsService.cancelPendingTransactionsForOrder(
          order._id,
          'Order cancelled',
          session
        );
        return this.cancelOrderFromPayment(
          {
            orderId: order._id,
            actorId: auth.userId,
            note: 'Order cancelled',
          },
          session
        );
      },
      { connection: this.connection }
    );

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'orders.cancelled',
      resourceType: 'order',
      resourceId: orderId,
      after: { paymentStatus: 'cancelled' },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return cancelled;
  }

  async listAdminOrders(
    query: ListAdminOrdersQueryDto
  ): Promise<{ items: OrderDto[]; pagination: PaginationMeta }> {
    await this.ensureModelsReady();

    const filter: Record<string, unknown> = {};
    if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
    if (query.paymentMethod) filter.paymentMethod = query.paymentMethod;
    if (query.fulfillmentStatus) {
      filter.fulfillmentStatus = query.fulfillmentStatus;
    }
    if (query.q) {
      const escaped = query.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.orderNumber = { $regex: escaped, $options: 'i' };
    }

    const skip = (query.page - 1) * query.limit;
    const [records, total] = await Promise.all([
      this.OrderModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean<OrderRecord[]>()
        .exec(),
      this.OrderModel.countDocuments(filter).exec(),
    ]);

    return {
      items: records.map(toOrderDto),
      pagination: buildPagination(query.page, query.limit, total),
    };
  }

  async adminUpdateFulfillment(
    auth: AuthContext,
    orderId: string,
    dto: AdminUpdateFulfillmentRequestDto,
    meta: RequestMetadata = {}
  ): Promise<OrderDto> {
    await this.ensureModelsReady();

    const order = await this.OrderModel.findById(
      new Types.ObjectId(orderId)
    ).exec();
    if (!order) {
      throw new NotFoundError('Order not found');
    }

    const prevFulfillment = order.fulfillmentStatus;
    if (prevFulfillment === 'cancelled') {
      throw new UnprocessableEntityError(
        'Cannot update fulfillment status of a cancelled order',
        API_ERROR_CODES.INVALID_STATE_TRANSITION
      );
    }
    if (dto.fulfillmentStatus === 'cancelled') {
      throw new UnprocessableEntityError(
        'Use the order cancellation endpoint to cancel orders and release stock',
        API_ERROR_CODES.INVALID_STATE_TRANSITION
      );
    }
    order.fulfillmentStatus = dto.fulfillmentStatus;
    if (order.shippingMethod) {
      if (dto.carrier !== undefined) order.shippingMethod.carrier = dto.carrier;
      if (dto.trackingNumber !== undefined) {
        order.shippingMethod.trackingNumber = dto.trackingNumber;
      }
      if (dto.fulfillmentStatus === 'shipped' && !order.shippingMethod.shippedAt) {
        order.shippingMethod.shippedAt = new Date();
      }
      if (
        dto.fulfillmentStatus === 'delivered' &&
        !order.shippingMethod.deliveredAt
      ) {
        order.shippingMethod.deliveredAt = new Date();
      }
    }
    // Note: Fulfillment updates NEVER mutate `paymentStatus` (COD cash settlement is independent)
    order.statusHistory.push({
      statusType: 'fulfillment',
      from: prevFulfillment,
      to: dto.fulfillmentStatus,
      note: dto.note ?? null,
      actorId: new Types.ObjectId(auth.userId),
      at: new Date(),
    });

    await order.save();
    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'orders.fulfillment_updated',
      resourceType: 'order',
      resourceId: orderId,
      before: { fulfillmentStatus: prevFulfillment },
      after: {
        fulfillmentStatus: dto.fulfillmentStatus,
        carrier: dto.carrier ?? null,
        trackingNumber: dto.trackingNumber ?? null,
      },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    // Best-effort shipping notification email when transitioning into shipped state
    if (
      dto.fulfillmentStatus === 'shipped' &&
      prevFulfillment !== 'shipped' &&
      this.emailProvider
    ) {
      try {
        const contact = await this.usersService.getUserContactSummary(
          order.userId.toString()
        );
        if (contact?.email) {
          const carrierLabel = order.shippingMethod?.carrier ?? 'Courier';
          const trackingLabel =
            order.shippingMethod?.trackingNumber ?? 'Pending';
          await this.emailProvider.send(
            buildShippingNotificationEmail({
              to: contact.email,
              orderNumber: order.orderNumber,
              carrier: carrierLabel,
              trackingNumber: trackingLabel,
            })
          );
        }
      } catch {
        // Shipping email delivery failure must not roll back fulfillment state
      }
    }

    return toOrderDto(order.toObject());
  }

  /**
   * Executes a full or partial refund with idempotency, external gateway call
   * strictly outside MongoDB `withTransaction()`, optional physical restock,
   * and atomic LMS enrollment + certificate revocation (`POST /admin/orders/:id/refund`).
   */
  async adminRefundOrder(
    auth: AuthContext,
    orderId: string,
    dto: AdminRefundOrderRequestDto,
    idempotencyKey: string,
    meta: RequestMetadata = {}
  ): Promise<{
    order: OrderDto;
    refundTransaction: PaymentTransactionDto;
    revokedCourseIds: string[];
    revokedCertificatesCount: number;
  }> {
    await this.ensureModelsReady();

    // 1. Pre-validate and execute any external gateway refund OUTSIDE `withTransaction()`
    // so MongoDB transient transaction retries never trigger duplicate external refunds.
    const preOrder = await this.OrderModel.findById(new Types.ObjectId(orderId))
      .lean<OrderRecord | null>()
      .exec();
    if (!preOrder) {
      throw new NotFoundError('Order not found');
    }
    if (
      preOrder.paymentStatus !== 'paid' &&
      preOrder.paymentStatus !== 'partially_refunded' &&
      preOrder.paymentStatus !== 'refunded'
    ) {
      throw new UnprocessableEntityError(
        'Only paid or partially refunded orders can be refunded',
        API_ERROR_CODES.INVALID_STATE_TRANSITION
      );
    }

    const preRemaining = preOrder.pricing.grandTotal - (preOrder.refundedTotal ?? 0);
    const preTargetAmount = dto.amount ?? preRemaining;

    const prepared = await this.paymentsService.prepareExternalRefund({
      orderId: preOrder._id,
      orderNumber: preOrder.orderNumber,
      amount: preTargetAmount,
      reason: dto.reason,
      idempotencyKey,
      externalRefundReference: dto.externalRefundReference ?? null,
    });

    if (prepared.existingRefund) {
      return {
        order: toOrderDto(preOrder),
        refundTransaction: prepared.existingRefund,
        revokedCourseIds: [],
        revokedCertificatesCount: 0,
      };
    }

    let txResult: {
      order: OrderDto;
      refundTransaction: PaymentTransactionDto;
      revokedCourseIds: string[];
      revokedCertificates: Array<{ id: string; certificateCode: string }>;
      replayed: boolean;
    };

    try {
      txResult = await withTransaction(
        async (session) => {
          const order = await this.OrderModel.findById(
            new Types.ObjectId(orderId)
          )
            .session(session)
            .exec();
          if (!order) {
            throw new NotFoundError('Order not found');
          }

          if (
            order.paymentStatus !== 'paid' &&
            order.paymentStatus !== 'partially_refunded' &&
            order.paymentStatus !== 'refunded'
          ) {
            throw new UnprocessableEntityError(
              'Only paid or partially refunded orders can be refunded',
              API_ERROR_CODES.INVALID_STATE_TRANSITION
            );
          }

          const currentRefunded = order.refundedTotal ?? 0;
          const remaining = order.pricing.grandTotal - currentRefunded;
          const targetAmount = dto.amount ?? remaining;

          const { transaction: refundTx, replayed } =
            await this.paymentsService.recordRefundTransaction(
              {
                orderId: order._id,
                userId: order.userId,
                amount: targetAmount,
                reason: dto.reason,
                idempotencyKey,
                providerRefundId: prepared.providerRefundId,
                usedGatewayApi: prepared.usedGatewayApi,
              },
              session
            );

          if (replayed) {
            return {
              order: toOrderDto(order.toObject()),
              refundTransaction: refundTx,
              revokedCourseIds: [],
              revokedCertificates: [],
              replayed: true,
            };
          }

          const prevPaymentStatus = order.paymentStatus;
          const nextRefundedTotal = currentRefunded + targetAmount;
          const nextPaymentStatus =
            nextRefundedTotal >= order.pricing.grandTotal
              ? 'refunded'
              : 'partially_refunded';

          order.refundedTotal = nextRefundedTotal;
          order.paymentStatus = nextPaymentStatus;
          order.statusHistory.push({
            statusType: 'payment',
            from: prevPaymentStatus,
            to: nextPaymentStatus,
            note: `Refund ${targetAmount} piasters: ${dto.reason}`.slice(0, 500),
            actorId: new Types.ObjectId(auth.userId),
            at: new Date(),
          });

          // Optional physical restocking — strictly once per order to prevent double-restock across partial refunds
          if (
            dto.restockPhysicalItems &&
            order.hasPhysicalItems &&
            order.stockCommitted &&
            !order.stockRestocked
          ) {
            for (const item of order.items) {
              if (item.itemType === 'product_variant' && item.variantId) {
                await this.inventoryService.restockReturn(
                  {
                    variantId: item.variantId,
                    quantity: item.quantity,
                    orderId: order._id.toString(),
                    actorId: auth.userId,
                    reason: `Refund restock (${order.orderNumber}): ${dto.reason}`,
                  },
                  session
                );
              }
            }
            order.stockRestocked = true;
          }

          // Collect ALL digital course IDs on the order (direct courses + hardware bundle courses)
          // independently of `revokeEnrollments` so `revokeCertificates: true` always works cleanly.
          const orderCourseIds: Types.ObjectId[] = [];
          for (const item of order.items) {
            if (item.itemType === 'course' && item.courseId) {
              orderCourseIds.push(item.courseId);
            } else if (
              item.itemType === 'product_variant' &&
              item.bundleCourseIds.length > 0
            ) {
              orderCourseIds.push(...item.bundleCourseIds);
            }
          }

          // Optional LMS enrollment revocation (atomic inside transaction)
          let revokedCourseIds: string[] = [];
          if (dto.revokeEnrollments && orderCourseIds.length > 0) {
            revokedCourseIds =
              await this.enrollmentsService.revokeOrderEnrollments(
                {
                  orderId: order._id,
                  userId: order.userId,
                  courseIds: orderCourseIds,
                },
                session
              );
          }

          // Optional certificate revocation (atomic inside transaction per docs/04-database-design.md §5 #6)
          let revokedCertificates: Array<{
            id: string;
            certificateCode: string;
          }> = [];
          if (
            dto.revokeCertificates &&
            orderCourseIds.length > 0 &&
            this.certificatesRevoker
          ) {
            revokedCertificates =
              await this.certificatesRevoker.revokeCertificatesForOrder(
                auth,
                {
                  userId: order.userId.toString(),
                  courseIds: orderCourseIds.map((id) => id.toString()),
                  orderId,
                  reason: `Order ${order.orderNumber} refunded: ${dto.reason}`,
                },
                session
              );
          }

          await order.save({ session });

          return {
            order: toOrderDto(order.toObject()),
            refundTransaction: refundTx,
            revokedCourseIds,
            revokedCertificates,
            replayed: false,
          };
        },
        { connection: this.connection }
      );
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        const keyPattern = (error as { keyPattern?: Record<string, unknown> })
          .keyPattern;
        if (keyPattern && 'providerTransactionId' in keyPattern) {
          throw new ConflictError(
            'External refund reference has already been used for another transaction',
            API_ERROR_CODES.DUPLICATE_PAYMENT_REFERENCE
          );
        }
        throw new ConflictError(
          'Concurrent refund request detected with the same Idempotency-Key; please retry'
        );
      }
      throw error;
    }

    if (!txResult.replayed) {
      if (
        txResult.revokedCertificates.length > 0 &&
        this.certificatesRevoker
      ) {
        await this.certificatesRevoker.recordRefundCertificateRevocationAudits(
          auth,
          txResult.revokedCertificates,
          orderId,
          `Order ${txResult.order.orderNumber} refunded: ${dto.reason}`,
          meta
        );
      }

      await this.auditService.record({
        actorId: auth.userId,
        actorRoles: auth.roles,
        action: 'orders.refunded',
        resourceType: 'order',
        resourceId: orderId,
        after: {
          amount: txResult.refundTransaction.amount,
          refundedTotal: txResult.order.refundedTotal,
          paymentStatus: txResult.order.paymentStatus,
          restockPhysicalItems: dto.restockPhysicalItems,
          revokedCourseIds: txResult.revokedCourseIds,
          revokedCertificatesCount: txResult.revokedCertificates.length,
          reason: dto.reason,
        },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });
    }

    return {
      order: txResult.order,
      refundTransaction: txResult.refundTransaction,
      revokedCourseIds: txResult.revokedCourseIds,
      revokedCertificatesCount: txResult.revokedCertificates.length,
    };
  }

  /**
   * Generates a downloadable PDF 1.4 invoice buffer for an order.
   * Strictly enforces Owner Customer OR Admin (`ORDERS_READ_ANY`) ABAC.
   */
  async generateInvoicePdfForOrder(
    auth: AuthContext,
    orderId: string
  ): Promise<{ fileName: string; pdfBuffer: Buffer }> {
    await this.ensureModelsReady();

    const record = await this.OrderModel.findById(new Types.ObjectId(orderId))
      .lean<OrderRecord | null>()
      .exec();
    if (!record) {
      throw new NotFoundError('Order not found');
    }

    const canReadAny = auth.permissions.includes(PERMISSIONS.ORDERS_READ_ANY);
    if (!canReadAny && record.userId.toString() !== auth.userId) {
      throw new ForbiddenError(
        'You do not have permission to download this invoice'
      );
    }

    const contact = await this.usersService.getUserContactSummary(
      record.userId.toString()
    );
    const dto = toOrderDto(record);
    const pdfBuffer = generateOrderInvoicePdf(dto, contact);
    const safeOrderNumber = dto.orderNumber.replace(/[^A-Za-z0-9-_]/g, '');

    return {
      fileName: `invoice-${safeOrderNumber}.pdf`,
      pdfBuffer,
    };
  }

  async adminSettleCod(
    auth: AuthContext,
    orderId: string,
    dto: AdminCodCollectRequestDto,
    idempotencyKey: string,
    meta: RequestMetadata = {}
  ): Promise<{ order: OrderDto; paymentTransaction: PaymentTransactionDto }> {
    await this.ensureModelsReady();

    const result = await withTransaction<{
      order: OrderDto;
      paymentTransaction: PaymentTransactionDto;
      replayed: boolean;
    }>(
      async (session) => {
        const order = await this.OrderModel.findById(new Types.ObjectId(orderId))
          .session(session)
          .exec();
        if (!order) {
          throw new NotFoundError('Order not found');
        }
        if (order.paymentMethod !== 'cod') {
          throw new UnprocessableEntityError(
            'COD settlement is only valid for Cash on Delivery orders'
          );
        }

        const { transaction: tx, replayed } =
          await this.paymentsService.settleCodTransaction(
            {
              auth,
              orderId: order._id,
              expectedAmount: order.pricing.grandTotal,
              dto,
              idempotencyKey,
            },
            session
          );

        if (replayed) {
          return {
            order: toOrderDto(order.toObject()),
            paymentTransaction: tx,
            replayed: true,
          };
        }

        const updatedOrder = await this.confirmOrderPaid(
          {
            orderId: order._id,
            verificationSource: 'cod_settlement',
            actorId: auth.userId,
            note: dto.note ?? 'COD cash collection confirmed by Admin',
            preserveFulfillmentStatus: true,
          },
          session
        );

        return { order: updatedOrder, paymentTransaction: tx, replayed: false };
      },
      { connection: this.connection }
    );

    if (!result.replayed) {
      await this.auditService.record({
        actorId: auth.userId,
        actorRoles: auth.roles,
        action: 'payment.cod_collected',
        resourceType: 'order',
        resourceId: orderId,
        after: {
          collectedAmount: dto.collectedAmount,
          courierReference: dto.courierReference ?? null,
          note: dto.note ?? null,
        },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });
    }

    return {
      order: result.order,
      paymentTransaction: result.paymentTransaction,
    };
  }

  /**
   * Background worker method: finds expired unpaid orders with active stock reservations,
   * cancels them atomically, and releases reserved stock back to inventory.
   */
  async releaseExpiredReservations(now: Date = new Date()): Promise<{
    expiredOrderIds: string[];
  }> {
    await this.ensureModelsReady();

    const candidates = await this.OrderModel.find({
      paymentStatus: { $in: ['pending', 'processing'] },
      reservationExpiresAt: { $ne: null, $lte: now },
    })
      .select('_id')
      .limit(100)
      .lean<Array<{ _id: Types.ObjectId }>>()
      .exec();

    const expiredOrderIds: string[] = [];
    for (const candidate of candidates) {
      await withTransaction(
        async (session) => {
          const fresh = await this.OrderModel.findOne({
            _id: candidate._id,
            paymentStatus: { $in: ['pending', 'processing'] },
            reservationExpiresAt: { $ne: null, $lte: now },
          })
            .session(session)
            .exec();
          if (!fresh) return;

          await this.paymentsService.cancelPendingTransactionsForOrder(
            fresh._id,
            'Reservation TTL expired',
            session
          );
          await this.cancelOrderFromPayment(
            {
              orderId: fresh._id,
              actorId: null,
              note: 'Unpaid stock reservation expired automatically',
              referenceType: 'expiry_job',
            },
            session
          );
          expiredOrderIds.push(fresh._id.toString());
        },
        { connection: this.connection }
      );
    }

    return { expiredOrderIds };
  }

  /**
   * Indexed MongoDB aggregation read-facade for AnalyticsService
   * (zero cross-module `.model` imports and zero unbounded Node memory loading).
   */
  async getOrderAnalyticsMetrics(fromDate: Date, toDate: Date = new Date()): Promise<{
    grossRevenuePiasters: number;
    courseRevenuePiasters: number;
    hardwareRevenuePiasters: number;
    refundsTotalPiasters: number;
    estimatedMarginPiasters: number;
    ordersCount: number;
    paidOrdersCount: number;
    pendingOrdersCount: number;
    ordersByPaymentMethod: Array<{
      paymentMethod: OrderRecord['paymentMethod'];
      ordersCount: number;
      revenuePiasters: number;
    }>;
    topProducts: Array<{
      productId: string;
      title: string;
      unitsSold: number;
      revenuePiasters: number;
    }>;
    dailySeries: Array<{
      date: string;
      grossRevenue: number;
      courseRevenue: number;
      hardwareRevenue: number;
      ordersCount: number;
    }>;
  }> {
    await this.ensureModelsReady();

    const paidStatuses = ['paid', 'partially_refunded', 'refunded'];
    const pendingStatuses = ['pending', 'processing'];

    const [facet] = await this.OrderModel.aggregate<{
      totals: Array<{
        ordersCount: number;
        paidOrdersCount: number;
        pendingOrdersCount: number;
        grossRevenuePiasters: number;
        refundsTotalPiasters: number;
      }>;
      byMethod: Array<{
        _id: OrderRecord['paymentMethod'];
        ordersCount: number;
        revenuePiasters: number;
      }>;
      itemSplits: Array<{
        courseRevenuePiasters: number;
        hardwareRevenuePiasters: number;
        totalCostPiasters: number;
      }>;
      topProducts: Array<{
        _id: Types.ObjectId;
        title: string;
        unitsSold: number;
        revenuePiasters: number;
      }>;
      dailyOrders: Array<{
        _id: string;
        grossRevenue: number;
        ordersCount: number;
      }>;
      dailySplits: Array<{
        _id: string;
        courseRevenue: number;
        hardwareRevenue: number;
      }>;
    }>([
      { $match: { createdAt: { $gte: fromDate, $lt: toDate } } },
      {
        $facet: {
          totals: [
            {
              $group: {
                _id: null,
                ordersCount: { $sum: 1 },
                paidOrdersCount: {
                  $sum: {
                    $cond: [{ $in: ['$paymentStatus', paidStatuses] }, 1, 0],
                  },
                },
                pendingOrdersCount: {
                  $sum: {
                    $cond: [{ $in: ['$paymentStatus', pendingStatuses] }, 1, 0],
                  },
                },
                grossRevenuePiasters: {
                  $sum: {
                    $cond: [
                      { $in: ['$paymentStatus', paidStatuses] },
                      '$pricing.grandTotal',
                      0,
                    ],
                  },
                },
                refundsTotalPiasters: {
                  $sum: {
                    $cond: [
                      { $in: ['$paymentStatus', paidStatuses] },
                      { $ifNull: ['$refundedTotal', 0] },
                      0,
                    ],
                  },
                },
              },
            },
          ],
          byMethod: [
            { $match: { paymentStatus: { $in: paidStatuses } } },
            {
              $group: {
                _id: '$paymentMethod',
                ordersCount: { $sum: 1 },
                revenuePiasters: { $sum: '$pricing.grandTotal' },
              },
            },
          ],
          itemSplits: [
            { $match: { paymentStatus: { $in: paidStatuses } } },
            { $unwind: '$items' },
            {
              $project: {
                itemType: '$items.itemType',
                netLine: {
                  $max: [
                    0,
                    {
                      $subtract: [
                        '$items.lineTotal',
                        { $ifNull: ['$items.discountAllocated', 0] },
                      ],
                    },
                  ],
                },
                lineCost: {
                  $multiply: [
                    { $ifNull: ['$items.costPriceSnapshot', 0] },
                    '$items.quantity',
                  ],
                },
              },
            },
            {
              $group: {
                _id: null,
                courseRevenuePiasters: {
                  $sum: {
                    $cond: [{ $eq: ['$itemType', 'course'] }, '$netLine', 0],
                  },
                },
                hardwareRevenuePiasters: {
                  $sum: {
                    $cond: [{ $ne: ['$itemType', 'course'] }, '$netLine', 0],
                  },
                },
                totalCostPiasters: {
                  $sum: {
                    $cond: [{ $ne: ['$itemType', 'course'] }, '$lineCost', 0],
                  },
                },
              },
            },
          ],
          topProducts: [
            { $match: { paymentStatus: { $in: paidStatuses } } },
            { $unwind: '$items' },
            {
              $match: {
                'items.itemType': { $ne: 'course' },
                'items.productId': { $ne: null },
              },
            },
            {
              $group: {
                _id: '$items.productId',
                title: { $first: '$items.title' },
                unitsSold: { $sum: '$items.quantity' },
                revenuePiasters: {
                  $sum: {
                    $max: [
                      0,
                      {
                        $subtract: [
                          '$items.lineTotal',
                          { $ifNull: ['$items.discountAllocated', 0] },
                        ],
                      },
                    ],
                  },
                },
              },
            },
            { $sort: { revenuePiasters: -1 } },
            { $limit: 10 },
          ],
          dailyOrders: [
            { $match: { paymentStatus: { $in: paidStatuses } } },
            {
              $group: {
                _id: {
                  $dateToString: {
                    format: '%Y-%m-%d',
                    date: '$createdAt',
                    timezone: 'UTC',
                  },
                },
                grossRevenue: { $sum: '$pricing.grandTotal' },
                ordersCount: { $sum: 1 },
              },
            },
            { $sort: { _id: 1 } },
          ],
          dailySplits: [
            { $match: { paymentStatus: { $in: paidStatuses } } },
            { $unwind: '$items' },
            {
              $project: {
                day: {
                  $dateToString: {
                    format: '%Y-%m-%d',
                    date: '$createdAt',
                    timezone: 'UTC',
                  },
                },
                itemType: '$items.itemType',
                netLine: {
                  $max: [
                    0,
                    {
                      $subtract: [
                        '$items.lineTotal',
                        { $ifNull: ['$items.discountAllocated', 0] },
                      ],
                    },
                  ],
                },
              },
            },
            {
              $group: {
                _id: '$day',
                courseRevenue: {
                  $sum: {
                    $cond: [{ $eq: ['$itemType', 'course'] }, '$netLine', 0],
                  },
                },
                hardwareRevenue: {
                  $sum: {
                    $cond: [{ $ne: ['$itemType', 'course'] }, '$netLine', 0],
                  },
                },
              },
            },
          ],
        },
      },
    ]).exec();

    const totals = facet?.totals[0];
    const splits = facet?.itemSplits[0];
    const grossRevenuePiasters = totals?.grossRevenuePiasters ?? 0;
    const refundsTotalPiasters = totals?.refundsTotalPiasters ?? 0;
    const totalCostPiasters = splits?.totalCostPiasters ?? 0;
    const netRevenue = grossRevenuePiasters - refundsTotalPiasters;
    const estimatedMarginPiasters = netRevenue - totalCostPiasters;

    const splitByDay = new Map(
      (facet?.dailySplits ?? []).map((row) => [
        row._id,
        {
          courseRevenue: row.courseRevenue ?? 0,
          hardwareRevenue: row.hardwareRevenue ?? 0,
        },
      ])
    );

    const dailySeries = (facet?.dailyOrders ?? []).map((row) => {
      const daySplit = splitByDay.get(row._id);
      return {
        date: row._id,
        grossRevenue: row.grossRevenue ?? 0,
        courseRevenue: daySplit?.courseRevenue ?? 0,
        hardwareRevenue: daySplit?.hardwareRevenue ?? 0,
        ordersCount: row.ordersCount ?? 0,
      };
    });

    return {
      grossRevenuePiasters,
      courseRevenuePiasters: splits?.courseRevenuePiasters ?? 0,
      hardwareRevenuePiasters: splits?.hardwareRevenuePiasters ?? 0,
      refundsTotalPiasters,
      estimatedMarginPiasters,
      ordersCount: totals?.ordersCount ?? 0,
      paidOrdersCount: totals?.paidOrdersCount ?? 0,
      pendingOrdersCount: totals?.pendingOrdersCount ?? 0,
      ordersByPaymentMethod: (facet?.byMethod ?? []).map((row) => ({
        paymentMethod: row._id,
        ordersCount: row.ordersCount,
        revenuePiasters: row.revenuePiasters,
      })),
      topProducts: (facet?.topProducts ?? []).map((row) => ({
        productId: row._id.toString(),
        title: row.title,
        unitsSold: row.unitsSold,
        revenuePiasters: row.revenuePiasters,
      })),
      dailySeries,
    };
  }

  async listSalesReportRows(
    fromDate: Date,
    limit: number
  ): Promise<
    Array<{
      orderNumber: string;
      paymentMethod: string;
      paymentStatus: string;
      fulfillmentStatus: string;
      subtotalPiasters: number;
      discountPiasters: number;
      grandTotalPiasters: number;
      refundedPiasters: number;
      subtotalEgp: string;
      discountEgp: string;
      grandTotalEgp: string;
      refundedEgp: string;
      createdAt: string;
    }>
  > {
    await this.ensureModelsReady();
    const records = await this.OrderModel.find({
      createdAt: { $gte: fromDate },
    })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean<OrderRecord[]>()
      .exec();

    return records.map((o) => {
      const refundedPiasters = o.refundedTotal ?? 0;
      return {
        orderNumber: o.orderNumber,
        paymentMethod: o.paymentMethod,
        paymentStatus: o.paymentStatus,
        fulfillmentStatus: o.fulfillmentStatus,
        subtotalPiasters: o.pricing.subtotal,
        discountPiasters: o.pricing.discountTotal,
        grandTotalPiasters: o.pricing.grandTotal,
        refundedPiasters,
        subtotalEgp: (o.pricing.subtotal / 100).toFixed(2),
        discountEgp: (o.pricing.discountTotal / 100).toFixed(2),
        grandTotalEgp: (o.pricing.grandTotal / 100).toFixed(2),
        refundedEgp: (refundedPiasters / 100).toFixed(2),
        createdAt: o.createdAt.toISOString(),
      };
    });
  }
}
