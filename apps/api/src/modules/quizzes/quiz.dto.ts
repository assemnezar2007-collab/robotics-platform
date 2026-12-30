import crypto from 'node:crypto';
import type {
  InstructorQuizDto,
  QuizAttemptDto,
  StudentQuizDto,
} from '@robotics-platform/shared';
import type { QuizAttemptRecord } from './quiz-attempt.model.js';
import type { QuizQuestionSubdoc, QuizRecord } from './quiz.model.js';

function totalPoints(questions: readonly QuizQuestionSubdoc[]): number {
  return questions.reduce((sum, q) => sum + (q.points || 0), 0);
}

/**
 * Strictly sanitized Student Quiz serializer (`docs/06-rbac-matrix.md §4 #2`).
 * Explicitly strips `options[].isCorrect`, `numericAnswer`, and `explanation`.
 */
export function toStudentQuizDto(record: QuizRecord): StudentQuizDto {
  const questions = record.questions.map((q) => ({
    id: q._id.toString(),
    type: q.type,
    prompt: q.prompt,
    codeSnippet: q.codeSnippet ?? null,
    imageUrl: q.imageUrl ?? null,
    options: q.options.map((o) => ({
      id: o.id,
      text: o.text,
    })),
    numericUnit: q.numericAnswer?.unit ?? null,
    points: q.points,
  }));

  if (record.shuffleQuestions && questions.length > 1) {
    for (let i = questions.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
      const tmp = questions[i]!;
      questions[i] = questions[j]!;
      questions[j] = tmp;
    }
  }

  return {
    id: record._id.toString(),
    courseId: record.courseId.toString(),
    lessonId: record.lessonId.toString(),
    title: record.title,
    instructions: record.instructions ?? null,
    timeLimitSec: record.timeLimitSec ?? null,
    passingScorePct: record.passingScorePct,
    maxAttempts: record.maxAttempts,
    shuffleQuestions: record.shuffleQuestions,
    showCorrectAnswersAfter: record.showCorrectAnswersAfter,
    totalPoints: totalPoints(record.questions),
    questions,
  };
}

export function toInstructorQuizDto(record: QuizRecord): InstructorQuizDto {
  return {
    id: record._id.toString(),
    courseId: record.courseId.toString(),
    lessonId: record.lessonId.toString(),
    title: record.title,
    instructions: record.instructions ?? null,
    timeLimitSec: record.timeLimitSec ?? null,
    passingScorePct: record.passingScorePct,
    maxAttempts: record.maxAttempts,
    shuffleQuestions: record.shuffleQuestions,
    showCorrectAnswersAfter: record.showCorrectAnswersAfter,
    totalPoints: totalPoints(record.questions),
    questions: record.questions.map((q) => ({
      id: q._id.toString(),
      type: q.type,
      prompt: q.prompt,
      codeSnippet: q.codeSnippet ?? null,
      imageUrl: q.imageUrl ?? null,
      options: q.options.map((o) => ({
        id: o.id,
        text: o.text,
        isCorrect: o.isCorrect,
      })),
      numericAnswer: q.numericAnswer
        ? {
            value: q.numericAnswer.value,
            tolerance: q.numericAnswer.tolerance,
            ...(q.numericAnswer.unit ? { unit: q.numericAnswer.unit } : {}),
          }
        : null,
      points: q.points,
      explanation: q.explanation ?? null,
    })),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toQuizAttemptDto(
  record: QuizAttemptRecord,
  options: { includeExplanations?: boolean } = {}
): QuizAttemptDto {
  const showBreakdown =
    options.includeExplanations === true && record.status === 'submitted';
  return {
    id: record._id.toString(),
    quizId: record.quizId.toString(),
    courseId: record.courseId.toString(),
    userId: record.userId.toString(),
    attemptNumber: record.attemptNumber,
    status: record.status,
    answers: showBreakdown
      ? record.answers.map((a) => ({
          questionId: a.questionId,
          selectedOptionIds: [...a.selectedOptionIds],
          numericValue: a.numericValue ?? null,
          isCorrect: a.isCorrect,
          pointsEarned: a.pointsEarned,
          explanation: a.explanation ?? null,
        }))
      : [],
    scoreEarned: record.scoreEarned,
    maxScore: record.maxScore,
    scorePct: record.scorePct,
    passed: record.passed,
    startedAt: record.startedAt.toISOString(),
    expiresAt: record.expiresAt ? record.expiresAt.toISOString() : null,
    submittedAt: record.submittedAt ? record.submittedAt.toISOString() : null,
  };
}

/**
 * Pure server-side grading function for deterministic unit testing and runtime grading.
 */
export function gradeQuizSubmission(
  questions: readonly QuizQuestionSubdoc[],
  submittedAnswers: ReadonlyArray<{
    questionId: string;
    selectedOptionIds?: readonly string[];
    numericValue?: number | null;
  }>,
  passingScorePct: number
): {
  gradedAnswers: Array<{
    questionId: string;
    selectedOptionIds: string[];
    numericValue: number | null;
    isCorrect: boolean;
    pointsEarned: number;
    explanation: string | null;
  }>;
  scoreEarned: number;
  maxScore: number;
  scorePct: number;
  passed: boolean;
} {
  const answerMap = new Map(submittedAnswers.map((a) => [a.questionId, a]));
  let scoreEarned = 0;
  let maxScore = 0;

  const gradedAnswers = questions.map((q) => {
    const qId = q._id.toString();
    maxScore += q.points;
    const sub = answerMap.get(qId);
    const selected = Array.from(new Set(sub?.selectedOptionIds ?? []));
    const numericVal =
      typeof sub?.numericValue === 'number' && Number.isFinite(sub.numericValue)
        ? sub.numericValue
        : null;

    let isCorrect = false;
    if (q.type === 'numeric' && q.numericAnswer) {
      if (numericVal !== null) {
        isCorrect =
          Math.abs(numericVal - q.numericAnswer.value) <=
          q.numericAnswer.tolerance + 1e-9;
      }
    } else {
      const correctIds = q.options.filter((o) => o.isCorrect).map((o) => o.id);
      const correctSet = new Set(correctIds);
      isCorrect =
        selected.length === correctSet.size &&
        selected.every((id) => correctSet.has(id));
    }

    const pointsEarned = isCorrect ? q.points : 0;
    scoreEarned += pointsEarned;

    return {
      questionId: qId,
      selectedOptionIds: selected,
      numericValue: numericVal,
      isCorrect,
      pointsEarned,
      explanation: q.explanation ?? null,
    };
  });

  const scorePct =
    maxScore > 0 ? Math.round((scoreEarned / maxScore) * 100) : 0;
  const passed = scorePct >= passingScorePct;

  return { gradedAnswers, scoreEarned, maxScore, scorePct, passed };
}
