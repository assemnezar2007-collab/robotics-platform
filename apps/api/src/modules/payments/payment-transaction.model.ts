import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import {
  CURRENCY_EGP,
  MANUAL_REVIEW_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_PROVIDERS,
  PAYMENT_STATUSES,
  PAYMENT_TRANSACTION_TYPES,
  PAYMENT_VERIFICATION_SOURCES,
  type ManualReviewStatus,
  type PaymentMethod,
  type PaymentProvider,
  type PaymentStatus,
  type PaymentTransactionType,
  type PaymentVerificationSource,
} from '@robotics-platform/shared';

export interface ManualReviewSubdoc {
  required: boolean;
  reviewStatus: ManualReviewStatus;
  transactionReference: string | null;
  senderIdentifier: string | null;
  receiptStorageKey: string | null;
  receiptMimeType: string | null;
  receiptSizeBytes: number | null;
  submittedAt: Date | null;
  submissionIdempotencyKey: string | null;
  verifyIdempotencyKey: string | null;
  reviewedBy: Types.ObjectId | null;
  reviewedAt: Date | null;
  reviewNote: string | null;
  rejectionReason: string | null;
}

export interface CodSettlementSubdoc {
  confirmedBy: Types.ObjectId;
  confirmedAt: Date;
  collectedAmount: number;
  courierReference: string | null;
  note: string | null;
  settlementIdempotencyKey: string | null;
}

export interface PaymentTransactionRecord {
  _id: Types.ObjectId;
  orderId: Types.ObjectId;
  userId: Types.ObjectId;
  provider: PaymentProvider;
  paymentMethod: PaymentMethod;
  type: PaymentTransactionType;
  idempotencyKey: string | null;
  providerIntentId: string | null;
  providerTransactionId: string | null;
  referenceCode: string | null;
  referenceExpiresAt: Date | null;
  amount: number;
  refundedAmount: number;
  gatewayFee: number | null;
  currency: typeof CURRENCY_EGP;
  status: PaymentStatus;
  verificationSource: PaymentVerificationSource | null;
  paymentMethodSummary: string | null;
  manualReview: ManualReviewSubdoc | null;
  codSettlement: CodSettlementSubdoc | null;
  failureCode: string | null;
  failureMessage: string | null;
  rawMetadata?: Record<string, unknown> | null;
  paidAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type PaymentTransactionDocument =
  HydratedDocument<PaymentTransactionRecord>;

export const PAYMENT_TRANSACTION_MODEL_NAME = 'PaymentTransaction';

const manualReviewSchema = new Schema<ManualReviewSubdoc>(
  {
    required: { type: Boolean, default: true },
    reviewStatus: {
      type: String,
      enum: MANUAL_REVIEW_STATUSES,
      default: 'awaiting_submission',
    },
    transactionReference: {
      type: String,
      default: null,
      trim: true,
      maxlength: 120,
    },
    senderIdentifier: {
      type: String,
      default: null,
      trim: true,
      maxlength: 120,
    },
    // Private object storage key ONLY — never a public URL
    receiptStorageKey: {
      type: String,
      default: null,
      trim: true,
      maxlength: 260,
    },
    receiptMimeType: { type: String, default: null, maxlength: 100 },
    receiptSizeBytes: { type: Number, default: null, min: 0 },
    submittedAt: { type: Date, default: null },
    submissionIdempotencyKey: { type: String, default: null, maxlength: 80 },
    verifyIdempotencyKey: { type: String, default: null, maxlength: 80 },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, default: null, maxlength: 500 },
    rejectionReason: { type: String, default: null, maxlength: 300 },
  },
  { _id: false }
);

const codSettlementSchema = new Schema<CodSettlementSubdoc>(
  {
    confirmedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    confirmedAt: { type: Date, required: true },
    collectedAmount: { type: Number, required: true, min: 0 },
    courierReference: { type: String, default: null, maxlength: 120 },
    note: { type: String, default: null, maxlength: 400 },
    settlementIdempotencyKey: { type: String, default: null, maxlength: 80 },
  },
  { _id: false }
);

export const paymentTransactionSchema = new Schema<PaymentTransactionRecord>(
  {
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    provider: { type: String, enum: PAYMENT_PROVIDERS, required: true },
    paymentMethod: { type: String, enum: PAYMENT_METHODS, required: true },
    type: {
      type: String,
      enum: PAYMENT_TRANSACTION_TYPES,
      default: 'charge',
    },
    idempotencyKey: { type: String, default: null, trim: true, maxlength: 80 },
    providerIntentId: { type: String, default: null, trim: true, maxlength: 160 },
    providerTransactionId: {
      type: String,
      default: null,
      trim: true,
      maxlength: 160,
    },
    referenceCode: { type: String, default: null, trim: true, maxlength: 120 },
    referenceExpiresAt: { type: Date, default: null },
    amount: { type: Number, required: true, min: 0 },
    refundedAmount: { type: Number, default: 0, min: 0 },
    gatewayFee: { type: Number, default: null, min: 0 },
    currency: { type: String, default: CURRENCY_EGP },
    status: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: 'pending',
    },
    verificationSource: {
      type: String,
      enum: PAYMENT_VERIFICATION_SOURCES,
      default: null,
    },
    paymentMethodSummary: { type: String, default: null, maxlength: 160 },
    manualReview: { type: manualReviewSchema, default: null },
    codSettlement: { type: codSettlementSchema, default: null },
    failureCode: { type: String, default: null, maxlength: 80 },
    failureMessage: { type: String, default: null, maxlength: 300 },
    rawMetadata: { type: Schema.Types.Mixed, default: null, select: false },
    paidAt: { type: Date, default: null },
  },
  {
    collection: 'payment_transactions',
    timestamps: true,
    versionKey: false,
  }
);

paymentTransactionSchema.index({ orderId: 1, createdAt: -1 });
paymentTransactionSchema.index({ userId: 1, createdAt: -1 });
paymentTransactionSchema.index(
  { orderId: 1, type: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotencyKey: { $type: 'string', $gt: '' },
    },
  }
);
// Partial unique indexes per docs/04-database-design.md Section 4.1 (zero null-collision bugs)
paymentTransactionSchema.index(
  { provider: 1, providerTransactionId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      providerTransactionId: { $type: 'string', $gt: '' },
    },
  }
);
paymentTransactionSchema.index(
  { provider: 1, 'manualReview.transactionReference': 1 },
  {
    unique: true,
    partialFilterExpression: {
      'manualReview.transactionReference': { $type: 'string', $gt: '' },
    },
  }
);
paymentTransactionSchema.index({ 'manualReview.reviewStatus': 1, createdAt: 1 });
paymentTransactionSchema.index(
  { referenceCode: 1 },
  {
    partialFilterExpression: {
      referenceCode: { $type: 'string', $gt: '' },
    },
  }
);

export function getPaymentTransactionModel(
  connection: Connection = mongoose.connection
): Model<PaymentTransactionRecord> {
  return (
    (connection.models[PAYMENT_TRANSACTION_MODEL_NAME] as
      | Model<PaymentTransactionRecord>
      | undefined) ??
    connection.model<PaymentTransactionRecord>(
      PAYMENT_TRANSACTION_MODEL_NAME,
      paymentTransactionSchema
    )
  );
}
