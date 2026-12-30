import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import {
  VIDEO_ASSET_STATUSES,
  VIDEO_PROVIDERS,
  type VideoAssetStatus,
  type VideoProvider,
} from '@robotics-platform/shared';

export interface VideoAssetRecord {
  _id: Types.ObjectId;
  ownerId: Types.ObjectId;
  courseId: Types.ObjectId | null;
  provider: VideoProvider;
  providerAssetId: string;
  mimeType: string;
  status: VideoAssetStatus;
  durationSec: number;
  hlsPlaybackPath: string;
  thumbnailUrl: string | null;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type VideoAssetDocument = HydratedDocument<VideoAssetRecord>;

export const VIDEO_ASSET_MODEL_NAME = 'VideoAsset';

export const videoAssetSchema = new Schema<VideoAssetRecord>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', default: null },
    provider: { type: String, enum: VIDEO_PROVIDERS, required: true },
    providerAssetId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    mimeType: {
      type: String,
      default: 'video/mp4',
      trim: true,
      maxlength: 100,
    },
    status: {
      type: String,
      enum: VIDEO_ASSET_STATUSES,
      default: 'uploading',
    },
    durationSec: { type: Number, default: 0, min: 0 },
    hlsPlaybackPath: { type: String, required: true, trim: true, maxlength: 512 },
    thumbnailUrl: { type: String, default: null, trim: true, maxlength: 2048 },
    errorMessage: { type: String, default: null, trim: true, maxlength: 500 },
  },
  {
    collection: 'video_assets',
    timestamps: true,
    versionKey: false,
  }
);

videoAssetSchema.index({ provider: 1, providerAssetId: 1 }, { unique: true });
videoAssetSchema.index({ ownerId: 1, createdAt: -1 });
videoAssetSchema.index({ courseId: 1 });

export function getVideoAssetModel(
  connection: Connection = mongoose.connection
): Model<VideoAssetRecord> {
  return (
    (connection.models[VIDEO_ASSET_MODEL_NAME] as
      | Model<VideoAssetRecord>
      | undefined) ??
    connection.model<VideoAssetRecord>(VIDEO_ASSET_MODEL_NAME, videoAssetSchema)
  );
}
