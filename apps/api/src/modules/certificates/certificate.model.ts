import mongoose, {
  Schema,
  Types,
  type Connection,
  type Model,
} from 'mongoose';
import {
  CERTIFICATE_STATUSES,
  type CertificateStatus,
} from '@robotics-platform/shared';

export interface CertificateRecord {
  _id: Types.ObjectId;
  certificateCode: string;
  userId: Types.ObjectId;
  courseId: Types.ObjectId;
  enrollmentId: Types.ObjectId;
  recipientName: string;
  courseTitle: string;
  instructorName: string;
  issuedAt: Date;
  status: CertificateStatus;
  revokedAt: Date | null;
  revokedBy: Types.ObjectId | null;
  revocationReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const certificateSchema = new Schema<CertificateRecord>(
  {
    certificateCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    userId: { type: Schema.Types.ObjectId, required: true },
    courseId: { type: Schema.Types.ObjectId, required: true },
    enrollmentId: { type: Schema.Types.ObjectId, required: true },
    recipientName: { type: String, required: true, trim: true },
    courseTitle: { type: String, required: true, trim: true },
    instructorName: { type: String, required: true, trim: true },
    issuedAt: { type: Date, required: true },
    status: {
      type: String,
      enum: CERTIFICATE_STATUSES,
      default: 'valid',
    },
    revokedAt: { type: Date, default: null },
    revokedBy: { type: Schema.Types.ObjectId, default: null },
    revocationReason: { type: String, default: null },
  },
  {
    collection: 'certificates',
    timestamps: true,
  }
);

certificateSchema.index({ certificateCode: 1 }, { unique: true });
certificateSchema.index({ userId: 1, courseId: 1 }, { unique: true });
certificateSchema.index({ status: 1, issuedAt: -1 });
certificateSchema.index({ issuedAt: -1 });

export function getCertificateModel(
  connection: Connection = mongoose.connection
): Model<CertificateRecord> {
  return (
    (connection.models.Certificate as Model<CertificateRecord> | undefined) ??
    connection.model<CertificateRecord>('Certificate', certificateSchema)
  );
}
