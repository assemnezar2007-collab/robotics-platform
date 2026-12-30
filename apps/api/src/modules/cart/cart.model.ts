import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import { CART_ITEM_TYPES, type CartItemType } from '@robotics-platform/shared';

export interface CartItemSubdoc {
  _id: Types.ObjectId;
  itemType: CartItemType;
  productId: Types.ObjectId | null;
  variantId: Types.ObjectId | null;
  courseId: Types.ObjectId | null;
  quantity: number;
  addedAt: Date;
}

export interface CartRecord {
  _id: Types.ObjectId;
  userId: Types.ObjectId | null;
  guestToken: string | null;
  items: CartItemSubdoc[];
  couponCode: string | null;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type CartDocument = HydratedDocument<CartRecord>;

export const CART_MODEL_NAME = 'Cart';

const cartItemSchema = new Schema<CartItemSubdoc>(
  {
    itemType: { type: String, enum: CART_ITEM_TYPES, required: true },
    productId: { type: Schema.Types.ObjectId, ref: 'Product', default: null },
    variantId: {
      type: Schema.Types.ObjectId,
      ref: 'ProductVariant',
      default: null,
    },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', default: null },
    quantity: { type: Number, required: true, min: 1, max: 100 },
    addedAt: { type: Date, default: () => new Date() },
  },
  { _id: true }
);

export const cartSchema = new Schema<CartRecord>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    guestToken: { type: String, default: null, trim: true, maxlength: 128 },
    items: { type: [cartItemSchema], default: [] },
    couponCode: { type: String, default: null, trim: true, uppercase: true },
    expiresAt: { type: Date, default: null },
  },
  {
    collection: 'carts',
    timestamps: true,
    versionKey: false,
  }
);

cartSchema.index(
  { userId: 1 },
  { unique: true, partialFilterExpression: { userId: { $type: 'objectId' } } }
);
cartSchema.index(
  { guestToken: 1 },
  {
    unique: true,
    partialFilterExpression: { guestToken: { $type: 'string', $gt: '' } },
  }
);
cartSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export function getCartModel(
  connection: Connection = mongoose.connection
): Model<CartRecord> {
  return (
    (connection.models[CART_MODEL_NAME] as Model<CartRecord> | undefined) ??
    connection.model<CartRecord>(CART_MODEL_NAME, cartSchema)
  );
}
