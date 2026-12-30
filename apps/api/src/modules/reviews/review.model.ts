import mongoose, {
  Schema,
  Types,
  type Connection,
  type Model,
} from 'mongoose';
import {
  REVIEW_STATUSES,
  REVIEW_TARGET_TYPES,
  type ReviewStatus,
  type ReviewTargetType,
} from '@robotics-platform/shared';

export interface ReviewRecord {
  _id: Types.ObjectId;
  targetType: ReviewTargetType;
  targetId: Types.ObjectId;
  userId: Types.ObjectId;
  authorName: string;
  rating: number;
  title: string;
  comment: string;
  isVerifiedPurchase: boolean;
  status: ReviewStatus;
  createdAt: Date;
  updatedAt: Date;
}

const reviewSchema = new Schema<ReviewRecord>(
  {
    targetType: {
      type: String,
      enum: REVIEW_TARGET_TYPES,
      required: true,
    },
    targetId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    authorName: { type: String, required: true, trim: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String, required: true, trim: true },
    comment: { type: String, required: true, trim: true },
    isVerifiedPurchase: { type: Boolean, default: true },
    status: {
      type: String,
      enum: REVIEW_STATUSES,
      default: 'published',
    },
  },
  {
    collection: 'reviews',
    timestamps: true,
  }
);

reviewSchema.index(
  { userId: 1, targetType: 1, targetId: 1 },
  { unique: true }
);
reviewSchema.index({ targetType: 1, targetId: 1, status: 1, createdAt: -1 });

export function getReviewModel(
  connection: Connection = mongoose.connection
): Model<ReviewRecord> {
  return (
    (connection.models.Review as Model<ReviewRecord> | undefined) ??
    connection.model<ReviewRecord>('Review', reviewSchema)
  );
}
