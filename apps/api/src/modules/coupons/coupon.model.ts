import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import {
  COUPON_DISCOUNT_TYPES,
  COUPON_SCOPES,
  type CouponDiscountType,
  type CouponScope,
} from '@robotics-platform/shared';

export interface CouponRecord {
  _id: Types.ObjectId;
  code: string;
  description: string | null;
  discountType: CouponDiscountType;
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderAmount: number;
  scope: CouponScope;
  applicableIds: Types.ObjectId[];
  startsAt: Date | null;
  expiresAt: Date | null;
  maxTotalUses: number | null;
  usedCount: number;
  maxUsesPerUser: number;
  firstOrderOnly: boolean;
  isActive: boolean;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type CouponDocument = HydratedDocument<CouponRecord>;

export const COUPON_MODEL_NAME = 'Coupon';

export const couponSchema = new Schema<CouponRecord>(
  {
    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 40,
    },
    description: { type: String, default: null, trim: true, maxlength: 240 },
    discountType: {
      type: String,
      enum: COUPON_DISCOUNT_TYPES,
      required: true,
    },
    discountValue: { type: Number, required: true, min: 0 },
    maxDiscountAmount: { type: Number, default: null, min: 0 },
    minOrderAmount: { type: Number, default: 0, min: 0 },
    scope: { type: String, enum: COUPON_SCOPES, default: 'all' },
    applicableIds: { type: [Schema.Types.ObjectId], default: [] },
    startsAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    maxTotalUses: { type: Number, default: null, min: 1 },
    usedCount: { type: Number, default: 0, min: 0 },
    maxUsesPerUser: { type: Number, default: 1, min: 1 },
    firstOrderOnly: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    deletedAt: { type: Date, default: null },
  },
  {
    collection: 'coupons',
    timestamps: true,
    versionKey: false,
  }
);

couponSchema.index(
  { code: 1 },
  { unique: true, partialFilterExpression: { deletedAt: { $type: 'null' } } }
);
couponSchema.index({ isActive: 1, expiresAt: 1 });

export function getCouponModel(
  connection: Connection = mongoose.connection
): Model<CouponRecord> {
  return (
    (connection.models[COUPON_MODEL_NAME] as Model<CouponRecord> | undefined) ??
    connection.model<CouponRecord>(COUPON_MODEL_NAME, couponSchema)
  );
}
