import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';

export interface CouponRedemptionRecord {
  _id: Types.ObjectId;
  couponId: Types.ObjectId;
  userId: Types.ObjectId;
  orderId: Types.ObjectId;
  discountApplied: number;
  redeemedAt: Date;
}

export type CouponRedemptionDocument = HydratedDocument<CouponRedemptionRecord>;

export const COUPON_REDEMPTION_MODEL_NAME = 'CouponRedemption';

export const couponRedemptionSchema = new Schema<CouponRedemptionRecord>(
  {
    couponId: {
      type: Schema.Types.ObjectId,
      ref: 'Coupon',
      required: true,
    },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    orderId: { type: Schema.Types.ObjectId, ref: 'Order', required: true },
    discountApplied: { type: Number, required: true, min: 0 },
    redeemedAt: { type: Date, default: () => new Date() },
  },
  {
    collection: 'coupon_redemptions',
    timestamps: false,
    versionKey: false,
  }
);

couponRedemptionSchema.index({ couponId: 1, orderId: 1 }, { unique: true });
couponRedemptionSchema.index({ couponId: 1, userId: 1 });

export function getCouponRedemptionModel(
  connection: Connection = mongoose.connection
): Model<CouponRedemptionRecord> {
  return (
    (connection.models[COUPON_REDEMPTION_MODEL_NAME] as
      | Model<CouponRedemptionRecord>
      | undefined) ??
    connection.model<CouponRedemptionRecord>(
      COUPON_REDEMPTION_MODEL_NAME,
      couponRedemptionSchema
    )
  );
}
