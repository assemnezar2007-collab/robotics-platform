import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import {
  COMMUNITY_ALL_ALLOWED_MIMES,
  COMMUNITY_ATTACHMENT_KINDS,
  COMMUNITY_MAX_TEXT_LENGTH,
  type CommunityAllowedMime,
  type CommunityAttachmentKind,
} from '@robotics-platform/shared';

export interface CommunityAttachmentRecord {
  kind: CommunityAttachmentKind;
  storageKey: string;
  fileName: string;
  mimeType: CommunityAllowedMime;
  sizeBytes: number;
  durationSec: number | null;
}

export interface CommunityMessageRecord {
  _id: Types.ObjectId;
  courseId: Types.ObjectId;
  senderId: Types.ObjectId;
  text: string;
  attachments: CommunityAttachmentRecord[];
  replyToMessageId: Types.ObjectId | null;
  deletedAt: Date | null;
  deletedById: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type CommunityMessageDocument = HydratedDocument<CommunityMessageRecord>;

export const COMMUNITY_MESSAGE_MODEL_NAME = 'CommunityMessage';

const communityAttachmentSchema = new Schema<CommunityAttachmentRecord>(
  {
    kind: {
      type: String,
      enum: COMMUNITY_ATTACHMENT_KINDS,
      required: true,
    },
    storageKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 240,
    },
    fileName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    mimeType: {
      type: String,
      enum: COMMUNITY_ALL_ALLOWED_MIMES,
      required: true,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 1,
    },
    durationSec: {
      type: Number,
      default: null,
      min: 0,
    },
  },
  { _id: false }
);

export const communityMessageSchema = new Schema<CommunityMessageRecord>(
  {
    courseId: {
      type: Schema.Types.ObjectId,
      ref: 'Course',
      required: true,
    },
    senderId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    text: {
      type: String,
      default: '',
      trim: true,
      maxlength: COMMUNITY_MAX_TEXT_LENGTH,
    },
    attachments: {
      type: [communityAttachmentSchema],
      default: [],
    },
    replyToMessageId: {
      type: Schema.Types.ObjectId,
      ref: COMMUNITY_MESSAGE_MODEL_NAME,
      default: null,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedById: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    collection: 'community_messages',
    timestamps: true,
    versionKey: false,
  }
);

communityMessageSchema.index({ courseId: 1, _id: -1 });
communityMessageSchema.index({ courseId: 1, createdAt: -1 });
communityMessageSchema.index({ courseId: 1, senderId: 1, createdAt: -1 });

export function getCommunityMessageModel(
  connection: Connection = mongoose.connection
): Model<CommunityMessageRecord> {
  return (
    (connection.models[COMMUNITY_MESSAGE_MODEL_NAME] as
      | Model<CommunityMessageRecord>
      | undefined) ??
    connection.model<CommunityMessageRecord>(
      COMMUNITY_MESSAGE_MODEL_NAME,
      communityMessageSchema
    )
  );
}
