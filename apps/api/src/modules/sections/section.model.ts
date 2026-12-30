import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';

export interface SectionRecord {
  _id: Types.ObjectId;
  courseId: Types.ObjectId;
  title: string;
  titleAr: string | null;
  description: string | null;
  sortOrder: number;
  isPublished: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type SectionDocument = HydratedDocument<SectionRecord>;

export const SECTION_MODEL_NAME = 'Section';

export const sectionSchema = new Schema<SectionRecord>(
  {
    courseId: {
      type: Schema.Types.ObjectId,
      ref: 'Course',
      required: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    titleAr: { type: String, default: null, trim: true, maxlength: 180 },
    description: { type: String, default: null, trim: true, maxlength: 500 },
    sortOrder: { type: Number, required: true, min: 0, default: 0 },
    isPublished: { type: Boolean, default: true },
  },
  {
    collection: 'sections',
    timestamps: true,
    versionKey: false,
  }
);

sectionSchema.index({ courseId: 1, sortOrder: 1 });

export function getSectionModel(
  connection: Connection = mongoose.connection
): Model<SectionRecord> {
  return (
    (connection.models[SECTION_MODEL_NAME] as
      | Model<SectionRecord>
      | undefined) ??
    connection.model<SectionRecord>(SECTION_MODEL_NAME, sectionSchema)
  );
}
