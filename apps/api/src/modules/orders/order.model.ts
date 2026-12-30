import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import {
  CART_ITEM_TYPES,
  COUPON_DISCOUNT_TYPES,
  CURRENCY_EGP,
  FULFILLMENT_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_PROVIDERS,
  PAYMENT_STATUSES,
  type CartItemType,
  type CouponDiscountType,
  type FulfillmentStatus,
  type PaymentMethod,
  type PaymentProvider,
  type PaymentStatus,
} from '@robotics-platform/shared';

export interface OrderItemSnapshot {
  itemType: CartItemType;
  productId: Types.ObjectId | null;
  variantId: Types.ObjectId | null;
  courseId: Types.ObjectId | null;
  bundleCourseIds: Types.ObjectId[];
  title: string;
  titleAr: string | null;
  sku: string | null;
  imageUrl: string | null;
  quantity: number;
  unitPrice: number;
  costPriceSnapshot: number;
  discountAllocated: number;
  lineTotal: number;
  fulfillmentStatus: FulfillmentStatus;
}

export interface OrderStatusHistoryEntry {
  statusType: 'payment' | 'fulfillment';
  from: string | null;
  to: string;
  note: string | null;
  actorId: Types.ObjectId | null;
  at: Date;
}

export interface OrderRecord {
  _id: Types.ObjectId;
  orderNumber: string;
  userId: Types.ObjectId;
  idempotencyKey: string | null;
  hasPhysicalItems: boolean;
  hasDigitalItems: boolean;
  items: OrderItemSnapshot[];
  pricing: {
    currency: typeof CURRENCY_EGP;
    subtotal: number;
    discountTotal: number;
    shippingTotal: number;
    taxTotal: number;
    grandTotal: number;
  };
  couponSnapshot: {
    couponId: Types.ObjectId;
    code: string;
    discountType: CouponDiscountType;
    discountAmount: number;
  } | null;
  shippingAddress: {
    recipientName: string;
    phone: string;
    country: string;
    city: string;
    line1: string;
    line2: string | null;
    postalCode: string | null;
  } | null;
  shippingMethod: {
    code: string;
    label: string;
    carrier: string | null;
    trackingNumber: string | null;
    shippedAt: Date | null;
    deliveredAt: Date | null;
  } | null;
  paymentProvider: PaymentProvider;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  fulfillmentStatus: FulfillmentStatus;
  refundedTotal: number;
  stockReserved: boolean;
  stockCommitted: boolean;
  stockRestocked: boolean;
  reservationExpiresAt: Date | null;
  statusHistory: OrderStatusHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

export type OrderDocument = HydratedDocument<OrderRecord>;

export const ORDER_MODEL_NAME = 'Order';

const orderItemSchema = new Schema<OrderItemSnapshot>(
  {
    itemType: { type: String, enum: CART_ITEM_TYPES, required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', default: null },
    variantId: {
      type: Schema.Types.ObjectId,
      ref: 'ProductVariant',
      default: null,
    },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', default: null },
    bundleCourseIds: { type: [Schema.Types.ObjectId], default: [] },
    title: { type: String, required: true, trim: true, maxlength: 260 },
    titleAr: { type: String, default: null, trim: true, maxlength: 260 },
    sku: { type: String, default: null, trim: true, maxlength: 80 },
    imageUrl: { type: String, default: null, trim: true, maxlength: 2048 },
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    costPriceSnapshot: { type: Number, default: 0, min: 0 },
    discountAllocated: { type: Number, default: 0, min: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
    fulfillmentStatus: {
      type: String,
      enum: FULFILLMENT_STATUSES,
      default: 'unfulfilled',
    },
  },
  { _id: false }
);

const statusHistorySchema = new Schema<OrderStatusHistoryEntry>(
  {
    statusType: {
      type: String,
      enum: ['payment', 'fulfillment'],
      required: true,
    },
    from: { type: String, default: null },
    to: { type: String, required: true },
    note: { type: String, default: null, maxlength: 500 },
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    at: { type: Date, default: () => new Date() },
  },
  { _id: false }
);

export const orderSchema = new Schema<OrderRecord>(
  {
    orderNumber: { type: String, required: true, trim: true, maxlength: 40 },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    idempotencyKey: { type: String, default: null, trim: true, maxlength: 80 },
    hasPhysicalItems: { type: Boolean, required: true },
    hasDigitalItems: { type: Boolean, required: true },
    items: { type: [orderItemSchema], required: true },
    pricing: {
      currency: { type: String, default: CURRENCY_EGP },
      subtotal: { type: Number, required: true, min: 0 },
      discountTotal: { type: Number, default: 0, min: 0 },
      shippingTotal: { type: Number, default: 0, min: 0 },
      taxTotal: { type: Number, default: 0, min: 0 },
      grandTotal: { type: Number, required: true, min: 0 },
    },
    couponSnapshot: {
      type: new Schema(
        {
          couponId: { type: Schema.Types.ObjectId, ref: 'Coupon', required: true },
          code: { type: String, required: true },
          discountType: {
            type: String,
            enum: COUPON_DISCOUNT_TYPES,
            required: true,
          },
          discountAmount: { type: Number, required: true, min: 0 },
        },
        { _id: false }
      ),
      default: null,
    },
    shippingAddress: {
      type: new Schema(
        {
          recipientName: { type: String, required: true },
          phone: { type: String, required: true },
          country: { type: String, required: true },
          city: { type: String, required: true },
          line1: { type: String, required: true },
          line2: { type: String, default: null },
          postalCode: { type: String, default: null },
        },
        { _id: false }
      ),
      default: null,
    },
    shippingMethod: {
      type: new Schema(
        {
          code: { type: String, required: true },
          label: { type: String, required: true },
          carrier: { type: String, default: null },
          trackingNumber: { type: String, default: null },
          shippedAt: { type: Date, default: null },
          deliveredAt: { type: Date, default: null },
        },
        { _id: false }
      ),
      default: null,
    },
    paymentProvider: { type: String, enum: PAYMENT_PROVIDERS, required: true },
    paymentMethod: { type: String, enum: PAYMENT_METHODS, required: true },
    paymentStatus: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: 'pending',
    },
    fulfillmentStatus: {
      type: String,
      enum: FULFILLMENT_STATUSES,
      default: 'unfulfilled',
    },
    refundedTotal: { type: Number, default: 0, min: 0 },
    stockReserved: { type: Boolean, default: false },
    stockCommitted: { type: Boolean, default: false },
    stockRestocked: { type: Boolean, default: false },
    reservationExpiresAt: { type: Date, default: null },
    statusHistory: { type: [statusHistorySchema], default: [] },
  },
  {
    collection: 'orders',
    timestamps: true,
    versionKey: false,
  }
);

orderSchema.index({ orderNumber: 1 }, { unique: true });
orderSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotencyKey: { $type: 'string', $gt: '' },
    },
  }
);
orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index({ paymentStatus: 1, reservationExpiresAt: 1 });
orderSchema.index({ paymentMethod: 1, paymentStatus: 1 });
orderSchema.index({ fulfillmentStatus: 1, createdAt: -1 });
orderSchema.index({ createdAt: -1 });

export function getOrderModel(
  connection: Connection = mongoose.connection
): Model<OrderRecord> {
  return (
    (connection.models[ORDER_MODEL_NAME] as Model<OrderRecord> | undefined) ??
    connection.model<OrderRecord>(ORDER_MODEL_NAME, orderSchema)
  );
}
