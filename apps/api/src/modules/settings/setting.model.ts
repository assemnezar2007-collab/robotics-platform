import mongoose, {
  Schema,
  Types,
  type Connection,
  type Model,
} from 'mongoose';
import {
  SETTINGS_GROUPS,
  type SettingsGroup,
} from '@robotics-platform/shared';

export interface SettingRecord {
  _id: Types.ObjectId;
  group: SettingsGroup;
  data: Record<string, unknown>;
  updatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const settingSchema = new Schema<SettingRecord>(
  {
    group: {
      type: String,
      enum: SETTINGS_GROUPS,
      required: true,
      unique: true,
    },
    data: {
      type: Schema.Types.Mixed,
      required: true,
      default: {},
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    collection: 'settings',
    timestamps: true,
  }
);

export function getSettingModel(
  connection: Connection = mongoose.connection
): Model<SettingRecord> {
  return (
    (connection.models.Setting as Model<SettingRecord> | undefined) ??
    connection.model<SettingRecord>('Setting', settingSchema)
  );
}
