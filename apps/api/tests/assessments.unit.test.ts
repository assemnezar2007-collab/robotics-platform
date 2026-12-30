import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Types } from 'mongoose';
import {
  publicCertificateVerificationDtoSchema,
  studentQuizDtoSchema,
} from '@robotics-platform/shared';
import { toAssignmentSubmissionDto } from '../src/modules/assignments/assignment.dto.js';
import type { AssignmentSubmissionRecord } from '../src/modules/assignments/assignment-submission.model.js';
import { toPublicCertificateVerificationDto } from '../src/modules/certificates/certificate.dto.js';
import type { CertificateRecord } from '../src/modules/certificates/certificate.model.js';
import {
  gradeQuizSubmission,
  toQuizAttemptDto,
  toStudentQuizDto,
} from '../src/modules/quizzes/quiz.dto.js';
import type { QuizAttemptRecord } from '../src/modules/quizzes/quiz-attempt.model.js';
import type { QuizRecord } from '../src/modules/quizzes/quiz.model.js';

describe('Phase 5 Assessments, Certificates & Security DTO Unit Tests', () => {
  const q1Id = new Types.ObjectId();
  const q2Id = new Types.ObjectId();
  const q3Id = new Types.ObjectId();

  const sampleQuiz: QuizRecord = {
    _id: new Types.ObjectId(),
    courseId: new Types.ObjectId(),
    lessonId: new Types.ObjectId(),
    title: 'PID Control & Motor Drivers Quiz',
    instructions: 'Answer all 3 questions within 10 minutes.',
    timeLimitSec: 600,
    passingScorePct: 70,
    maxAttempts: 3,
    shuffleQuestions: false,
    showCorrectAnswersAfter: true,
    questions: [
      {
        _id: q1Id,
        type: 'single_choice',
        prompt: 'What is the purpose of a flyback diode on a DC motor?',
        codeSnippet: null,
        imageUrl: null,
        options: [
          { id: 'a', text: 'Increase RPM', isCorrect: false },
          { id: 'b', text: 'Clamp inductive voltage spikes', isCorrect: true },
        ],
        numericAnswer: null,
        points: 10,
        explanation: 'Inductive loads generate reverse EMF when switched off.',
      },
      {
        _id: q2Id,
        type: 'multiple_choice',
        prompt: 'Select all valid I2C bus signals:',
        codeSnippet: null,
        imageUrl: null,
        options: [
          { id: 'sda', text: 'SDA', isCorrect: true },
          { id: 'scl', text: 'SCL', isCorrect: true },
          { id: 'mosi', text: 'MOSI', isCorrect: false },
        ],
        numericAnswer: null,
        points: 10,
        explanation: 'I2C uses SDA and SCL; MOSI belongs to SPI.',
      },
      {
        _id: q3Id,
        type: 'numeric',
        prompt: 'Calculate current (mA) for 5V across a 220 Ohm resistor:',
        codeSnippet: null,
        imageUrl: null,
        options: [],
        numericAnswer: { value: 22.73, tolerance: 0.5, unit: 'mA' },
        points: 10,
        explanation: 'I = V / R = 5 / 220 = 22.73 mA.',
      },
    ],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  it('toStudentQuizDto strips all answer keys (isCorrect, numericAnswer, explanation) and passes strict schema', () => {
    const dto = toStudentQuizDto(sampleQuiz);
    const parsed = studentQuizDtoSchema.parse(dto);

    assert.equal(parsed.totalPoints, 30);
    assert.equal(parsed.questions.length, 3);
    for (const q of parsed.questions) {
      assert.equal('numericAnswer' in q, false);
      assert.equal('explanation' in q, false);
      for (const opt of q.options) {
        assert.equal('isCorrect' in opt, false);
      }
    }
    assert.equal(parsed.questions[2]?.numericUnit, 'mA');
  });

  it('gradeQuizSubmission grades single_choice, multiple_choice exact set, and numeric with tolerance', () => {
    const perfect = gradeQuizSubmission(
      sampleQuiz.questions,
      [
        { questionId: q1Id.toString(), selectedOptionIds: ['b'] },
        { questionId: q2Id.toString(), selectedOptionIds: ['scl', 'sda'] },
        { questionId: q3Id.toString(), numericValue: 22.5 }, // within +-0.5 tolerance
      ],
      70
    );

    assert.equal(perfect.scoreEarned, 30);
    assert.equal(perfect.maxScore, 30);
    assert.equal(perfect.scorePct, 100);
    assert.equal(perfect.passed, true);

    const partialFail = gradeQuizSubmission(
      sampleQuiz.questions,
      [
        { questionId: q1Id.toString(), selectedOptionIds: ['b'] },
        // Extra wrong option selected -> must fail multiple_choice
        {
          questionId: q2Id.toString(),
          selectedOptionIds: ['sda', 'scl', 'mosi'],
        },
        // Outside tolerance (22.73 +- 0.5)
        { questionId: q3Id.toString(), numericValue: 24.0 },
      ],
      70
    );

    assert.equal(partialFail.scoreEarned, 10);
    assert.equal(partialFail.scorePct, 33);
    assert.equal(partialFail.passed, false);
    assert.equal(partialFail.gradedAnswers[1]?.isCorrect, false);
    assert.equal(partialFail.gradedAnswers[2]?.isCorrect, false);
  });

  it('toAssignmentSubmissionDto strips private storageKey from attachments', () => {
    const rec: AssignmentSubmissionRecord = {
      _id: new Types.ObjectId(),
      assignmentId: new Types.ObjectId(),
      courseId: new Types.ObjectId(),
      userId: new Types.ObjectId(),
      attemptNumber: 1,
      textContent: 'PID tuning results',
      repoUrl: 'https://github.com/example/pid-bot',
      demoVideoUrl: null,
      attachments: [
        {
          fileName: 'firmware.zip',
          storageKey: 'private/assignment-submissions/a/u/secret-uuid.zip',
          mimeType: 'application/zip',
          sizeBytes: 2048,
        },
      ],
      status: 'submitted',
      rubricScores: [],
      totalScore: null,
      passed: false,
      instructorFeedback: null,
      gradedBy: null,
      gradedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const dto = toAssignmentSubmissionDto(rec);
    assert.equal(dto.attachments.length, 1);
    assert.equal('storageKey' in (dto.attachments[0] as object), false);
  });

  it('toPublicCertificateVerificationDto omits internal IDs and immediately reflects revocation', () => {
    const revokedAt = new Date();
    const record: CertificateRecord = {
      _id: new Types.ObjectId(),
      certificateCode: 'RP-2026-ABCDE12345',
      userId: new Types.ObjectId(),
      courseId: new Types.ObjectId(),
      enrollmentId: new Types.ObjectId(),
      recipientName: 'Salma Ali',
      courseTitle: 'Autonomous Mobile Robotics',
      instructorName: 'Omar Hassan',
      issuedAt: new Date(Date.now() - 86_400_000),
      status: 'revoked',
      revokedAt,
      revokedBy: new Types.ObjectId(),
      revocationReason: 'Academic integrity review',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const pub = toPublicCertificateVerificationDto(record);
    const parsed = publicCertificateVerificationDtoSchema.parse(pub);
    assert.equal(parsed.status, 'revoked');
    assert.equal(parsed.revocationReason, 'Academic integrity review');
    assert.equal('userId' in (pub as object), false);
    assert.equal('revokedBy' in (pub as object), false);
  });

  it('toQuizAttemptDto strips per-question answers when showCorrectAnswersAfter is false or attempt timed out', () => {
    const attemptRec: QuizAttemptRecord = {
      _id: new Types.ObjectId(),
      quizId: sampleQuiz._id,
      courseId: sampleQuiz.courseId,
      userId: new Types.ObjectId(),
      attemptNumber: 1,
      status: 'submitted',
      answers: [
        {
          questionId: q1Id.toString(),
          selectedOptionIds: ['b'],
          numericValue: null,
          isCorrect: true,
          pointsEarned: 10,
          explanation: 'Clamp inductive spikes',
        },
      ],
      scoreEarned: 10,
      maxScore: 30,
      scorePct: 33,
      passed: false,
      startedAt: new Date(Date.now() - 60_000),
      expiresAt: new Date(Date.now() + 240_000),
      submittedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const hidden = toQuizAttemptDto(attemptRec, { includeExplanations: false });
    assert.equal(hidden.answers.length, 0);
    assert.equal(hidden.scoreEarned, 10);

    const shown = toQuizAttemptDto(attemptRec, { includeExplanations: true });
    assert.equal(shown.answers.length, 1);
    assert.equal(shown.answers[0]?.isCorrect, true);

    const timedOut = toQuizAttemptDto(
      { ...attemptRec, status: 'timed_out' },
      { includeExplanations: true }
    );
    assert.equal(timedOut.answers.length, 0);
  });
});
