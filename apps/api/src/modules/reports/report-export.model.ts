import mongoose, {
  Schema,
  Types,
  type Connection,
  type Model,
} from 'mongoose';
import {
  REPORT_EXPORT_FORMATS,
  REPORT_EXPORT_STATUSES,
  REPORT_TYPES,
  type ReportExportFormat,
  type ReportExportStatus,
  type ReportType,
} from '@robotics-platform/shared';

export interface ReportExportRecord {
  _id: Types.ObjectId;
  reportType: ReportType;
  format: ReportExportFormat;
  status: ReportExportStatus;
  fileName: string;
  mimeType: string;
  contentBase64: string;
  rowCount: number;
  requestedBy: Types.ObjectId;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const reportExportSchema = new Schema<ReportExportRecord>(
  {
    reportType: {
      type: String,
      enum: REPORT_TYPES,
      required: true,
    },
    format: {
      type: String,
      enum: REPORT_EXPORT_FORMATS,
      required: true,
    },
    status: {
      type: String,
      enum: REPORT_EXPORT_STATUSES,
      required: true,
      default: 'completed',
    },
    fileName: {
      type: String,
      required: true,
      maxlength: 160,
    },
    mimeType: {
      type: String,
      required: true,
      maxlength: 120,
    },
    contentBase64: {
      type: String,
      required: true,
    },
    rowCount: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    requestedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    collection: 'report_exports',
    timestamps: true,
  }
);

reportExportSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
reportExportSchema.index({ requestedBy: 1, createdAt: -1 });
reportExportSchema.index({ createdAt: -1 });

export function getReportExportModel(
  connection: Connection = mongoose.connection
): Model<ReportExportRecord> {
  return (
    (connection.models.ReportExport as Model<ReportExportRecord> | undefined) ??
    connection.model<ReportExportRecord>('ReportExport', reportExportSchema)
  );
}
