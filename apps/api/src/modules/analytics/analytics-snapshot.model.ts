import mongoose, {
  Schema,
  Types,
  type Connection,
  type Model,
} from 'mongoose';

export interface AnalyticsDailySnapshotRecord {
  _id: Types.ObjectId;
  date: string; // YYYY-MM-DD (UTC)
  grossRevenuePiasters: number;
  courseRevenuePiasters: number;
  hardwareRevenuePiasters: number;
  refundsTotalPiasters: number;
  ordersCount: number;
  paidOrdersCount: number;
  newUsersCount: number;
  newEnrollmentsCount: number;
  certificatesIssuedCount: number;
  generatedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const analyticsDailySnapshotSchema = new Schema<AnalyticsDailySnapshotRecord>(
  {
    date: {
      type: String,
      required: true,
      unique: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    grossRevenuePiasters: { type: Number, required: true, min: 0, default: 0 },
    courseRevenuePiasters: { type: Number, required: true, min: 0, default: 0 },
    hardwareRevenuePiasters: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    refundsTotalPiasters: { type: Number, required: true, min: 0, default: 0 },
    ordersCount: { type: Number, required: true, min: 0, default: 0 },
    paidOrdersCount: { type: Number, required: true, min: 0, default: 0 },
    newUsersCount: { type: Number, required: true, min: 0, default: 0 },
    newEnrollmentsCount: { type: Number, required: true, min: 0, default: 0 },
    certificatesIssuedCount: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    generatedAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    collection: 'analytics_daily_snapshots',
    timestamps: true,
  }
);

export function getAnalyticsDailySnapshotModel(
  connection: Connection = mongoose.connection
): Model<AnalyticsDailySnapshotRecord> {
  return (
    (connection.models.AnalyticsDailySnapshot as
      | Model<AnalyticsDailySnapshotRecord>
      | undefined) ??
    connection.model<AnalyticsDailySnapshotRecord>(
      'AnalyticsDailySnapshot',
      analyticsDailySnapshotSchema
    )
  );
}
