import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import {
  QUIZ_ATTEMPT_STATUSES,
  type QuizAttemptStatus,
} from '@robotics-platform/shared';

export interface QuizAttemptAnswerSubdoc {
  questionId: string;
  selectedOptionIds: string[];
  numericValue: number | null;
  isCorrect: boolean;
  pointsEarned: number;
  explanation: string | null;
}

export interface QuizAttemptRecord {
  _id: Types.ObjectId;
  quizId: Types.ObjectId;
  courseId: Types.ObjectId;
  userId: Types.ObjectId;
  attemptNumber: number;
  status: QuizAttemptStatus;
  answers: QuizAttemptAnswerSubdoc[];
  scoreEarned: number;
  maxScore: number;
  scorePct: number;
  passed: boolean;
  startedAt: Date;
  expiresAt: Date | null;
  submittedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type QuizAttemptDocument = HydratedDocument<QuizAttemptRecord>;

export const QUIZ_ATTEMPT_MODEL_NAME = 'QuizAttempt';

const attemptAnswerSchema = new Schema<QuizAttemptAnswerSubdoc>(
  {
    questionId: { type: String, required: true },
    selectedOptionIds: { type: [String], default: [] },
    numericValue: { type: Number, default: null },
    isCorrect: { type: Boolean, default: false },
    pointsEarned: { type: Number, default: 0, min: 0 },
    explanation: { type: String, default: null },
  },
  { _id: false }
);

export const quizAttemptSchema = new Schema<QuizAttemptRecord>(
  {
    quizId: { type: Schema.Types.ObjectId, ref: 'Quiz', required: true },
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    attemptNumber: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: QUIZ_ATTEMPT_STATUSES,
      default: 'in_progress',
    },
    answers: { type: [attemptAnswerSchema], default: [] },
    scoreEarned: { type: Number, default: 0, min: 0 },
    maxScore: { type: Number, default: 0, min: 0 },
    scorePct: { type: Number, default: 0, min: 0, max: 100 },
    passed: { type: Boolean, default: false },
    startedAt: { type: Date, required: true },
    expiresAt: { type: Date, default: null },
    submittedAt: { type: Date, default: null },
  },
  {
    collection: 'quiz_attempts',
    timestamps: true,
    versionKey: false,
  }
);

quizAttemptSchema.index(
  { quizId: 1, userId: 1, attemptNumber: 1 },
  { unique: true }
);
quizAttemptSchema.index({ courseId: 1, userId: 1, passed: 1 });

export function getQuizAttemptModel(
  connection: Connection = mongoose.connection
): Model<QuizAttemptRecord> {
  return (
    (connection.models[QUIZ_ATTEMPT_MODEL_NAME] as
      | Model<QuizAttemptRecord>
      | undefined) ??
    connection.model<QuizAttemptRecord>(
      QUIZ_ATTEMPT_MODEL_NAME,
      quizAttemptSchema
    )
  );
}
