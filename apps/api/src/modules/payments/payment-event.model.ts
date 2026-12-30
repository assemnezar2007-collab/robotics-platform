import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import {
  PAYMENT_PROVIDERS,
  type PaymentProvider,
} from '@robotics-platform/shared';

export type PaymentEventStatus =
  | 'received'
  | 'processed'
  | 'ignored_duplicate'
  | 'rejected_signature'
  | 'failed';

export interface PaymentEventRecord {
  _id: Types.ObjectId;
  provider: PaymentProvider;
  providerEventId: string;
  paymentTransactionId: Types.ObjectId | null;
  orderId: Types.ObjectId | null;
  eventType: string;
  signatureVerified: boolean;
  payloadHash: string;
  status: PaymentEventStatus;
  errorMessage: string | null;
  processedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type PaymentEventDocument = HydratedDocument<PaymentEventRecord>;

export const PAYMENT_EVENT_MODEL_NAME = 'PaymentEvent';

export const paymentEventSchema = new Schema<PaymentEventRecord>(
  {
    provider: { type: String, enum: PAYMENT_PROVIDERS, required: true },
    providerEventId: { type: String, required: true, trim: true, maxlength: 160 },
    paymentTransactionId: {
      type: Schema.Types.ObjectId,
      ref: 'PaymentTransaction',
      default: null,
    },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', default: null },
    eventType: { type: String, required: true, trim: true, maxlength: 120 },
    signatureVerified: { type: Boolean, required: true },
    payloadHash: { type: String, required: true, maxlength: 64 },
    status: {
      type: String,
      enum: [
        'received',
        'processed',
        'ignored_duplicate',
        'rejected_signature',
        'failed',
      ],
      default: 'received',
    },
    errorMessage: { type: String, default: null, maxlength: 500 },
    processedAt: { type: Date, default: null },
  },
  {
    collection: 'payment_events',
    timestamps: true,
    versionKey: false,
  }
);

paymentEventSchema.index({ provider: 1, providerEventId: 1 }, { unique: true });
paymentEventSchema.index({ orderId: 1, createdAt: -1 });

export function getPaymentEventModel(
  connection: Connection = mongoose.connection
): Model<PaymentEventRecord> {
  return (
    (connection.models[PAYMENT_EVENT_MODEL_NAME] as
      | Model<PaymentEventRecord>
      | undefined) ??
    connection.model<PaymentEventRecord>(
      PAYMENT_EVENT_MODEL_NAME,
      paymentEventSchema
    )
  );
}
