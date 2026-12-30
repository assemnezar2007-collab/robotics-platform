import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createAssignmentRequestSchema,
  createQuizRequestSchema,
  createReviewRequestSchema,
  studentQuizDtoSchema,
  submitAssignmentRequestSchema,
  updateQuizRequestSchema,
} from '../src/index.js';

describe('Shared Phase 5 Quizzes, Assignments, Certificates & Reviews contracts', () => {
  it('validates quiz creation with numeric tolerance & choice rules and strictly rejects leaked isCorrect on studentQuizDtoSchema', () => {
    const validQuiz = createQuizRequestSchema.safeParse({
      title: 'Ohm Law & RC Filters',
      timeLimitSec: 600,
      passingScorePct: 75,
      questions: [
        {
          type: 'single_choice',
          prompt: 'Which register configures STM32 GPIO direction?',
          options: [
            { id: 'a', text: 'MODER', isCorrect: true },
            { id: 'b', text: 'IDR', isCorrect: false },
          ],
          points: 2,
        },
        {
          type: 'numeric',
          prompt: 'Calculate cutoff frequency fc (Hz) for R=1k, C=1uF.',
          numericAnswer: { value: 159.15, tolerance: 1.5, unit: 'Hz' },
          points: 3,
        },
      ],
    });
    assert.equal(validQuiz.success, true);

    // Partial update must NOT inject defaults
    const patched = updateQuizRequestSchema.parse({ passingScorePct: 80 });
    assert.deepEqual(patched, { passingScorePct: 80 });

    // Student quiz DTO must fail strict parsing if isCorrect leaks
    const leakedStudentQuiz = studentQuizDtoSchema.safeParse({
      id: '507f1f77bcf86cd799439011',
      courseId: '507f1f77bcf86cd799439012',
      lessonId: '507f1f77bcf86cd799439013',
      title: 'Test Quiz',
      instructions: null,
      timeLimitSec: 300,
      passingScorePct: 70,
      maxAttempts: 3,
      shuffleQuestions: false,
      showCorrectAnswersAfter: true,
      totalPoints: 1,
      questions: [
        {
          id: 'q1',
          type: 'single_choice',
          prompt: 'Q?',
          codeSnippet: null,
          imageUrl: null,
          options: [{ id: 'a', text: 'A', isCorrect: true }],
          numericUnit: null,
          points: 1,
        },
      ],
    });
    assert.equal(leakedStudentQuiz.success, false);
  });

  it('validates assignment passingScore <= maxScore, submission content requirement, and review rating bounds', () => {
    assert.equal(
      createAssignmentRequestSchema.safeParse({
        title: 'PID Line Follower Lab',
        instructions: 'Tune Kp, Ki, Kd and submit your oscilloscope screenshots.',
        maxScore: 100,
        passingScore: 110,
      }).success,
      false
    );

    assert.equal(submitAssignmentRequestSchema.safeParse({}).success, false);
    assert.equal(
      submitAssignmentRequestSchema.safeParse({
        repoUrl: 'https://github.com/student/stm32-pid-lab',
      }).success,
      true
    );

    assert.equal(
      createReviewRequestSchema.safeParse({
        rating: 6,
        title: 'Too high',
        comment: 'Invalid rating value',
      }).success,
      false
    );
  });
});
