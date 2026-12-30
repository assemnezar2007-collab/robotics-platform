import mongoose, {
  Schema,
  Types,
  type Connection,
  type Model,
} from 'mongoose';
import {
  ASSIGNMENT_ALLOWED_TYPES,
  type AssignmentAllowedType,
} from '@robotics-platform/shared';

export interface AssignmentRubricCriterionRecord {
  criterion: string;
  maxPoints: number;
  description: string | null;
}

export interface AssignmentRecord {
  _id: Types.ObjectId;
  courseId: Types.ObjectId;
  lessonId: Types.ObjectId;
  title: string;
  instructions: string;
  allowedTypes: AssignmentAllowedType[];
  maxScore: number;
  passingScore: number;
  rubric: AssignmentRubricCriterionRecord[];
  attachmentUrls: string[];
  createdAt: Date;
  updatedAt: Date;
}

const rubricCriterionSchema = new Schema<AssignmentRubricCriterionRecord>(
  {
    criterion: { type: String, required: true, trim: true },
    maxPoints: { type: Number, required: true, min: 1 },
    description: { type: String, default: null },
  },
  { _id: false }
);

const assignmentSchema = new Schema<AssignmentRecord>(
  {
    courseId: { type: Schema.Types.ObjectId, required: true },
    lessonId: { type: Schema.Types.ObjectId, required: true },
    title: { type: String, required: true, trim: true },
    instructions: { type: String, required: true },
    allowedTypes: {
      type: [String],
      enum: ASSIGNMENT_ALLOWED_TYPES,
      required: true,
    },
    maxScore: { type: Number, required: true, min: 1 },
    passingScore: { type: Number, required: true, min: 1 },
    rubric: { type: [rubricCriterionSchema], default: [] },
    attachmentUrls: { type: [String], default: [] },
  },
  {
    collection: 'assignments',
    timestamps: true,
  }
);

assignmentSchema.index({ lessonId: 1 }, { unique: true });
assignmentSchema.index({ courseId: 1 });

export function getAssignmentModel(
  connection: Connection = mongoose.connection
): Model<AssignmentRecord> {
  return (
    (connection.models.Assignment as Model<AssignmentRecord> | undefined) ??
    connection.model<AssignmentRecord>('Assignment', assignmentSchema)
  );
}
