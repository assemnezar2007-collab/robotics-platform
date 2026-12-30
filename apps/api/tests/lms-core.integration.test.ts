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

describe('Phase 3 LMS Core, Video Adapter, Enrollments & Progress (MongoDB Replica Set integration)', () => {
  let connection: Connection;
  let logger: AppLogger;
  let server: http.Server;
  let baseUrl: string;
  let adminToken: string;
  let instructorAToken: string;
  let instructorBToken: string;
  let studentToken: string;
  const dbName = `rp_test_phase3_${Date.now()}`;

  before(async () => {
    const env = parseEnv({
      NODE_ENV: 'test',
      MONGODB_URI: `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0&directConnection=true`,
      JWT_ACCESS_SECRET: 'phase3-integration-test-jwt-secret-at-least-32-chars',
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
        lastName: 'P3',
      },
      { connection, logger }
    );

    const UserModel = getUserModel(connection);
    const [instructorA, instructorB, student] = await UserModel.create([
      {
        email: 'instructor-a@robotics.test',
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
        email: 'instructor-b@robotics.test',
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
        email: 'student-p3@robotics.test',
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
    ]);

    const jwtConfig = createJwtConfigFromEnv(env);
    adminToken = (
      await signAccessToken(
        { sub: seedRes.adminUserId, roles: ['admin'], tokenVersion: 0 },
        jwtConfig
      )
    ).accessToken;
    instructorAToken = (
      await signAccessToken(
        {
          sub: instructorA!._id.toString(),
          roles: ['instructor', 'student', 'customer'],
          tokenVersion: 0,
        },
        jwtConfig
      )
    ).accessToken;
    instructorBToken = (
      await signAccessToken(
        {
          sub: instructorB!._id.toString(),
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

    const app = createApp({ env, logger, connection });
    server = await new Promise<http.Server>((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (connection) {
      await connection.dropDatabase();
      await disconnectDatabase(logger);
    }
  });

  it('enforces Instructor ABAC, video upload/playback, unpublished section gating, free preview vs NOT_ENROLLED, ALREADY_ENROLLED, and minVideoWatchPct progress rules', async () => {
    // 1. Admin creates course category
    const catRes = await fetch(`${baseUrl}/api/v1/categories`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        type: 'course',
        name: 'Embedded Systems',
        slug: 'embedded-systems',
      }),
    });
    assert.equal(catRes.status, 201);
    const catJson = (await catRes.json()) as { data: { id: string } };
    const categoryId = catJson.data.id;

    // 2. Instructor A uploads a local dev video asset
    const intentRes = await fetch(`${baseUrl}/api/v1/videos/upload-intent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${instructorAToken}`,
      },
      body: JSON.stringify({
        fileName: 'intro.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 1024,
        durationSec: 120,
      }),
    });
    assert.equal(intentRes.status, 201);
    const intentJson = (await intentRes.json()) as {
      data: { asset: { id: string }; uploadUrl: string };
    };
    const videoAssetId = intentJson.data.asset.id;

    const putRes = await fetch(`${baseUrl}${intentJson.data.uploadUrl}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'video/mp4' },
      body: Buffer.from('mock-video-bytes-for-stm32-lesson'),
    });
    assert.equal(putRes.status, 200);

    // 3. Instructor B cannot attach Instructor A's video asset as promoVideoAssetId (ABAC 403)
    const crossAttachRes = await fetch(`${baseUrl}/api/v1/courses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${instructorBToken}`,
      },
      body: JSON.stringify({
        title: 'Unauthorized Promo Course',
        slug: 'unauthorized-promo-course',
        subtitle: 'Should fail ABAC',
        description: 'Attempting to attach another instructors video asset.',
        categoryId,
        domain: 'embedded',
        promoVideoAssetId: videoAssetId,
        pricingType: 'free',
        price: 0,
      }),
    });
    assert.equal(crossAttachRes.status, 403);

    // 4. Instructor A creates a free course + published section + unpublished draft section
    const courseRes = await fetch(`${baseUrl}/api/v1/courses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${instructorAToken}`,
      },
      body: JSON.stringify({
        title: 'STM32 Bare-Metal Foundations',
        slug: 'stm32-bare-metal-foundations',
        subtitle: 'Register-level firmware development',
        description: 'Complete hands-on course for STM32 Cortex-M microcontrollers.',
        categoryId,
        domain: 'embedded',
        level: 'beginner',
        language: 'en',
        promoVideoAssetId: videoAssetId,
        pricingType: 'free',
        price: 0,
      }),
    });
    assert.equal(courseRes.status, 201);
    const courseId = ((await courseRes.json()) as { data: { id: string } }).data
      .id;

    // Instructor B cannot mutate Instructor A's course (403)
    const crossEditRes = await fetch(`${baseUrl}/api/v1/courses/${courseId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${instructorBToken}`,
      },
      body: JSON.stringify({ title: 'Hijacked Title' }),
    });
    assert.equal(crossEditRes.status, 403);

    const pubSecRes = await fetch(
      `${baseUrl}/api/v1/courses/${courseId}/sections`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${instructorAToken}`,
        },
        body: JSON.stringify({ title: 'Week 1: Registers', isPublished: true }),
      }
    );
    assert.equal(pubSecRes.status, 201);
    const pubSectionId = (
      (await pubSecRes.json()) as { data: { id: string } }
    ).data.id;

    const draftSecRes = await fetch(
      `${baseUrl}/api/v1/courses/${courseId}/sections`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${instructorAToken}`,
        },
        body: JSON.stringify({ title: 'Draft Future Bonus', isPublished: false }),
      }
    );
    assert.equal(draftSecRes.status, 201);
    const draftSectionId = (
      (await draftSecRes.json()) as { data: { id: string } }
    ).data.id;

    // Create 1 free preview video lesson, 1 locked video lesson, 1 draft-section lesson
    const previewRes = await fetch(
      `${baseUrl}/api/v1/sections/${pubSectionId}/lessons`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${instructorAToken}`,
        },
        body: JSON.stringify({
          title: 'Free Preview Intro',
          slug: 'free-preview-intro',
          type: 'video',
          isFreePreview: true,
          videoAssetId,
          durationSec: 120,
        }),
      }
    );
    assert.equal(previewRes.status, 201);
    const previewLessonId = (
      (await previewRes.json()) as { data: { id: string } }
    ).data.id;

    const lockedRes = await fetch(
      `${baseUrl}/api/v1/sections/${pubSectionId}/lessons`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${instructorAToken}`,
        },
        body: JSON.stringify({
          title: 'GPIO Output Registers',
          slug: 'gpio-output-registers',
          type: 'video',
          isFreePreview: false,
          videoAssetId,
          durationSec: 300,
        }),
      }
    );
    assert.equal(lockedRes.status, 201);
    const lockedLessonId = (
      (await lockedRes.json()) as { data: { id: string } }
    ).data.id;

    const draftLessonRes = await fetch(
      `${baseUrl}/api/v1/sections/${draftSectionId}/lessons`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${instructorAToken}`,
        },
        body: JSON.stringify({
          title: 'Unpublished Draft Lesson',
          slug: 'unpublished-draft-lesson',
          type: 'article',
          isFreePreview: true,
          articleContent: 'Draft notes',
        }),
      }
    );
    assert.equal(draftLessonRes.status, 201);
    const draftLessonId = (
      (await draftLessonRes.json()) as { data: { id: string } }
    ).data.id;

    // 5. Submit for review & Admin publishes course
    const submitRes = await fetch(
      `${baseUrl}/api/v1/courses/${courseId}/submit-review`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${instructorAToken}` },
      }
    );
    assert.equal(submitRes.status, 200);

    const publishRes = await fetch(
      `${baseUrl}/api/v1/courses/${courseId}/status`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ status: 'published' }),
      }
    );
    assert.equal(publishRes.status, 200);

    // 6. Guest can play free preview, blocked from locked lesson (403 NOT_ENROLLED), and hidden from draft section (404)
    const guestPreviewPlay = await fetch(
      `${baseUrl}/api/v1/lessons/${previewLessonId}/playback`
    );
    assert.equal(guestPreviewPlay.status, 200);

    const guestLockedPlay = await fetch(
      `${baseUrl}/api/v1/lessons/${lockedLessonId}/playback`
    );
    assert.equal(guestLockedPlay.status, 403);
    const guestLockedJson = (await guestLockedPlay.json()) as {
      error: { code: string };
    };
    assert.equal(guestLockedJson.error.code, API_ERROR_CODES.NOT_ENROLLED);

    const guestDraftLesson = await fetch(
      `${baseUrl}/api/v1/lessons/${draftLessonId}`
    );
    assert.equal(guestDraftLesson.status, 404);

    // 7. Student enrolls in free course; second enroll returns 409 ALREADY_ENROLLED
    const enrollRes = await fetch(
      `${baseUrl}/api/v1/courses/${courseId}/enroll`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${studentToken}` },
      }
    );
    assert.equal(enrollRes.status, 201);

    const dupEnrollRes = await fetch(
      `${baseUrl}/api/v1/courses/${courseId}/enroll`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${studentToken}` },
      }
    );
    assert.equal(dupEnrollRes.status, 409);
    const dupJson = (await dupEnrollRes.json()) as { error: { code: string } };
    assert.equal(dupJson.error.code, API_ERROR_CODES.ALREADY_ENROLLED);

    // 8. Enrolled student can now get signed playback URL for locked lesson
    const studentPlayRes = await fetch(
      `${baseUrl}/api/v1/lessons/${lockedLessonId}/playback`,
      {
        headers: { Authorization: `Bearer ${studentToken}` },
      }
    );
    assert.equal(studentPlayRes.status, 200);

    // 9. Video lesson ignores markCompleted: true when watchedPct < minVideoWatchPct (85%)
    const cheatRes = await fetch(
      `${baseUrl}/api/v1/progress/lessons/${lockedLessonId}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentToken}`,
        },
        body: JSON.stringify({
          lastPositionSec: 10,
          watchedPct: 10,
          markCompleted: true,
        }),
      }
    );
    assert.equal(cheatRes.status, 200);
    const cheatJson = (await cheatRes.json()) as {
      data: {
        lessonProgress: { status: string };
        courseProgressPct: number;
      };
    };
    assert.equal(cheatJson.data.lessonProgress.status, 'in_progress');
    assert.equal(cheatJson.data.courseProgressPct, 0);

    // 10. Watching >= 85% completes both published required lessons -> 100% (draft section lesson excluded!)
    const prog1 = await fetch(
      `${baseUrl}/api/v1/progress/lessons/${previewLessonId}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentToken}`,
        },
        body: JSON.stringify({ lastPositionSec: 110, watchedPct: 90 }),
      }
    );
    assert.equal(prog1.status, 200);
    assert.equal(
      ((await prog1.json()) as { data: { courseProgressPct: number } }).data
        .courseProgressPct,
      50
    );

    const prog2 = await fetch(
      `${baseUrl}/api/v1/progress/lessons/${lockedLessonId}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentToken}`,
        },
        body: JSON.stringify({ lastPositionSec: 270, watchedPct: 90 }),
      }
    );
    assert.equal(prog2.status, 200);
    assert.equal(
      ((await prog2.json()) as { data: { courseProgressPct: number } }).data
        .courseProgressPct,
      100
    );
  });
});
