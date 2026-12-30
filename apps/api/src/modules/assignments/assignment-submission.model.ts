import mongoose, {
  Schema,
  Types,
  type Connection,
  type Model,
} from 'mongoose';
import {
  ASSIGNMENT_SUBMISSION_STATUSES,
  type AssignmentSubmissionStatus,
} from '@robotics-platform/shared';

export interface SubmissionAttachmentRecord {
  fileName: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
}

export interface SubmissionRubricScoreRecord {
  criterion: string;
  points: number;
  comment: string | null;
}

export interface AssignmentSubmissionRecord {
  _id: Types.ObjectId;
  assignmentId: Types.ObjectId;
  courseId: Types.ObjectId;
  userId: Types.ObjectId;
  attemptNumber: number;
  textContent: string | null;
  repoUrl: string | null;
  demoVideoUrl: string | null;
  attachments: SubmissionAttachmentRecord[];
  status: AssignmentSubmissionStatus;
  rubricScores: SubmissionRubricScoreRecord[];
  totalScore: number | null;
  passed: boolean;
  instructorFeedback: string | null;
  gradedBy: Types.ObjectId | null;
  gradedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const attachmentSchema = new Schema<SubmissionAttachmentRecord>(
  {
    fileName: { type: String, required: true, trim: true },
    storageKey: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const rubricScoreSchema = new Schema<SubmissionRubricScoreRecord>(
  {
    criterion: { type: String, required: true, trim: true },
    points: { type: Number, required: true, min: 0 },
    comment: { type: String, default: null },
  },
  { _id: false }
);

const assignmentSubmissionSchema = new Schema<AssignmentSubmissionRecord>(
  {
    assignmentId: { type: Schema.Types.ObjectId, required: true },
    courseId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    attemptNumber: { type: Number, required: true, min: 1 },
    textContent: { type: String, default: null },
    repoUrl: { type: String, default: null },
    demoVideoUrl: { type: String, default: null },
    attachments: { type: [attachmentSchema], default: [] },
    status: {
      type: String,
      enum: ASSIGNMENT_SUBMISSION_STATUSES,
      default: 'submitted',
    },
    rubricScores: { type: [rubricScoreSchema], default: [] },
    totalScore: { type: Number, default: null },
    passed: { type: Boolean, default: false },
    instructorFeedback: { type: String, default: null },
    gradedBy: { type: Schema.Types.ObjectId, default: null },
    gradedAt: { type: Date, default: null },
  },
  {
    collection: 'assignment_submissions',
    timestamps: true,
  }
);

assignmentSubmissionSchema.index(
  { assignmentId: 1, userId: 1, attemptNumber: -1 },
  { unique: true }
);
assignmentSubmissionSchema.index({ courseId: 1, status: 1, createdAt: 1 });
assignmentSubmissionSchema.index({ userId: 1, courseId: 1, passed: 1 });

export function getAssignmentSubmissionModel(
  connection: Connection = mongoose.connection
): Model<AssignmentSubmissionRecord> {
  return (
    (connection.models.AssignmentSubmission as
      | Model<AssignmentSubmissionRecord>
      | undefined) ??
    connection.model<AssignmentSubmissionRecord>(
      'AssignmentSubmission',
      assignmentSubmissionSchema
    )
  );
}
