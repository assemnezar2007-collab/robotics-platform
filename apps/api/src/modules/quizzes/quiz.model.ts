import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import {
  QUIZ_QUESTION_TYPES,
  type QuizQuestionType,
} from '@robotics-platform/shared';

export interface QuizOptionSubdoc {
  id: string;
  text: string;
  isCorrect: boolean;
}

export interface QuizNumericAnswerSubdoc {
  value: number;
  tolerance: number;
  unit: string | null;
}

export interface QuizQuestionSubdoc {
  _id: Types.ObjectId;
  type: QuizQuestionType;
  prompt: string;
  codeSnippet: string | null;
  imageUrl: string | null;
  options: QuizOptionSubdoc[];
  numericAnswer: QuizNumericAnswerSubdoc | null;
  points: number;
  explanation: string | null;
}

export interface QuizRecord {
  _id: Types.ObjectId;
  courseId: Types.ObjectId;
  lessonId: Types.ObjectId;
  title: string;
  instructions: string | null;
  timeLimitSec: number | null;
  passingScorePct: number;
  maxAttempts: number;
  shuffleQuestions: boolean;
  showCorrectAnswersAfter: boolean;
  questions: QuizQuestionSubdoc[];
  createdAt: Date;
  updatedAt: Date;
}

export type QuizDocument = HydratedDocument<QuizRecord>;

export const QUIZ_MODEL_NAME = 'Quiz';

const quizOptionSchema = new Schema<QuizOptionSubdoc>(
  {
    id: { type: String, required: true, trim: true, maxlength: 40 },
    text: { type: String, required: true, trim: true, maxlength: 400 },
    isCorrect: { type: Boolean, required: true },
  },
  { _id: false }
);

const quizNumericSchema = new Schema<QuizNumericAnswerSubdoc>(
  {
    value: { type: Number, required: true },
    tolerance: { type: Number, default: 0, min: 0 },
    unit: { type: String, default: null, trim: true, maxlength: 40 },
  },
  { _id: false }
);

const quizQuestionSchema = new Schema<QuizQuestionSubdoc>(
  {
    type: { type: String, enum: QUIZ_QUESTION_TYPES, required: true },
    prompt: { type: String, required: true, trim: true, maxlength: 2000 },
    codeSnippet: { type: String, default: null, maxlength: 4000 },
    imageUrl: { type: String, default: null, maxlength: 2048 },
    options: { type: [quizOptionSchema], default: [] },
    numericAnswer: { type: quizNumericSchema, default: null },
    points: { type: Number, default: 1, min: 1, max: 100 },
    explanation: { type: String, default: null, maxlength: 1000 },
  },
  { _id: true }
);

export const quizSchema = new Schema<QuizRecord>(
  {
    courseId: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    lessonId: { type: Schema.Types.ObjectId, ref: 'Lesson', required: true },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    instructions: { type: String, default: null, maxlength: 2000 },
    timeLimitSec: { type: Number, default: null, min: 30, max: 14_400 },
    passingScorePct: { type: Number, default: 70, min: 1, max: 100 },
    maxAttempts: { type: Number, default: 3, min: 1, max: 50 },
    shuffleQuestions: { type: Boolean, default: false },
    showCorrectAnswersAfter: { type: Boolean, default: true },
    questions: { type: [quizQuestionSchema], required: true },
  },
  {
    collection: 'quizzes',
    timestamps: true,
    versionKey: false,
  }
);

quizSchema.index({ lessonId: 1 }, { unique: true });
quizSchema.index({ courseId: 1 });

export function getQuizModel(
  connection: Connection = mongoose.connection
): Model<QuizRecord> {
  return (
    (connection.models[QUIZ_MODEL_NAME] as Model<QuizRecord> | undefined) ??
    connection.model<QuizRecord>(QUIZ_MODEL_NAME, quizSchema)
  );
}
