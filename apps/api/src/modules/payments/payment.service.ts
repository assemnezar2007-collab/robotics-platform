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
  type AdminVerifyManualPaymentRequestDto,
  type ListManualReviewsQueryDto,
  type ManualPaymentSubmissionRequestDto,
  type ManualReceiptUploadUrlRequestDto,
  type ManualReceiptUploadUrlResponseDto,
  type OrderDto,
  type PaginationMeta,
  type PaymentMethod,
  type PaymentProvider,
  type PaymentTransactionDto,
  type PaymentVerificationSource,
  type PublicPaymentMethodDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableEntityError,
  ValidationError,
} from '../../errors/index.js';
import type {
  CreatePaymentIntentResult,
  PaymentProviderRegistry,
  PaymentWebhookInput,
} from '../../providers/payments/index.js';
import type { IStorageProvider } from '../../providers/storage/index.js';
import { withTransaction } from '../../utils/transaction.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import { getPaymentEventModel } from './payment-event.model.js';
import {
  getPaymentTransactionModel,
  type PaymentTransactionRecord,
} from './payment-transaction.model.js';
import { toPaymentTransactionDto } from './payment.dto.js';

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

function extensionForReceiptMime(mimeType: string): string {
  switch (mimeType) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'application/pdf':
      return 'pdf';
    default:
      return 'bin';
  }
}

export interface OrderPaymentCallbacks {
  getOrderDtoById(
    orderId: Types.ObjectId,
    session?: ClientSession
  ): Promise<OrderDto | null>;
  onManualEvidenceSubmitted(orderId: Types.ObjectId): Promise<void>;
  confirmOrderPaid(
    params: {
      orderId: Types.ObjectId;
      verificationSource: PaymentVerificationSource;
      actorId: string | null;
      note: string;
      preserveFulfillmentStatus?: boolean;
    },
    session: ClientSession
  ): Promise<OrderDto>;
  markOrderPaymentFailed(
    params: {
      orderId: Types.ObjectId;
      actorId: string | null;
      note: string;
    },
    session: ClientSession
  ): Promise<OrderDto>;
  cancelOrderFromPayment(
    params: {
      orderId: Types.ObjectId;
      actorId: string | null;
      note: string;
    },
    session: ClientSession
  ): Promise<OrderDto>;
}

export interface PaymentsServiceDeps {
  paymentRegistry: PaymentProviderRegistry;
  storageProvider: IStorageProvider;
  auditService: AuditService;
  connection?: Connection;
}

export class PaymentsService {
  private readonly paymentRegistry: PaymentProviderRegistry;
  private readonly storageProvider: IStorageProvider;
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private orderCallbacks: OrderPaymentCallbacks | null = null;
  private initPromise: Promise<void> | null = null;

  constructor(deps: PaymentsServiceDeps) {
    this.paymentRegistry = deps.paymentRegistry;
    this.storageProvider = deps.storageProvider;
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;
  }

  setOrderCallbacks(callbacks: OrderPaymentCallbacks): void {
    this.orderCallbacks = callbacks;
  }

  private get TxModel() {
    return getPaymentTransactionModel(this.connection);
  }

  private get EventModel() {
    return getPaymentEventModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = Promise.all([
        this.TxModel.init(),
        this.EventModel.init(),
      ])
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  listPublicMethods(context: {
    hasPhysicalItems?: boolean;
    hasDigitalItems?: boolean;
    grandTotal?: number;
  }): PublicPaymentMethodDto[] {
    return this.paymentRegistry.listEligibleMethods(context);
  }

  async createInitialTransaction(
    params: {
      orderId: Types.ObjectId;
      orderNumber: string;
      userId: Types.ObjectId;
      customerEmail: string;
      customerName: string;
      customerPhone?: string | null;
      provider: PaymentProvider;
      paymentMethod: PaymentMethod;
      amount: number;
      idempotencyKey: string;
      expiresAt: Date;
    },
    session: ClientSession
  ): Promise<{
    transaction: PaymentTransactionDto;
    intentResult: CreatePaymentIntentResult;
  }> {
    await this.ensureModelsReady();

    const providerImpl = this.paymentRegistry.getProvider(params.provider);
    if (!providerImpl) {
      throw new UnprocessableEntityError(
        `Payment provider "${params.provider}" is not registered`,
        API_ERROR_CODES.PAYMENT_METHOD_UNAVAILABLE
      );
    }

    const txObjectId = new Types.ObjectId();
    const intentResult = await providerImpl.createPaymentIntent({
      orderId: params.orderId.toString(),
      orderNumber: params.orderNumber,
      paymentTransactionId: txObjectId.toString(),
      paymentMethod: params.paymentMethod,
      amount: params.amount,
      currency: CURRENCY_EGP,
      customerEmail: params.customerEmail,
      customerName: params.customerName,
      ...(params.customerPhone !== undefined
        ? { customerPhone: params.customerPhone }
        : {}),
      expiresAt: params.expiresAt,
    });

    const isManual = params.paymentMethod === 'instapay_manual';

    const [created] = await this.TxModel.create(
      [
        {
          _id: txObjectId,
          orderId: params.orderId,
          userId: params.userId,
          provider: params.provider,
          paymentMethod: params.paymentMethod,
          type: 'charge',
          idempotencyKey: params.idempotencyKey,
          providerIntentId: intentResult.providerIntentId,
          providerTransactionId: null,
          referenceCode: intentResult.referenceCode,
          referenceExpiresAt: intentResult.referenceExpiresAt,
          amount: params.amount,
          refundedAmount: 0,
          gatewayFee: null,
          currency: CURRENCY_EGP,
          // CRITICAL: Always starts as pending (never paid at creation, including COD)
          status: 'pending',
          verificationSource: null,
          paymentMethodSummary: intentResult.paymentMethodSummary,
          manualReview: isManual
            ? {
                required: true,
                reviewStatus: 'awaiting_submission',
                transactionReference: null,
                senderIdentifier: null,
                receiptStorageKey: null,
                receiptMimeType: null,
                receiptSizeBytes: null,
                submittedAt: null,
                submissionIdempotencyKey: null,
                verifyIdempotencyKey: null,
                reviewedBy: null,
                reviewedAt: null,
                reviewNote: null,
                rejectionReason: null,
              }
            : null,
          codSettlement: null,
          failureCode: null,
          failureMessage: null,
          rawMetadata: null,
          paidAt: null,
        },
      ],
      { session }
    );

    if (!created) {
      throw new Error('Failed to create payment transaction');
    }

    return {
      transaction: toPaymentTransactionDto(created.toObject()),
      intentResult,
    };
  }

  async getLatestTransactionForOrder(
    orderId: Types.ObjectId,
    options: { includeAdminFields?: boolean } = {}
  ): Promise<PaymentTransactionDto | null> {
    await this.ensureModelsReady();
    const rec = await this.TxModel.findOne({ orderId, type: 'charge' })
      .sort({ createdAt: -1 })
      .lean<PaymentTransactionRecord | null>()
      .exec();
    return rec ? toPaymentTransactionDto(rec, options) : null;
  }

  async cancelPendingTransactionsForOrder(
    orderId: Types.ObjectId,
    reason: string,
    session: ClientSession
  ): Promise<void> {
    await this.ensureModelsReady();
    await this.TxModel.updateMany(
      { orderId, type: 'charge', status: { $in: ['pending', 'processing'] } },
      { $set: { status: 'cancelled', failureMessage: reason } },
      { session }
    ).exec();
  }

  async requestManualReceiptUploadUrl(
    auth: AuthContext,
    txId: string,
    dto: ManualReceiptUploadUrlRequestDto
  ): Promise<ManualReceiptUploadUrlResponseDto> {
    await this.ensureModelsReady();

    const tx = await this.TxModel.findById(new Types.ObjectId(txId))
      .lean<PaymentTransactionRecord | null>()
      .exec();
    if (!tx) {
      throw new NotFoundError('Payment transaction not found');
    }
    if (tx.userId.toString() !== auth.userId) {
      throw new ForbiddenError('You do not own this payment transaction');
    }
    if (tx.paymentMethod !== 'instapay_manual' || !tx.manualReview) {
      throw new UnprocessableEntityError(
        'Receipt upload is only supported for manual InstaPay transactions'
      );
    }
    if (tx.status !== 'pending') {
      throw new UnprocessableEntityError(
        'Cannot upload receipt for a non-pending payment transaction'
      );
    }

    const ext = extensionForReceiptMime(dto.mimeType);
    const storageKey = `private/payment-receipts/${txId}/${crypto.randomUUID()}.${ext}`;
    const intent = await this.storageProvider.createSignedUploadUrl({
      storageKey,
      mimeType: dto.mimeType,
      sizeBytes: dto.sizeBytes,
      visibility: 'private',
      expiresInSeconds: 300,
    });

    return {
      receiptStorageKey: intent.storageKey,
      uploadUrl: intent.uploadUrl,
      method: intent.method,
      headers: intent.headers,
      expiresAt: intent.expiresAt,
    };
  }

  async submitManualPaymentEvidence(
    auth: AuthContext,
    txId: string,
    dto: ManualPaymentSubmissionRequestDto,
    idempotencyKey: string,
    meta: RequestMetadata = {}
  ): Promise<PaymentTransactionDto> {
    await this.ensureModelsReady();

    const normalizedRef = dto.transactionReference.trim();
    if (!normalizedRef) {
      throw new ValidationError(
        [{ field: 'transactionReference', issue: 'Transaction reference is required' }],
        'Transaction reference is required'
      );
    }

    // Strict anchored regex: blocks path traversal (..), backslashes, or cross-transaction keys
    let receiptKey: string | null = null;
    if (dto.receiptStorageKey) {
      const validKeyPattern = new RegExp(
        `^private/payment-receipts/${txId}/[0-9a-f-]+\\.(jpg|png|webp|pdf)$`
      );
      if (!validKeyPattern.test(dto.receiptStorageKey)) {
        throw new ForbiddenError(
          'Receipt storage key does not match this payment transaction'
        );
      }
      receiptKey = dto.receiptStorageKey;
    }

    const txObjectId = new Types.ObjectId(txId);
    const userObjectId = new Types.ObjectId(auth.userId);

    // Pre-check existence, ownership, payment method, and idempotent replay
    const existing = await this.TxModel.findById(txObjectId)
      .lean<PaymentTransactionRecord | null>()
      .exec();
    if (!existing) {
      throw new NotFoundError('Payment transaction not found');
    }
    if (existing.userId.toString() !== auth.userId) {
      throw new ForbiddenError('You do not own this payment transaction');
    }
    if (existing.paymentMethod !== 'instapay_manual' || !existing.manualReview) {
      throw new UnprocessableEntityError(
        'Manual payment submission is only allowed for manual InstaPay payments'
      );
    }
    if (existing.manualReview.submissionIdempotencyKey === idempotencyKey) {
      return toPaymentTransactionDto(existing, { includeAdminFields: false });
    }

    // Atomic conditional update so concurrent Admin verification or expiry cannot be overwritten
    let updated: PaymentTransactionRecord | null;
    try {
      updated = await this.TxModel.findOneAndUpdate(
        {
          _id: txObjectId,
          userId: userObjectId,
          paymentMethod: 'instapay_manual',
          status: 'pending',
          'manualReview.reviewStatus': {
            $in: ['awaiting_submission', 'rejected'],
          },
        },
        {
          $set: {
            'manualReview.transactionReference': normalizedRef,
            'manualReview.senderIdentifier': dto.senderIdentifier?.trim() || null,
            'manualReview.receiptStorageKey': receiptKey,
            'manualReview.receiptMimeType': receiptKey
              ? (dto.receiptMimeType ?? null)
              : null,
            'manualReview.receiptSizeBytes': receiptKey
              ? (dto.receiptSizeBytes ?? null)
              : null,
            'manualReview.submittedAt': new Date(),
            'manualReview.submissionIdempotencyKey': idempotencyKey,
            'manualReview.reviewStatus': 'pending_review',
            'manualReview.rejectionReason': null,
          },
        },
        { returnDocument: 'after' }
      )
        .lean<PaymentTransactionRecord | null>()
        .exec();
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError(
          'This manual payment transaction reference has already been submitted',
          API_ERROR_CODES.DUPLICATE_PAYMENT_REFERENCE
        );
      }
      throw error;
    }

    if (!updated) {
      const latest = await this.TxModel.findById(txObjectId)
        .lean<PaymentTransactionRecord | null>()
        .exec();
      if (latest?.manualReview?.submissionIdempotencyKey === idempotencyKey) {
        return toPaymentTransactionDto(latest, { includeAdminFields: false });
      }
      throw new ConflictError(
        'This payment is no longer pending manual submission',
        API_ERROR_CODES.PAYMENT_ALREADY_CONFIRMED
      );
    }

    // Clear reservation expiry once transfer evidence is submitted so Admin review isn't auto-cancelled (R-07)
    if (this.orderCallbacks) {
      await this.orderCallbacks.onManualEvidenceSubmitted(updated.orderId);
    }

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'payment.manual_submitted',
      resourceType: 'payment_transaction',
      resourceId: txId,
      after: {
        orderId: updated.orderId.toString(),
        transactionReference: normalizedRef,
        hasReceipt: Boolean(receiptKey),
      },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return toPaymentTransactionDto(updated, { includeAdminFields: false });
  }

  async requestManualReceiptDownloadUrl(
    auth: AuthContext,
    txId: string
  ): Promise<{ downloadUrl: string; expiresAt: string }> {
    await this.ensureModelsReady();

    const tx = await this.TxModel.findById(new Types.ObjectId(txId))
      .lean<PaymentTransactionRecord | null>()
      .exec();
    if (!tx) {
      throw new NotFoundError('Payment transaction not found');
    }

    const canReadAny = auth.permissions.includes(
      PERMISSIONS.PAYMENTS_RECEIPT_READ_ANY
    );
    if (!canReadAny && tx.userId.toString() !== auth.userId) {
      throw new ForbiddenError(
        'You do not have permission to access this payment receipt'
      );
    }

    const storageKey = tx.manualReview?.receiptStorageKey;
    if (!storageKey) {
      throw new NotFoundError('No receipt uploaded for this payment');
    }

    return this.storageProvider.createSignedDownloadUrl({
      storageKey,
      expiresInSeconds: 180,
      fileName: `receipt-${txId}`,
    });
  }

  async listManualReviews(
    query: ListManualReviewsQueryDto
  ): Promise<{ items: PaymentTransactionDto[]; pagination: PaginationMeta }> {
    await this.ensureModelsReady();
    const filter: Record<string, unknown> = {
      paymentMethod: 'instapay_manual',
      'manualReview.required': true,
    };
    if (query.reviewStatus) {
      filter['manualReview.reviewStatus'] = query.reviewStatus;
    }

    const skip = (query.page - 1) * query.limit;
    const [records, total] = await Promise.all([
      this.TxModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean<PaymentTransactionRecord[]>()
        .exec(),
      this.TxModel.countDocuments(filter).exec(),
    ]);

    return {
      items: records.map((r) =>
        toPaymentTransactionDto(r, { includeAdminFields: true })
      ),
      pagination: buildPagination(query.page, query.limit, total),
    };
  }

  async listAdminPayments(params: {
    page: number;
    limit: number;
  }): Promise<{ items: PaymentTransactionDto[]; pagination: PaginationMeta }> {
    await this.ensureModelsReady();
    const skip = (params.page - 1) * params.limit;
    const [records, total] = await Promise.all([
      this.TxModel.find({})
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(params.limit)
        .lean<PaymentTransactionRecord[]>()
        .exec(),
      this.TxModel.countDocuments({}).exec(),
    ]);
    return {
      items: records.map((r) =>
        toPaymentTransactionDto(r, { includeAdminFields: true })
      ),
      pagination: buildPagination(params.page, params.limit, total),
    };
  }

  async adminVerifyManualPayment(
    auth: AuthContext,
    txId: string,
    dto: AdminVerifyManualPaymentRequestDto,
    idempotencyKey: string,
    meta: RequestMetadata = {}
  ): Promise<{ paymentTransaction: PaymentTransactionDto; order: OrderDto }> {
    await this.ensureModelsReady();
    if (!this.orderCallbacks) {
      throw new Error('OrderPaymentCallbacks not configured on PaymentsService');
    }

    const result = await withTransaction<{
      tx: PaymentTransactionRecord;
      order: OrderDto;
      replayed: boolean;
    }>(
      async (session) => {
        const tx = await this.TxModel.findById(new Types.ObjectId(txId))
          .session(session)
          .exec();
        if (!tx) {
          throw new NotFoundError('Payment transaction not found');
        }
        if (tx.paymentMethod !== 'instapay_manual' || !tx.manualReview) {
          throw new UnprocessableEntityError(
            'Only manual InstaPay payments can be manually verified'
          );
        }

        // Idempotent replay with same Admin Idempotency-Key
        if (tx.manualReview.verifyIdempotencyKey === idempotencyKey) {
          const existingOrder = await this.orderCallbacks!.getOrderDtoById(
            tx.orderId,
            session
          );
          if (!existingOrder) {
            throw new NotFoundError('Order not found');
          }
          return { tx: tx.toObject(), order: existingOrder, replayed: true };
        }

        if (tx.status === 'paid' || tx.manualReview.reviewStatus === 'approved') {
          throw new ConflictError(
            'Manual payment has already been confirmed',
            API_ERROR_CODES.PAYMENT_ALREADY_CONFIRMED
          );
        }
        if (
          tx.status !== 'pending' ||
          tx.manualReview.reviewStatus !== 'pending_review'
        ) {
          throw new UnprocessableEntityError(
            'Payment must be pending_review with customer submission before verification'
          );
        }

        const now = new Date();
        tx.manualReview.reviewedBy = new Types.ObjectId(auth.userId);
        tx.manualReview.reviewedAt = now;
        tx.manualReview.reviewNote = dto.reviewNote;
        tx.manualReview.verifyIdempotencyKey = idempotencyKey;

        let order: OrderDto;
        if (dto.decision === 'approve') {
          tx.manualReview.reviewStatus = 'approved';
          tx.manualReview.rejectionReason = null;
          tx.status = 'paid';
          tx.verificationSource = 'admin_manual';
          tx.paidAt = now;
          await tx.save({ session });

          // Keep internal bank-verification audit note strictly in manualReview.reviewNote & AuditLog;
          // pass safe customer-facing summary to order.statusHistory (docs/06-rbac-matrix.md §4 #3)
          order = await this.orderCallbacks!.confirmOrderPaid(
            {
              orderId: tx.orderId,
              verificationSource: 'admin_manual',
              actorId: auth.userId,
              note: 'Manual InstaPay transfer verified by Admin',
            },
            session
          );
        } else {
          tx.manualReview.reviewStatus = 'rejected';
          tx.manualReview.rejectionReason = dto.rejectionReason ?? dto.reviewNote;
          tx.status = 'failed';
          tx.failureCode = 'MANUAL_VERIFICATION_REJECTED';
          tx.failureMessage = dto.rejectionReason ?? dto.reviewNote;
          await tx.save({ session });

          order = await this.orderCallbacks!.markOrderPaymentFailed(
            {
              orderId: tx.orderId,
              actorId: auth.userId,
              note: dto.rejectionReason ?? dto.reviewNote,
            },
            session
          );
        }

        return { tx: tx.toObject(), order, replayed: false };
      },
      { connection: this.connection }
    );

    if (!result.replayed) {
      await this.auditService.record({
        actorId: auth.userId,
        actorRoles: auth.roles,
        action:
          dto.decision === 'approve'
            ? 'payment.manual_approved'
            : 'payment.manual_rejected',
        resourceType: 'payment_transaction',
        resourceId: txId,
        after: {
          orderId: result.order.id,
          decision: dto.decision,
          reviewNote: dto.reviewNote,
          rejectionReason: dto.rejectionReason ?? null,
        },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });
    }

    return {
      paymentTransaction: toPaymentTransactionDto(result.tx, {
        includeAdminFields: true,
      }),
      order: result.order,
    };
  }

  async settleCodTransaction(
    params: {
      auth: AuthContext;
      orderId: Types.ObjectId;
      expectedAmount: number;
      dto: AdminCodCollectRequestDto;
      idempotencyKey: string;
    },
    session: ClientSession
  ): Promise<{ transaction: PaymentTransactionDto; replayed: boolean }> {
    await this.ensureModelsReady();

    const tx = await this.TxModel.findOne({
      orderId: params.orderId,
      type: 'charge',
    })
      .session(session)
      .exec();

    if (!tx) {
      throw new NotFoundError('Payment transaction not found for COD order');
    }
    if (tx.paymentMethod !== 'cod') {
      throw new UnprocessableEntityError(
        'COD settlement is only allowed for Cash on Delivery orders'
      );
    }
    if (
      tx.codSettlement !== null &&
      tx.codSettlement.settlementIdempotencyKey === params.idempotencyKey
    ) {
      return { transaction: toPaymentTransactionDto(tx.toObject()), replayed: true };
    }
    if (tx.status === 'paid' || tx.codSettlement !== null) {
      throw new ConflictError(
        'COD payment has already been settled',
        API_ERROR_CODES.PAYMENT_ALREADY_CONFIRMED
      );
    }
    if (tx.status !== 'pending') {
      throw new UnprocessableEntityError(
        `Cannot settle COD payment in status "${tx.status}"`
      );
    }
    if (params.dto.collectedAmount !== params.expectedAmount) {
      throw new ValidationError(
        [
          {
            field: 'collectedAmount',
            issue: `Collected amount (${params.dto.collectedAmount}) must match order total (${params.expectedAmount})`,
          },
        ],
        'Collected COD amount does not match order total'
      );
    }

    const now = new Date();
    tx.codSettlement = {
      confirmedBy: new Types.ObjectId(params.auth.userId),
      confirmedAt: now,
      collectedAmount: params.dto.collectedAmount,
      courierReference: params.dto.courierReference ?? null,
      note: params.dto.note ?? null,
      settlementIdempotencyKey: params.idempotencyKey,
    };
    tx.status = 'paid';
    tx.verificationSource = 'cod_settlement';
    tx.paidAt = now;
    await tx.save({ session });

    return { transaction: toPaymentTransactionDto(tx.toObject()), replayed: false };
  }

  async handleProviderWebhook(
    providerName: PaymentProvider,
    input: PaymentWebhookInput
  ): Promise<{
    processed: boolean;
    duplicate: boolean;
    orderId: string | null;
    status: string;
  }> {
    const provider = this.paymentRegistry.getProvider(providerName);
    if (!provider) {
      throw new NotFoundError(`Unknown payment provider: ${providerName}`);
    }

    // 1. Cryptographic signature verification executes strictly BEFORE touching MongoDB
    const event = await provider.verifyAndParseWebhook(input);
    const payloadHash = crypto
      .createHash('sha256')
      .update(input.rawBody)
      .digest('hex');

    await this.ensureModelsReady();
    if (!this.orderCallbacks) {
      throw new Error('OrderPaymentCallbacks not configured on PaymentsService');
    }

    try {
      return await withTransaction(
        async (session) => {
        const existingEvent = await this.EventModel.findOne({
          provider: event.provider,
          providerEventId: event.providerEventId,
        })
          .session(session)
          .lean()
          .exec();

        if (existingEvent) {
          return {
            processed: false,
            duplicate: true,
            orderId: existingEvent.orderId
              ? existingEvent.orderId.toString()
              : null,
            status: 'ignored_duplicate',
          };
        }

        // Locate target transaction strictly scoped to this webhook's provider
        let tx = null;
        if (
          event.paymentTransactionId &&
          Types.ObjectId.isValid(event.paymentTransactionId)
        ) {
          tx = await this.TxModel.findOne({
            _id: new Types.ObjectId(event.paymentTransactionId),
            provider: event.provider,
            type: 'charge',
          })
            .session(session)
            .exec();
        } else if (event.orderId && Types.ObjectId.isValid(event.orderId)) {
          tx = await this.TxModel.findOne({
            orderId: new Types.ObjectId(event.orderId),
            provider: event.provider,
            type: 'charge',
          })
            .session(session)
            .exec();
        } else if (event.providerIntentId) {
          tx = await this.TxModel.findOne({
            provider: event.provider,
            providerIntentId: event.providerIntentId,
            type: 'charge',
          })
            .session(session)
            .exec();
        }

        if (!tx) {
          throw new NotFoundError(
            'Payment transaction not found for webhook event'
          );
        }

        if (event.amount !== undefined && event.amount !== tx.amount) {
          throw new UnprocessableEntityError(
            'Webhook payment amount does not match transaction total'
          );
        }
        if (event.currency !== undefined && event.currency !== tx.currency) {
          throw new UnprocessableEntityError(
            'Webhook payment currency does not match transaction currency'
          );
        }

        const isTerminal =
          tx.status !== 'pending' && tx.status !== 'processing';

        await this.EventModel.create(
          [
            {
              provider: event.provider,
              providerEventId: event.providerEventId,
              paymentTransactionId: tx._id,
              orderId: tx.orderId,
              eventType: event.eventType,
              signatureVerified: true,
              payloadHash,
              status: isTerminal ? 'ignored_duplicate' : 'processed',
              errorMessage: isTerminal
                ? `Ignored late webhook for terminal payment status "${tx.status}"`
                : null,
              processedAt: new Date(),
            },
          ],
          { session }
        );

        // Guard against overwriting any terminal transaction state (paid, cancelled, failed, refunded)
        if (isTerminal) {
          return {
            processed: false,
            duplicate: true,
            orderId: tx.orderId.toString(),
            status: tx.status,
          };
        }

        if (event.providerTransactionId) {
          tx.providerTransactionId = event.providerTransactionId;
        }

        const verificationSource: PaymentVerificationSource =
          event.provider === 'mock' ? 'mock' : 'webhook';

        if (event.status === 'paid') {
          tx.status = 'paid';
          tx.verificationSource = verificationSource;
          tx.paidAt = new Date();
          await tx.save({ session });

          await this.orderCallbacks!.confirmOrderPaid(
            {
              orderId: tx.orderId,
              verificationSource,
              actorId: null,
              note: `Confirmed via verified ${event.provider} webhook (${event.providerEventId})`,
            },
            session
          );
        } else if (event.status === 'failed') {
          tx.status = 'failed';
          tx.failureCode = event.failureCode ?? 'GATEWAY_FAILED';
          tx.failureMessage = event.failureMessage ?? 'Payment failed';
          await tx.save({ session });

          await this.orderCallbacks!.markOrderPaymentFailed(
            {
              orderId: tx.orderId,
              actorId: null,
              note: tx.failureMessage,
            },
            session
          );
        } else if (event.status === 'cancelled') {
          tx.status = 'cancelled';
          tx.failureMessage = event.failureMessage ?? 'Payment cancelled';
          await tx.save({ session });

          await this.orderCallbacks!.cancelOrderFromPayment(
            {
              orderId: tx.orderId,
              actorId: null,
              note: tx.failureMessage,
            },
            session
          );
        } else {
          tx.status = 'processing';
          await tx.save({ session });
        }

          return {
            processed: true,
            duplicate: false,
            orderId: tx.orderId.toString(),
            status: tx.status,
          };
        },
        { connection: this.connection }
      );
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        // Concurrent webhook delivery raced on unique (provider, providerEventId)
        // or (provider, providerTransactionId) — treat idempotently as duplicate.
        return {
          processed: false,
          duplicate: true,
          orderId: event.orderId ?? null,
          status: 'ignored_duplicate',
        };
      }
      throw error;
    }
  }

  /**
   * Pre-executes any external payment gateway refund OUTSIDE MongoDB `withTransaction()`
   * so transient transaction retries never invoke the external gateway multiple times.
   * Returns `replayed: true` immediately if `idempotencyKey` was already recorded.
   */
  async prepareExternalRefund(params: {
    orderId: Types.ObjectId;
    orderNumber: string;
    amount: number;
    reason: string;
    idempotencyKey: string;
    externalRefundReference?: string | null;
  }): Promise<{
    existingRefund: PaymentTransactionDto | null;
    providerRefundId: string | null;
    usedGatewayApi: boolean;
  }> {
    await this.ensureModelsReady();

    const existingRefund = await this.TxModel.findOne({
      orderId: params.orderId,
      type: 'refund',
      idempotencyKey: params.idempotencyKey,
    })
      .lean<PaymentTransactionRecord | null>()
      .exec();

    if (existingRefund) {
      return {
        existingRefund: toPaymentTransactionDto(existingRefund, {
          includeAdminFields: true,
        }),
        providerRefundId: existingRefund.providerTransactionId ?? null,
        usedGatewayApi: false,
      };
    }

    const chargeTx = await this.TxModel.findOne({
      orderId: params.orderId,
      type: 'charge',
      status: { $in: ['paid', 'partially_refunded'] },
    })
      .sort({ createdAt: -1 })
      .lean<PaymentTransactionRecord | null>()
      .exec();

    if (!chargeTx) {
      throw new UnprocessableEntityError(
        'No paid charge transaction found to refund for this order',
        API_ERROR_CODES.INVALID_STATE_TRANSITION
      );
    }

    const remaining = chargeTx.amount - chargeTx.refundedAmount;
    if (params.amount <= 0 || params.amount > remaining) {
      throw new UnprocessableEntityError(
        `Refund amount (${params.amount} piasters) exceeds remaining refundable balance (${remaining} piasters)`,
        API_ERROR_CODES.INVALID_STATE_TRANSITION
      );
    }

    let providerRefundId: string | null =
      params.externalRefundReference?.trim() || null;
    let usedGatewayApi = false;

    const provider = this.paymentRegistry.getProvider(chargeTx.provider);
    if (
      provider?.refundPayment &&
      provider.isConfiguredForMethod(chargeTx.paymentMethod)
    ) {
      const gatewayRes = await provider.refundPayment({
        orderId: params.orderId.toString(),
        orderNumber: params.orderNumber,
        paymentMethod: chargeTx.paymentMethod,
        providerTransactionId: chargeTx.providerTransactionId,
        amount: params.amount,
        currency: 'EGP',
        reason: params.reason,
        idempotencyKey: params.idempotencyKey,
      });
      providerRefundId = gatewayRes.providerRefundId ?? providerRefundId;
      usedGatewayApi = gatewayRes.mode === 'gateway';
    }

    return { existingRefund: null, providerRefundId, usedGatewayApi };
  }

  /**
   * Persists an audited full or partial refund transaction atomically inside `withTransaction()`.
   * Performs ZERO external network I/O (gateway calls happen beforehand in `prepareExternalRefund`).
   * Strictly idempotent on `(orderId, type: 'refund', idempotencyKey)`.
   */
  async recordRefundTransaction(
    params: {
      orderId: Types.ObjectId;
      userId: Types.ObjectId;
      amount: number;
      reason: string;
      idempotencyKey: string;
      providerRefundId?: string | null;
      usedGatewayApi?: boolean;
    },
    session: ClientSession
  ): Promise<{ transaction: PaymentTransactionDto; replayed: boolean }> {
    await this.ensureModelsReady();

    const existingRefund = await this.TxModel.findOne({
      orderId: params.orderId,
      type: 'refund',
      idempotencyKey: params.idempotencyKey,
    })
      .session(session)
      .lean<PaymentTransactionRecord | null>()
      .exec();

    if (existingRefund) {
      return {
        transaction: toPaymentTransactionDto(existingRefund, {
          includeAdminFields: true,
        }),
        replayed: true,
      };
    }

    const chargeTx = await this.TxModel.findOne({
      orderId: params.orderId,
      type: 'charge',
      status: { $in: ['paid', 'partially_refunded'] },
    })
      .sort({ createdAt: -1 })
      .session(session)
      .exec();

    if (!chargeTx) {
      throw new UnprocessableEntityError(
        'No paid charge transaction found to refund for this order',
        API_ERROR_CODES.INVALID_STATE_TRANSITION
      );
    }

    const remaining = chargeTx.amount - chargeTx.refundedAmount;
    if (params.amount <= 0 || params.amount > remaining) {
      throw new UnprocessableEntityError(
        `Refund amount (${params.amount} piasters) exceeds remaining refundable balance (${remaining} piasters)`,
        API_ERROR_CODES.INVALID_STATE_TRANSITION
      );
    }

    const providerRefundId = params.providerRefundId?.trim() || null;

    const nextRefundedAmount = chargeTx.refundedAmount + params.amount;
    chargeTx.refundedAmount = nextRefundedAmount;
    chargeTx.status =
      nextRefundedAmount >= chargeTx.amount ? 'refunded' : 'partially_refunded';
    await chargeTx.save({ session });

    const verificationSource =
      chargeTx.paymentMethod === 'cod'
        ? 'cod_settlement'
        : chargeTx.paymentMethod === 'instapay_manual'
          ? 'admin_manual'
          : chargeTx.paymentMethod === 'mock'
            ? 'mock'
            : params.usedGatewayApi
              ? 'server_query'
              : 'admin_manual';

    const [created] = await this.TxModel.create(
      [
        {
          orderId: params.orderId,
          userId: params.userId,
          provider: chargeTx.provider,
          paymentMethod: chargeTx.paymentMethod,
          type: 'refund',
          idempotencyKey: params.idempotencyKey,
          providerIntentId: chargeTx.providerIntentId,
          providerTransactionId: providerRefundId,
          referenceCode: providerRefundId,
          referenceExpiresAt: null,
          amount: params.amount,
          refundedAmount: params.amount,
          gatewayFee: null,
          currency: 'EGP',
          status: 'refunded',
          verificationSource,
          paymentMethodSummary: `Refund: ${params.reason}`.slice(0, 160),
          manualReview: null,
          codSettlement: null,
          failureCode: null,
          failureMessage: null,
          paidAt: new Date(),
        },
      ],
      { session }
    );

    return {
      transaction: toPaymentTransactionDto(created!.toObject(), {
        includeAdminFields: true,
      }),
      replayed: false,
    };
  }

  async getPendingManualReviewCount(): Promise<number> {
    await this.ensureModelsReady();
    return this.TxModel.countDocuments({
      paymentMethod: 'instapay_manual',
      status: 'pending',
      'manualReview.reviewStatus': 'pending_review',
    }).exec();
  }
}
