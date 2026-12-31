import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import {
  API_ERROR_CODES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
} from '@robotics-platform/shared';
import type { AuthContext } from '../src/authorization/index.js';
import { createErrorHandler } from '../src/middleware/error-handler.middleware.js';
import { CommunityService } from '../src/modules/community/community.service.js';
import { createStorageRouter } from '../src/modules/storage/storage.routes.js';
import { LocalStorageProvider } from '../src/providers/storage/local-storage.provider.js';
import { loadEnv } from '../src/config/env.js';
import { createLogger } from '../src/logger/logger.js';

const COURSE_ID = '507f1f77bcf86cd799439011';
const INSTRUCTOR_ID = '507f1f77bcf86cd799439012';
const ENROLLED_STUDENT_ID = '507f1f77bcf86cd799439013';
const OUTSIDER_STUDENT_ID = '507f1f77bcf86cd799439014';

function makeAuth(
  userId: string,
  role: 'student' | 'instructor' | 'admin'
): AuthContext {
  return {
    userId,
    roles: role === 'student' ? ['student', 'customer'] : [role],
    permissions: [...ROLE_PERMISSIONS[role]],
    tokenVersion: 0,
  };
}

describe('Course Community Backend Unit & Private Media Streaming', () => {
  let tmpRoot = '';
  let storageProvider: LocalStorageProvider;
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'rp-community-test-'));
    storageProvider = new LocalStorageProvider({
      rootDir: tmpRoot,
      signingSecret: 'unit-test-secret-0123456789abcdef',
    });

    const env = loadEnv();
    const logger = createLogger(env);
    const app = express();
    app.use(express.json());
    app.use(
      '/api/v1/storage',
      createStorageRouter({
        storageProvider,
        authenticate: (_req, _res, next) => next(),
      })
    );
    app.use(createErrorHandler(env, logger));

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr !== 'string') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it('blocks non-enrolled students with 403 NOT_ENROLLED and grants access to enrolled students and course instructor', async () => {
    const fakeCoursesService = {
      async getCourseAccessContext(id: string) {
        if (id !== COURSE_ID) return null;
        return { id: COURSE_ID, instructorId: INSTRUCTOR_ID, status: 'published' };
      },
    };
    const fakeEnrollmentsService = {
      async hasActiveEnrollment(userId: string, courseId: string) {
        return userId === ENROLLED_STUDENT_ID && courseId === COURSE_ID;
      },
    };
    const fakeAuditService = {
      async record() {},
    };

    const service = new CommunityService({
      coursesService: fakeCoursesService as never,
      enrollmentsService: fakeEnrollmentsService as never,
      storageProvider,
      auditService: fakeAuditService as never,
    });
    // Bypass Mongoose index init in unit test without live DB
    (service as unknown as { initPromise: Promise<void> }).initPromise =
      Promise.resolve();

    // Non-enrolled student is blocked with NOT_ENROLLED
    await assert.rejects(
      () =>
        service.requestMediaUploadUrl(
          makeAuth(OUTSIDER_STUDENT_ID, 'student'),
          COURSE_ID,
          {
            fileName: 'voice.webm',
            mimeType: 'audio/webm',
            sizeBytes: 2048,
          }
        ),
      (err: unknown) => {
        assert.equal((err as { statusCode?: number }).statusCode, 403);
        assert.equal(
          (err as { code?: string }).code,
          API_ERROR_CODES.NOT_ENROLLED
        );
        return true;
      }
    );

    // Enrolled student gets private signed upload intent scoped to course + user
    const uploadIntent = await service.requestMediaUploadUrl(
      makeAuth(ENROLLED_STUDENT_ID, 'student'),
      COURSE_ID,
      {
        fileName: 'My Voice Note.webm',
        mimeType: 'audio/webm',
        sizeBytes: 4096,
      }
    );
    assert.equal(uploadIntent.kind, 'audio');
    assert.equal(uploadIntent.method, 'PUT');
    assert.ok(
      uploadIntent.storageKey.startsWith(
        `community/courses/${COURSE_ID}/${ENROLLED_STUDENT_ID}/`
      )
    );
    assert.ok(uploadIntent.storageKey.endsWith('.webm'));

    // Anti-IDOR: enrolled student cannot attach another user's storageKey
    await assert.rejects(
      () =>
        service.createMessage(
          makeAuth(ENROLLED_STUDENT_ID, 'student'),
          COURSE_ID,
          {
            text: 'hijack attempt',
            attachments: [
              {
                kind: 'audio',
                storageKey: `community/courses/${COURSE_ID}/${INSTRUCTOR_ID}/stolen.webm`,
                fileName: 'stolen.webm',
                mimeType: 'audio/webm',
                sizeBytes: 1024,
              },
            ],
          }
        ),
      (err: unknown) => {
        assert.equal((err as { statusCode?: number }).statusCode, 403);
        return true;
      }
    );

    // Course instructor can also request upload URL without an enrollment record
    const instructorIntent = await service.requestMediaUploadUrl(
      makeAuth(INSTRUCTOR_ID, 'instructor'),
      COURSE_ID,
      {
        fileName: 'demo-clip.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 1024 * 1024,
      }
    );
    assert.equal(instructorIntent.kind, 'video');
    assert.ok(
      instructorIntent.storageKey.startsWith(
        `community/courses/${COURSE_ID}/${INSTRUCTOR_ID}/`
      )
    );
  });

  it('validates audio/video magic bytes on upload and streams private inline media with HTTP 206 Range support', async () => {
    const webmKey = `community/courses/${COURSE_ID}/${ENROLLED_STUDENT_ID}/sample-voice.webm`;
    const signedUpload = await storageProvider.createSignedUploadUrl({
      storageKey: webmKey,
      mimeType: 'audio/webm',
      sizeBytes: 1024,
      visibility: 'private',
    });

    // Reject spoofed binary payload that does NOT start with WebM EBML header
    const spoofedRes = await fetch(`${baseUrl}${signedUpload.uploadUrl}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'audio/webm' },
      body: Buffer.from('not-a-real-webm-file'),
    });
    assert.equal(spoofedRes.status, 400);
    const spoofedBody = (await spoofedRes.json()) as {
      error?: { code?: string };
    };
    assert.equal(spoofedBody.error?.code, API_ERROR_CODES.VALIDATION_ERROR);

    // Accept valid WebM EBML magic bytes
    const validWebmBytes = Buffer.concat([
      Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
      Buffer.from('0123456789abcdef'),
    ]);
    const okUpload = await fetch(`${baseUrl}${signedUpload.uploadUrl}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'audio/webm' },
      body: validWebmBytes,
    });
    assert.equal(okUpload.status, 200);

    // Signed inline download serves Content-Type + inline Content-Disposition (including Arabic UTF-8 filename) + strict RFC 9110 Range 206
    const signedInline = await storageProvider.createSignedDownloadUrl({
      storageKey: webmKey,
      fileName: 'تسجيل-صوتي-للدائرة.webm',
      inline: true,
      mimeType: 'audio/webm',
    });

    // Quantized inline URL stability across rapid polls
    const signedInlineSecond = await storageProvider.createSignedDownloadUrl({
      storageKey: webmKey,
      fileName: 'تسجيل-صوتي-للدائرة.webm',
      inline: true,
      mimeType: 'audio/webm',
    });
    assert.equal(signedInline.downloadUrl, signedInlineSecond.downloadUrl);

    const fullRes = await fetch(`${baseUrl}${signedInline.downloadUrl}`);
    assert.equal(fullRes.status, 200);
    assert.equal(fullRes.headers.get('content-type'), 'audio/webm');
    assert.equal(
      fullRes.headers.get('cross-origin-resource-policy'),
      'cross-origin'
    );
    const cd = fullRes.headers.get('content-disposition') ?? '';
    assert.match(cd, /^inline; filename="[a-zA-Z0-9._-]+"; filename\*=UTF-8''/);
    assert.equal(fullRes.headers.get('accept-ranges'), 'bytes');

    // Bounded range
    const rangeRes = await fetch(`${baseUrl}${signedInline.downloadUrl}`, {
      headers: { Range: 'bytes=0-3' },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(
      rangeRes.headers.get('content-range'),
      `bytes 0-3/${validWebmBytes.length}`
    );
    const partialBuf = Buffer.from(await rangeRes.arrayBuffer());
    assert.deepEqual(partialBuf, validWebmBytes.subarray(0, 4));

    // Suffix range (bytes=-4 -> last 4 bytes)
    const suffixRes = await fetch(`${baseUrl}${signedInline.downloadUrl}`, {
      headers: { Range: 'bytes=-4' },
    });
    assert.equal(suffixRes.status, 206);
    assert.equal(
      suffixRes.headers.get('content-range'),
      `bytes ${validWebmBytes.length - 4}-${validWebmBytes.length - 1}/${validWebmBytes.length}`
    );
    const suffixBuf = Buffer.from(await suffixRes.arrayBuffer());
    assert.deepEqual(suffixBuf, validWebmBytes.subarray(validWebmBytes.length - 4));

    // Malformed / negative range -> 416
    const malformedRangeRes = await fetch(`${baseUrl}${signedInline.downloadUrl}`, {
      headers: { Range: 'bytes=-10-20' },
    });
    assert.equal(malformedRangeRes.status, 416);

    // Multi-range -> falls back cleanly to 200 full stream per RFC 9110
    const multiRangeRes = await fetch(`${baseUrl}${signedInline.downloadUrl}`, {
      headers: { Range: 'bytes=0-2, 4-6' },
    });
    assert.equal(multiRangeRes.status, 200);
    const multiBuf = Buffer.from(await multiRangeRes.arrayBuffer());
    assert.deepEqual(multiBuf, validWebmBytes);
  });

  it('rejects crafted storage keys, mismatched MIME extensions, and un-uploaded files before DB insert', async () => {
    const service = new CommunityService({
      coursesService: {
        async getCourseAccessContext() {
          return {
            id: COURSE_ID,
            instructorId: INSTRUCTOR_ID,
            status: 'published',
          };
        },
      } as never,
      enrollmentsService: {
        async hasActiveEnrollment() {
          return true;
        },
      } as never,
      storageProvider,
      auditService: { async record() {} } as never,
    });
    (service as unknown as { initPromise: Promise<void> }).initPromise =
      Promise.resolve();

    // Extension mismatch (.png declared as audio/webm)
    await assert.rejects(
      () =>
        service.createMessage(
          makeAuth(ENROLLED_STUDENT_ID, 'student'),
          COURSE_ID,
          {
            text: '',
            attachments: [
              {
                kind: 'audio',
                storageKey: `community/courses/${COURSE_ID}/${ENROLLED_STUDENT_ID}/spoof.png`,
                fileName: 'spoof.webm',
                mimeType: 'audio/webm',
                sizeBytes: 512,
              },
            ],
          }
        ),
      (err: unknown) => {
        assert.equal((err as { statusCode?: number }).statusCode, 400);
        return true;
      }
    );

    // File never uploaded to storage
    await assert.rejects(
      () =>
        service.createMessage(
          makeAuth(ENROLLED_STUDENT_ID, 'student'),
          COURSE_ID,
          {
            text: '',
            attachments: [
              {
                kind: 'audio',
                storageKey: `community/courses/${COURSE_ID}/${ENROLLED_STUDENT_ID}/ghost-file.webm`,
                fileName: 'ghost.webm',
                mimeType: 'audio/webm',
                sizeBytes: 512,
              },
            ],
          }
        ),
      (err: unknown) => {
        assert.equal((err as { statusCode?: number }).statusCode, 400);
        return true;
      }
    );
  });

  it('grants admin with COURSES_UPDATE_ANY community access cleanly', async () => {
    const adminAuth: AuthContext = {
      userId: '507f1f77bcf86cd799439099',
      roles: ['admin'],
      permissions: [PERMISSIONS.COURSES_UPDATE_ANY],
      tokenVersion: 0,
    };
    const service = new CommunityService({
      coursesService: {
        async getCourseAccessContext() {
          return {
            id: COURSE_ID,
            instructorId: INSTRUCTOR_ID,
            status: 'draft',
          };
        },
      } as never,
      enrollmentsService: {
        async hasActiveEnrollment() {
          return false;
        },
      } as never,
      storageProvider,
      auditService: { async record() {} } as never,
    });
    (service as unknown as { initPromise: Promise<void> }).initPromise =
      Promise.resolve();

    const intent = await service.requestMediaUploadUrl(adminAuth, COURSE_ID, {
      fileName: 'wiring.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 1024,
    });
    assert.equal(intent.kind, 'image');
  });
});
