import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import mongoose, { type Connection } from 'mongoose';
import { API_ERROR_CODES } from '@robotics-platform/shared';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { parseEnv } from '../src/config/env.js';
import { createLogger, type AppLogger } from '../src/logger/logger.js';
import { getUserModel } from '../src/modules/users/user.model.js';
import { seedInitialAdmin } from '../src/seeds/admin.seed.js';
import { createJwtConfigFromEnv, signAccessToken } from '../src/utils/jwt.js';

describe('Phase 5 LMS Assessments, Assignments, Certificates & Reviews (MongoDB Replica Set integration)', () => {
  let connection: Connection;
  let logger: AppLogger;
  let server: http.Server;
  let baseUrl: string;
  let adminToken: string;
  let instructorToken: string;
  let otherInstructorToken: string;
  let studentToken: string;
  let unverifiedBuyerToken: string;
  const dbName = `rp_test_phase5_${Date.now()}`;

  before(async () => {
    const env = parseEnv({
      NODE_ENV: 'test',
      MONGODB_URI: `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0&directConnection=true`,
      JWT_ACCESS_SECRET: 'phase5-integration-test-jwt-secret-at-least-32-chars',
      SEED_ADMIN_ENABLED: 'true',
      SEED_ADMIN_EMAIL: 'admin@robotics.test',
      SEED_ADMIN_PASSWORD: 'AdminPassword123!',
    });

    logger = createLogger(env);
    await connectDatabase({ uri: env.mongodbUri, logger });
    connection = mongoose.connection;

    const seedRes = await seedInitialAdmin(
      {
        confirm: true,
        email: 'admin@robotics.test',
        password: 'AdminPassword123!',
        firstName: 'Admin',
        lastName: 'P5',
      },
      { connection, logger }
    );

    const UserModel = getUserModel(connection);
    const [instructor, otherInstructor, student, buyer] =
      await UserModel.create([
        {
          email: 'inst-p5@robotics.test',
          passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$fake$fake',
          firstName: 'Omar',
          lastName: 'Hassan',
          roles: ['instructor', 'student', 'customer'],
          preferredLanguage: 'en',
          status: 'active',
          isEmailVerified: true,
          tokenVersion: 0,
          addresses: [],
          deletedAt: null,
        },
        {
          email: 'inst2-p5@robotics.test',
          passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$fake$fake',
          firstName: 'Nour',
          lastName: 'Adel',
          roles: ['instructor', 'student', 'customer'],
          preferredLanguage: 'ar',
          status: 'active',
          isEmailVerified: true,
          tokenVersion: 0,
          addresses: [],
          deletedAt: null,
        },
        {
          email: 'student-p5@robotics.test',
          passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$fake$fake',
          firstName: 'Salma',
          lastName: 'Ali',
          roles: ['student', 'customer'],
          preferredLanguage: 'ar',
          status: 'active',
          isEmailVerified: true,
          tokenVersion: 0,
          addresses: [],
          deletedAt: null,
        },
        {
          email: 'buyer-p5@robotics.test',
          passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$fake$fake',
          firstName: 'Tarek',
          lastName: 'Samir',
          roles: ['student', 'customer'],
          preferredLanguage: 'en',
          status: 'active',
          isEmailVerified: true,
          tokenVersion: 0,
          addresses: [],
          deletedAt: null,
        },
      ]);

    const jwtConfig = createJwtConfigFromEnv(env);
    adminToken = (
      await signAccessToken(
        {
          sub: seedRes.adminUserId,
          roles: ['admin'],
          tokenVersion: 0,
        },
        jwtConfig
      )
    ).accessToken;
    instructorToken = (
      await signAccessToken(
        {
          sub: instructor!._id.toString(),
          roles: ['instructor', 'student', 'customer'],
          tokenVersion: 0,
        },
        jwtConfig
      )
    ).accessToken;
    otherInstructorToken = (
      await signAccessToken(
        {
          sub: otherInstructor!._id.toString(),
          roles: ['instructor', 'student', 'customer'],
          tokenVersion: 0,
        },
        jwtConfig
      )
    ).accessToken;
    studentToken = (
      await signAccessToken(
        {
          sub: student!._id.toString(),
          roles: ['student', 'customer'],
          tokenVersion: 0,
        },
        jwtConfig
      )
    ).accessToken;
    unverifiedBuyerToken = (
      await signAccessToken(
        {
          sub: buyer!._id.toString(),
          roles: ['student', 'customer'],
          tokenVersion: 0,
        },
        jwtConfig
      )
    ).accessToken;

    const app = createApp({ env, logger, connection });
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (connection?.db) {
      await connection.db.dropDatabase();
    }
    await disconnectDatabase(logger);
  });

  async function api(
    method: string,
    path: string,
    token?: string,
    body?: unknown
  ) {
    const res = await fetch(`${baseUrl}/api/v1${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const json = (await res.json()) as {
      success: boolean;
      data?: Record<string, unknown>;
      error?: { code?: string; message?: string };
    };
    return { status: res.status, json };
  }

  it('completes end-to-end quiz -> assignment -> certificate claim/verify/revoke -> verified reviews', async () => {
    // 1. Create category & free published course with 2 lessons (quiz + assignment)
    const catRes = await api('POST', '/categories', adminToken, {
      name: 'Embedded Control',
      slug: 'embedded-control',
      type: 'course',
    });
    assert.equal(catRes.status, 201);
    const categoryId = String(catRes.json.data?.id);

    const courseRes = await api('POST', '/courses', instructorToken, {
      title: 'PID Control Lab',
      slug: 'pid-control-lab',
      subtitle: 'Hands-on PID lab course.',
      categoryId,
      level: 'intermediate',
      domain: 'robotics',
      pricingType: 'free',
      price: 0,
      description: 'Complete PID tuning theory and firmware assignment.',
    });
    assert.equal(courseRes.status, 201);
    const courseId = String(courseRes.json.data?.id);

    const secRes = await api(
      'POST',
      `/courses/${courseId}/sections`,
      instructorToken,
      { title: 'Week 1: Control Loop', isPublished: true }
    );
    assert.equal(secRes.status, 201);
    const sectionId = String(secRes.json.data?.id);

    const quizLessonRes = await api(
      'POST',
      `/sections/${sectionId}/lessons`,
      instructorToken,
      {
        title: 'PID Knowledge Check',
        slug: 'pid-knowledge-check',
        type: 'quiz',
      }
    );
    assert.equal(quizLessonRes.status, 201);
    const quizLessonId = String(quizLessonRes.json.data?.id);

    const assignLessonRes = await api(
      'POST',
      `/sections/${sectionId}/lessons`,
      instructorToken,
      {
        title: 'Motor Controller Firmware Lab',
        slug: 'motor-controller-firmware-lab',
        type: 'assignment',
      }
    );
    assert.equal(assignLessonRes.status, 201);
    const assignLessonId = String(assignLessonRes.json.data?.id);

    // Publish course
    await api('POST', `/courses/${courseId}/submit-review`, instructorToken);
    const pubRes = await api('PATCH', `/courses/${courseId}/status`, adminToken, {
      status: 'published',
    });
    assert.equal(pubRes.status, 200);

    // 2. Attach quiz & assignment
    const quizCreate = await api(
      'POST',
      `/lessons/${quizLessonId}/quiz`,
      instructorToken,
      {
        title: 'PID Checkpoint Quiz',
        timeLimitSec: 300,
        passingScorePct: 70,
        maxAttempts: 2,
        questions: [
          {
            type: 'single_choice',
            prompt: 'Which term removes steady-state error?',
            options: [
              { id: 'p', text: 'Proportional', isCorrect: false },
              { id: 'i', text: 'Integral', isCorrect: true },
            ],
            points: 10,
            explanation: 'Integral accumulates steady-state error over time.',
          },
        ],
      }
    );
    assert.equal(quizCreate.status, 201);
    const quizId = String(quizCreate.json.data?.id);

    const assignCreate = await api(
      'POST',
      `/lessons/${assignLessonId}/assignment`,
      instructorToken,
      {
        title: 'Submit PID Tuning Repo',
        instructions: 'Push your STM32 PID tuning repo and test report.',
        allowedTypes: ['repo_url', 'text_report'],
        maxScore: 100,
        passingScore: 60,
        rubric: [
          { criterion: 'Stability', maxPoints: 60 },
          { criterion: 'Documentation', maxPoints: 40 },
        ],
      }
    );
    assert.equal(assignCreate.status, 201);
    const assignmentId = String(assignCreate.json.data?.id);

    // 3. Enroll student
    const enrollRes = await api(
      'POST',
      `/courses/${courseId}/enroll`,
      studentToken
    );
    assert.equal(enrollRes.status, 201);

    // 4. Student fetches sanitized quiz (must NOT leak isCorrect)
    const takeRes = await api('GET', `/quizzes/${quizId}/take`, studentToken);
    assert.equal(takeRes.status, 200);
    const questions = takeRes.json.data?.questions as Array<{
      id: string;
      options: Array<Record<string, unknown>>;
    }>;
    assert.equal('isCorrect' in (questions[0]?.options[0] ?? {}), false);

    // 5. Claim certificate BEFORE completing assessments -> must fail with CERTIFICATE_CRITERIA_NOT_MET
    const earlyClaim = await api(
      'POST',
      `/courses/${courseId}/certificate/claim`,
      studentToken
    );
    assert.equal(earlyClaim.status, 422);
    assert.equal(
      earlyClaim.json.error?.code,
      API_ERROR_CODES.CERTIFICATE_CRITERIA_NOT_MET
    );

    // 6. Start & pass quiz
    const startAttempt = await api(
      'POST',
      `/quizzes/${quizId}/attempts`,
      studentToken
    );
    assert.equal(startAttempt.status, 201);
    const attemptId = String(startAttempt.json.data?.id);

    const submitAttempt = await api(
      'POST',
      `/quiz-attempts/${attemptId}/submit`,
      studentToken,
      {
        answers: [{ questionId: questions[0]!.id, selectedOptionIds: ['i'] }],
      }
    );
    assert.equal(submitAttempt.status, 200);
    assert.equal(submitAttempt.json.data?.passed, true);

    // 7. Submit assignment & grade it (otherInstructor must be blocked!)
    const subRes = await api(
      'POST',
      `/assignments/${assignmentId}/submissions`,
      studentToken,
      {
        textContent: 'Tuned Kp=1.2, Ki=0.4, Kd=0.05 with <2% overshoot.',
        repoUrl: 'https://github.com/salma/stm32-pid',
      }
    );
    assert.equal(subRes.status, 201);
    const submissionId = String(subRes.json.data?.id);

    const otherGrade = await api(
      'PATCH',
      `/submissions/${submissionId}/grade`,
      otherInstructorToken,
      {
        decision: 'graded',
        rubricScores: [
          { criterion: 'Stability', points: 55 },
          { criterion: 'Documentation', points: 35 },
        ],
        totalScore: 90,
        instructorFeedback: 'Unauthorized attempt',
      }
    );
    assert.equal(otherGrade.status, 403);

    const gradeRes = await api(
      'PATCH',
      `/submissions/${submissionId}/grade`,
      instructorToken,
      {
        decision: 'graded',
        rubricScores: [
          { criterion: 'Stability', points: 55 },
          { criterion: 'Documentation', points: 35 },
        ],
        totalScore: 90,
        instructorFeedback: 'Excellent step response and clear lab report.',
      }
    );
    assert.equal(gradeRes.status, 200);
    assert.equal(gradeRes.json.data?.passed, true);

    // 8. Claim certificate now -> succeeds, public verify returns valid, admin revoke reflects immediately
    const claimRes = await api(
      'POST',
      `/courses/${courseId}/certificate/claim`,
      studentToken
    );
    assert.equal(claimRes.status, 201);
    const certId = String(claimRes.json.data?.id);
    const certCode = String(claimRes.json.data?.certificateCode);
    assert.equal(claimRes.json.data?.status, 'valid');

    const verifyValid = await api('GET', `/certificates/verify/${certCode}`);
    assert.equal(verifyValid.status, 200);
    assert.equal(verifyValid.json.data?.status, 'valid');
    assert.equal(verifyValid.json.data?.recipientName, 'Salma Ali');

    const revokeRes = await api(
      'PATCH',
      `/admin/certificates/${certId}/revoke`,
      adminToken,
      { reason: 'Issued in error during QA test' }
    );
    assert.equal(revokeRes.status, 200);

    const verifyRevoked = await api('GET', `/certificates/verify/${certCode}`);
    assert.equal(verifyRevoked.status, 200);
    assert.equal(verifyRevoked.json.data?.status, 'revoked');

    // 9. Reviews: instructor self-review blocked, unverified user blocked, enrolled student succeeds
    const selfReview = await api(
      'POST',
      `/courses/${courseId}/reviews`,
      instructorToken,
      {
        rating: 5,
        title: 'Best course ever',
        comment: 'Self-review must be blocked by RBAC guardrail.',
      }
    );
    assert.equal(selfReview.status, 403);
    assert.equal(
      selfReview.json.error?.code,
      API_ERROR_CODES.SELF_REVIEW_FORBIDDEN
    );

    const unenrolledReview = await api(
      'POST',
      `/courses/${courseId}/reviews`,
      unverifiedBuyerToken,
      {
        rating: 4,
        title: 'Not enrolled',
        comment: 'Should fail without active enrollment.',
      }
    );
    assert.equal(unenrolledReview.status, 403);

    const okReview = await api(
      'POST',
      `/courses/${courseId}/reviews`,
      studentToken,
      {
        rating: 5,
        title: 'Very practical PID lab',
        comment: 'The hands-on STM32 assignment solidified PID tuning.',
      }
    );
    assert.equal(okReview.status, 201);
  });
});
