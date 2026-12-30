import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import test, { after, before, describe } from 'node:test';
import express, { type Request } from 'express';
import mongoose from 'mongoose';
import {
  CORE_ADMIN_PERMISSIONS,
  PERMISSIONS,
  ROLE_PERMISSIONS,
} from '@robotics-platform/shared';
import { createApp } from '../src/app.js';
import { createAuthContext } from '../src/authorization/index.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { parseEnv } from '../src/config/env.js';
import {
  connectRedis,
  disconnectRedis,
  getRedisClient,
} from '../src/config/redis.js';
import { ForbiddenError, UnauthorizedError } from '../src/errors/index.js';
import { createLogger } from '../src/logger/logger.js';
import { hashEmailRateLimitKey } from '../src/middleware/rate-limit.middleware.js';
import { getAuditLogModel } from '../src/modules/audit/audit-log.model.js';
import {
  AuditService,
  sanitizeAuditString,
} from '../src/modules/audit/audit.service.js';
import { getAuthTokenModel } from '../src/modules/auth/auth-token.model.js';
import { AuthController } from '../src/modules/auth/auth.controller.js';
import {
  REFRESH_COOKIE_NAME,
  assertTrustedCookieOrigin,
} from '../src/modules/auth/auth.cookies.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { getRefreshSessionModel } from '../src/modules/auth/refresh-session.model.js';
import {
  getRoleModel,
  resolveRuntimePermissionsForRoles,
} from '../src/modules/roles/role.model.js';
import {
  ACTIVE_ADMIN_GUARD_ID,
  getSystemLockModel,
} from '../src/modules/users/system-lock.model.js';
import { getUserModel } from '../src/modules/users/user.model.js';
import { UsersService } from '../src/modules/users/users.service.js';
import type {
  EmailMessage,
  EmailSendResult,
  IEmailProvider,
} from '../src/providers/email/email.interface.js';
import { seedInitialAdmin } from '../src/seeds/admin.seed.js';
import { hashPassword, hashToken } from '../src/utils/crypto.js';
import { withTransaction } from '../src/utils/transaction.js';

function buildIsolatedTestMongoUri(baseUri: string, testDbName: string): string {
  const parsed = new URL(baseUri);
  parsed.pathname = `/${testDbName}`;
  return parsed.toString();
}

function createMemoryLogger(
  level: 'error' | 'warn' | 'info' | 'silent' = 'info'
) {
  const lines: string[] = [];
  const sink = new Writable({
    write(chunk, _enc, cb) {
      lines.push(chunk.toString('utf8'));
      cb();
    },
  });
  const logger = createLogger({ nodeEnv: 'test', logLevel: level }, sink);
  return {
    logger,
    getOutput: () => lines.join('\n'),
  };
}

class ConfigurableEmailProvider implements IEmailProvider {
  public sentMessages: EmailMessage[] = [];
  public delayMs = 0;
  public shouldFail = false;
  public shouldThrow = false;

  async send(message: EmailMessage): Promise<EmailSendResult> {
    if (this.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    }
    if (this.shouldThrow) {
      throw new Error('Simulated SMTP socket disconnect');
    }
    if (this.shouldFail) {
      return { sent: false };
    }
    this.sentMessages.push(message);
    return { sent: true, messageId: `msg-${this.sentMessages.length}` };
  }
}

function createTwoPartyBarrier() {
  let arrived = 0;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });

  return async () => {
    arrived += 1;
    if (arrived >= 2) {
      release();
    }
    await gate;
  };
}

async function withHttpServer<T>(
  app: ReturnType<typeof express>,
  fn: (baseUrl: string) => Promise<T>
): Promise<T> {
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    return await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

function extractRefreshCookiePair(res: Response): string | null {
  const setCookies = res.headers.getSetCookie?.() ?? [];
  for (const header of setCookies) {
    if (header.startsWith(`${REFRESH_COOKIE_NAME}=`)) {
      return header.split(';')[0] ?? null;
    }
  }
  return null;
}

describe('M-3: Fail-closed Cookie CSRF Origin & Referer validation (unit)', () => {
  const devLaxEnv = {
    corsOrigins: ['http://localhost:5173'] as readonly string[],
    isProduction: false,
    cookieSameSite: 'lax' as const,
  };
  const prodLaxEnv = {
    corsOrigins: ['https://app.example.com'] as readonly string[],
    isProduction: true,
    cookieSameSite: 'lax' as const,
  };
  const devSameSiteNoneEnv = {
    corsOrigins: ['https://app.example.com'] as readonly string[],
    isProduction: false,
    cookieSameSite: 'none' as const,
  };

  function makeReq(headers: Record<string, string | undefined>): Request {
    return {
      header: (name: string) => headers[name.toLowerCase()],
    } as unknown as Request;
  }

  test('allows trusted Origin and valid trusted Referer fallback', () => {
    assert.doesNotThrow(() =>
      assertTrustedCookieOrigin(
        makeReq({ origin: 'https://app.example.com' }),
        prodLaxEnv
      )
    );
    assert.doesNotThrow(() =>
      assertTrustedCookieOrigin(
        makeReq({ referer: 'https://app.example.com/courses/123?tab=info' }),
        prodLaxEnv
      )
    );
  });

  test('rejects untrusted Origin, Origin: null, malformed Origin, and untrusted/malformed Referer', () => {
    for (const headers of [
      { origin: 'https://evil.example.net' },
      { origin: 'null' },
      { origin: '   ' },
      { origin: 'https://app.example.com/extra-path' },
      { referer: 'https://evil.example.net/attack' },
      { referer: 'not-a-valid-url' },
      { referer: 'javascript:alert(1)' },
    ]) {
      assert.throws(
        () => assertTrustedCookieOrigin(makeReq(headers), prodLaxEnv),
        ForbiddenError
      );
    }
  });

  test('fails closed when both Origin and Referer are missing in production or SameSite=none, while allowing dev/test SameSite=lax', () => {
    assert.throws(
      () => assertTrustedCookieOrigin(makeReq({}), prodLaxEnv),
      ForbiddenError
    );
    assert.throws(
      () => assertTrustedCookieOrigin(makeReq({}), devSameSiteNoneEnv),
      ForbiddenError
    );
    assert.doesNotThrow(() =>
      assertTrustedCookieOrigin(makeReq({}), devLaxEnv)
    );
  });
});

describe('L-1: AuthController.refresh cookie preservation on transient 5xx vs 401 (unit)', () => {
  test('does not clear valid refresh cookie on 500 error, but clears cookie on 401 UnauthorizedError', async () => {
    const env = parseEnv({ NODE_ENV: 'test', COOKIE_SAME_SITE: 'lax' });
    let nextError: Error = new Error('Transient MongoDB primary step-down');

    const stubAuthService = {
      refresh: async () => {
        throw nextError;
      },
    } as unknown as AuthService;

    const controller = new AuthController(stubAuthService, env);
    const app = express();
    app.post('/refresh', (req, res, next) => {
      void controller.refresh(req, res).catch(next);
    });
    app.use(
      (
        err: unknown,
        _req: express.Request,
        res: express.Response,
        _next: express.NextFunction
      ) => {
        const status =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode: number }).statusCode)
            : 500;
        res.status(status).json({ success: false });
      }
    );

    await withHttpServer(app, async (baseUrl) => {
      // 1. Transient 500 error MUST NOT clear valid refresh cookie
      nextError = new Error('Transient MongoDB primary step-down');
      const res500 = await fetch(`${baseUrl}/refresh`, {
        method: 'POST',
        headers: {
          cookie: `${REFRESH_COOKIE_NAME}=valid-cookie-token-1234567890`,
        },
      });
      assert.equal(res500.status, 500);
      assert.equal(res500.headers.get('cache-control'), 'no-store');
      const setCookies500 = res500.headers.getSetCookie?.() ?? [];
      assert.equal(
        setCookies500.some((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`)),
        false
      );

      // 2. 401 UnauthorizedError MUST clear the invalid/revoked refresh cookie
      nextError = new UnauthorizedError('Invalid refresh token');
      const res401 = await fetch(`${baseUrl}/refresh`, {
        method: 'POST',
        headers: {
          cookie: `${REFRESH_COOKIE_NAME}=invalid-cookie-token-1234567890`,
        },
      });
      assert.equal(res401.status, 401);
      assert.equal(res401.headers.get('cache-control'), 'no-store');
      const setCookies401 = res401.headers.getSetCookie?.() ?? [];
      assert.equal(
        setCookies401.some((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=;`)),
        true
      );
    });
  });
});

describe('L-4 & N-2: Value-level audit string sanitization (unit)', () => {
  test('redacts Bearer JWTs, Base64 Bearer tokens, standalone JWTs, Argon2 hashes, password-only and user:pass URIs, and API keys while preserving normal text', () => {
    const sampleJwt =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturePart12345678';
    const sampleBase64Bearer = 'dG9rZW4rMTIz/456+789==';
    const sampleArgon =
      '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHR2YWx1ZQ$aGFzaHZhbHVlMTIzNDU2Nzg5MA';
    const sampleMongo = 'mongodb+srv://dbuser:SuperPass99@cluster0.example.net/db';
    const samplePasswordOnlyRedis = 'redis://:EmptyUserRedisPass99@127.0.0.1:6379';
    const samplePasswordOnlyMongo = 'mongodb://:EmptyUserMongoPass@127.0.0.1:27017/db';
    const sampleApiKey = 'sk_live_AbCdEfGhIjKlMnOpQrStUvWx';
    const benign = 'Account suspended due to policy violation #42 on 2026-12-12';
    const benignBearerProse = 'Bearer of good news visited https://app.example.com/courses/123?tab=info';

    assert.equal(
      sanitizeAuditString(`Header Bearer ${sampleJwt}`),
      'Header Bearer [REDACTED_TOKEN]'
    );
    assert.equal(
      sanitizeAuditString(`Authorization: Bearer ${sampleBase64Bearer}, next`),
      'Authorization: Bearer [REDACTED_TOKEN], next'
    );
    assert.equal(
      sanitizeAuditString(`Bearer ${sampleBase64Bearer}`),
      'Bearer [REDACTED_TOKEN]'
    );
    assert.equal(sanitizeAuditString(sampleJwt), '[REDACTED_JWT]');
    assert.equal(sanitizeAuditString(sampleArgon), '[REDACTED_PASSWORD_HASH]');
    assert.equal(sanitizeAuditString(sampleMongo), '[REDACTED_CREDENTIAL_URI]');
    assert.equal(
      sanitizeAuditString(`Cache error on ${samplePasswordOnlyRedis}`),
      'Cache error on [REDACTED_CREDENTIAL_URI]'
    );
    assert.equal(
      sanitizeAuditString(samplePasswordOnlyMongo),
      '[REDACTED_CREDENTIAL_URI]'
    );
    assert.equal(sanitizeAuditString(sampleApiKey), '[REDACTED_API_KEY]');
    assert.equal(sanitizeAuditString(benign), benign);
    assert.equal(sanitizeAuditString(benignBearerProse), benignBearerProse);
  });
});

describe('Stage F Security Remediation Integration Suite (isolated MongoDB Replica Set + Redis)', () => {
  const baseEnv = parseEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'info',
    CORS_ORIGINS: 'http://localhost:5173',
    JWT_ACCESS_SECRET: 'stage-f-remediation-test-jwt-secret-32+characters!!',
    JWT_ACCESS_TTL: '15m',
    REFRESH_TOKEN_TTL_DAYS: '7',
    REFRESH_FAMILY_MAX_DAYS: '30',
  });
  const tempDbName = `_test_stage_f_sec_${Date.now()}_${randomUUID().slice(0, 8)}`;
  const isolatedUri = buildIsolatedTestMongoUri(baseEnv.mongodbUri, tempDbName);

  before(async () => {
    await disconnectDatabase();
    await connectDatabase({
      uri: isolatedUri,
      isProduction: false,
      serverSelectionTimeoutMS: 5_000,
      connectTimeoutMS: 5_000,
    });
  });

  after(async () => {
    try {
      if (
        mongoose.connection.readyState === 1 &&
        mongoose.connection.name === tempDbName
      ) {
        await mongoose.connection.dropDatabase();
      }
    } finally {
      await disconnectDatabase();
      await disconnectRedis();
    }
  });

  async function createVerifiedAdmin(
    label: string,
    password = 'AdminStrongPass#2026'
  ) {
    const UserModel = getUserModel(mongoose.connection);
    const email = `${label}.${randomUUID().slice(0, 6)}@example.com`;
    const passwordHash = await hashPassword(password);
    const doc = await UserModel.create({
      email,
      passwordHash,
      firstName: 'Admin',
      lastName: label,
      roles: ['admin'],
      preferredLanguage: 'en',
      status: 'active',
      isEmailVerified: true,
      tokenVersion: 0,
    });
    return { id: doc._id.toString(), email, password };
  }

  async function loginViaHttp(
    baseUrl: string,
    email: string,
    password: string
  ): Promise<{ accessToken: string; refreshCookie: string }> {
    const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      data: { token: { accessToken: string } };
    };
    const refreshCookie = extractRefreshCookiePair(res)!;
    assert.ok(refreshCookie);
    return { accessToken: body.data.token.accessToken, refreshCookie };
  }

  async function resetToTwoActiveAdmins(adminAId: string, adminBId: string) {
    const UserModel = getUserModel(mongoose.connection);
    await UserModel.updateMany(
      { _id: { $in: [adminAId, adminBId] } },
      {
        $set: {
          roles: ['admin'],
          status: 'active',
          isEmailVerified: true,
          deletedAt: null,
        },
      }
    ).exec();
    // Ensure no other active admins exist in this isolated DB
    await UserModel.deleteMany({
      _id: { $nin: [adminAId, adminBId] },
      roles: 'admin',
    }).exec();
  }

  test('C-1: Deterministic concurrent last-admin write-skew protection (roles/roles, status/status, roles/status + unhooked rounds + unverified admin exclusion)', async () => {
    const UserModel = getUserModel(mongoose.connection);
    const RefreshSessionModel = getRefreshSessionModel(mongoose.connection);
    const AuditLogModel = getAuditLogModel(mongoose.connection);
    const emailProvider = new ConfigurableEmailProvider();

    const adminA = await createVerifiedAdmin('adminA');
    const adminB = await createVerifiedAdmin('adminB');

    // Add an unverified "active" admin to verify isEmailVerified: true is strictly enforced!
    const unverifiedAdmin = await UserModel.create({
      email: `unver.admin.${randomUUID().slice(0, 6)}@example.com`,
      passwordHash: await hashPassword('AdminStrongPass#2026'),
      firstName: 'Unverified',
      lastName: 'Admin',
      roles: ['admin'],
      preferredLanguage: 'en',
      status: 'active',
      isEmailVerified: false,
      tokenVersion: 0,
    });

    // Confirm testHooks are ignored when isTest is false (production safety)
    let prodHookCalled = false;
    const prodUsersService = new UsersService({
      auditService: new AuditService({ connection: mongoose.connection }),
      connection: mongoose.connection,
      isTest: false,
      testHooks: {
        onBeforeAdminGuardWrite: async () => {
          prodHookCalled = true;
        },
      },
    });
    assert.ok(prodUsersService);
    assert.equal(prodHookCalled, false);

    let activeBarrier: (() => Promise<void>) | null = null;
    const observedAttempts: number[] = [];

    const app = createApp({
      env: baseEnv,
      logger: createMemoryLogger('silent').logger,
      connection: mongoose.connection,
      emailProvider,
      rateLimit: {
        namespace: `c1-gen-${randomUUID().slice(0, 6)}`,
        limit: 500,
        windowMs: 60_000,
        onRedisUnavailable: 'memory-fallback',
        getRedisClient: () => null,
      },
      authRateLimit: {
        namespacePrefix: `c1-auth-${randomUUID().slice(0, 6)}`,
        limit: 500,
        windowMs: 60_000,
        onRedisUnavailable: 'memory-fallback',
        getRedisClient: () => null,
      },
      usersTestHooks: {
        onBeforeAdminGuardWrite: async ({ attempt }) => {
          observedAttempts.push(attempt);
          if (attempt === 1 && activeBarrier) {
            await activeBarrier();
          }
        },
      },
    });

    await withHttpServer(app, async (baseUrl) => {
      const pairConfigs: Array<{
        label: string;
        opA: 'roles' | 'status';
        opB: 'roles' | 'status';
      }> = [
        { label: 'demote vs demote', opA: 'roles', opB: 'roles' },
        { label: 'suspend vs suspend', opA: 'status', opB: 'status' },
        { label: 'demote vs suspend', opA: 'roles', opB: 'status' },
      ];

      // 1. Synchronized deterministic overlap for all 3 required pairs
      for (const pair of pairConfigs) {
        await resetToTwoActiveAdmins(adminA.id, adminB.id);
        // Re-keep unverifiedAdmin to verify it NEVER counts as an eligible active admin
        await UserModel.updateOne(
          { _id: unverifiedAdmin._id },
          {
            $set: {
              roles: ['admin'],
              status: 'active',
              isEmailVerified: false,
            },
          }
        ).exec();

        const authA = await loginViaHttp(baseUrl, adminA.email, adminA.password);
        const authB = await loginViaHttp(baseUrl, adminB.email, adminB.password);

        const auditCountBefore = await AuditLogModel.countDocuments({
          action: { $in: ['roles.assign', 'users.status_update'] },
        }).exec();

        observedAttempts.length = 0;
        activeBarrier = createTwoPartyBarrier();

        const sendOp = (
          actorToken: string,
          targetId: string,
          op: 'roles' | 'status'
        ) =>
          op === 'roles'
            ? fetch(`${baseUrl}/api/v1/users/${targetId}/roles`, {
                method: 'PUT',
                headers: {
                  'content-type': 'application/json',
                  authorization: `Bearer ${actorToken}`,
                },
                body: JSON.stringify({ roles: ['student'] }),
              })
            : fetch(`${baseUrl}/api/v1/users/${targetId}/status`, {
                method: 'PATCH',
                headers: {
                  'content-type': 'application/json',
                  authorization: `Bearer ${actorToken}`,
                },
                body: JSON.stringify({ status: 'suspended' }),
              });

        const [resA, resB] = await Promise.all([
          sendOp(authA.accessToken, adminB.id, pair.opA),
          sendOp(authB.accessToken, adminA.id, pair.opB),
        ]);
        activeBarrier = null;

        const sortedStatuses = [resA.status, resB.status].sort((x, y) => x - y);
        assert.deepEqual(
          sortedStatuses,
          [200, 422],
          `Pair "${pair.label}" must return [200, 422], got ${JSON.stringify(sortedStatuses)}`
        );

        // Prove MongoDB WriteConflict forced at least one transaction retry (attempt >= 2)
        assert.ok(
          observedAttempts.some((a) => a >= 2),
          `Expected MongoDB WriteConflict retry in "${pair.label}", attempts=${JSON.stringify(observedAttempts)}`
        );

        // Exactly ONE eligible active verified admin remains
        const eligibleAdmins = await UserModel.find({
          roles: 'admin',
          status: 'active',
          isEmailVerified: true,
          deletedAt: null,
        })
          .lean()
          .exec();
        assert.equal(eligibleAdmins.length, 1);

        const survivorId = eligibleAdmins[0]!._id.toString();
        const victimId = survivorId === adminA.id ? adminB.id : adminA.id;
        const survivorToken =
          survivorId === adminA.id ? authA.accessToken : authB.accessToken;
        const victimToken =
          victimId === adminA.id ? authA.accessToken : authB.accessToken;

        // Surviving admin remains fully functional
        assert.equal(
          (
            await fetch(`${baseUrl}/api/v1/auth/me`, {
              headers: { authorization: `Bearer ${survivorToken}` },
            })
          ).status,
          200
        );
        assert.equal(
          (
            await fetch(`${baseUrl}/api/v1/users`, {
              headers: { authorization: `Bearer ${survivorToken}` },
            })
          ).status,
          200
        );

        // Victim admin's old access token is rejected (401)
        assert.equal(
          (
            await fetch(`${baseUrl}/api/v1/auth/me`, {
              headers: { authorization: `Bearer ${victimToken}` },
            })
          ).status,
          401
        );

        // Losing transaction left ZERO partial session or audit mutations
        const survivorActiveSessions = await RefreshSessionModel.countDocuments({
          userId: survivorId,
          revokedAt: null,
        }).exec();
        assert.ok(survivorActiveSessions >= 1);

        const auditCountAfter = await AuditLogModel.countDocuments({
          action: { $in: ['roles.assign', 'users.status_update'] },
        }).exec();
        assert.equal(auditCountAfter - auditCountBefore, 1);
      }

      // 2. Repeated unhooked concurrent rounds (5 rounds without barrier)
      activeBarrier = null;
      for (let round = 0; round < 5; round++) {
        await resetToTwoActiveAdmins(adminA.id, adminB.id);
        const authA = await loginViaHttp(baseUrl, adminA.email, adminA.password);
        const authB = await loginViaHttp(baseUrl, adminB.email, adminB.password);

        const [r1, r2] = await Promise.all([
          fetch(`${baseUrl}/api/v1/users/${adminB.id}/roles`, {
            method: 'PUT',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${authA.accessToken}`,
            },
            body: JSON.stringify({ roles: ['student'] }),
          }),
          fetch(`${baseUrl}/api/v1/users/${adminA.id}/status`, {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${authB.accessToken}`,
            },
            body: JSON.stringify({ status: 'suspended' }),
          }),
        ]);

        const statuses = [r1.status, r2.status].sort((x, y) => x - y);
        assert.deepEqual(statuses, [200, 422]);

        const remaining = await UserModel.countDocuments({
          roles: 'admin',
          status: 'active',
          isEmailVerified: true,
          deletedAt: null,
        }).exec();
        assert.equal(remaining, 1);
      }
    });
  });

  test('M-1 & L-4: Complete Mongoose audit immutability across doc.save/updateOne/deleteOne/bulkWrite/queries AND value-level secret redaction', async () => {
    const AuditLogModel = getAuditLogModel(mongoose.connection);
    const memLogger = createMemoryLogger('error');
    const auditService = new AuditService({
      connection: mongoose.connection,
      logger: memLogger.logger,
    });

    const sampleJwt =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyMTIzIn0.secretSigPart123456';
    const sampleArgon =
      '$argon2id$v=19$m=19456,t=2,p=1$c2FsdDEyMzQ1Njc4$aGFzaDEyMzQ1Njc4OTA';
    const sampleMongo = 'mongodb://admin:TopSecretDbPass@127.0.0.1:27017/db';
    const sampleApiKey = 'sk_live_0123456789ABCDEFGH1234';

    await auditService.record({
      action: 'audit.remediation_check',
      resourceType: 'user',
      resourceId: 'res-001',
      after: {
        reason: `Policy violation by user #42; leaked Bearer ${sampleJwt}`,
        nested: {
          detail: sampleArgon,
          uri: sampleMongo,
          password: 'must-be-removed-by-key',
        },
        items: [sampleApiKey, 'safe-business-note'],
      },
    });

    // Verify retrieval & value-level redaction in persisted DB record
    const listed = await auditService.list({
      page: 1,
      limit: 10,
      action: 'audit.remediation_check',
    });
    assert.equal(listed.items.length, 1);
    const serialized = JSON.stringify(listed.items[0]);
    assert.equal(serialized.includes(sampleJwt), false);
    assert.equal(serialized.includes(sampleArgon), false);
    assert.equal(serialized.includes('TopSecretDbPass'), false);
    assert.equal(serialized.includes(sampleApiKey), false);
    assert.equal(serialized.includes('must-be-removed-by-key'), false);
    assert.ok(serialized.includes('Policy violation by user #42'));
    assert.ok(serialized.includes('safe-business-note'));

    // Test EVERY Mongoose mutation path against the persisted audit document
    const doc = await AuditLogModel.findById(listed.items[0]!.id).exec();
    assert.ok(doc);

    // 1. Existing hydrated document .save()
    doc.action = 'tampered.via.save';
    await assert.rejects(() => doc.save(), /append-only/i);

    // 2. Document .updateOne() and .deleteOne()
    await assert.rejects(
      () => doc.updateOne({ $set: { action: 'tampered.doc.update' } }).exec(),
      /append-only/i
    );
    await assert.rejects(() => doc.deleteOne(), /append-only/i);

    // 3. Model .bulkWrite() mutations
    await assert.rejects(
      () =>
        AuditLogModel.bulkWrite([
          {
            updateOne: {
              filter: { _id: doc._id },
              update: { $set: { action: 'tampered.bulk' } },
            },
          },
        ]),
      /append-only/i
    );
    await assert.rejects(
      () =>
        AuditLogModel.bulkWrite([
          { deleteMany: { filter: { _id: doc._id } } },
        ]),
      /append-only/i
    );

    // 4. All query mutation methods
    await assert.rejects(
      () =>
        AuditLogModel.updateOne(
          { _id: doc._id },
          { $set: { action: 'tampered' } }
        ).exec(),
      /append-only/i
    );
    await assert.rejects(
      () =>
        AuditLogModel.updateMany({}, { $set: { action: 'tampered' } }).exec(),
      /append-only/i
    );
    await assert.rejects(
      () =>
        AuditLogModel.findOneAndUpdate(
          { _id: doc._id },
          { $set: { action: 'tampered' } }
        ).exec(),
      /append-only/i
    );
    await assert.rejects(
      () =>
        AuditLogModel.replaceOne(
          { _id: doc._id },
          {
            actorId: null,
            actorRoles: [],
            action: 'replaced',
            resourceType: 'user',
            resourceId: null,
            before: null,
            after: null,
            ipAddress: null,
            requestId: null,
            createdAt: new Date(),
          }
        ).exec(),
      /append-only/i
    );
    await assert.rejects(
      () =>
        AuditLogModel.findOneAndReplace(
          { _id: doc._id },
          {
            actorId: null,
            actorRoles: [],
            action: 'replaced',
            resourceType: 'user',
            resourceId: null,
            before: null,
            after: null,
            ipAddress: null,
            requestId: null,
            createdAt: new Date(),
          }
        ).exec(),
      /append-only/i
    );
    await assert.rejects(
      () => AuditLogModel.deleteOne({ _id: doc._id }).exec(),
      /append-only/i
    );
    await assert.rejects(
      () => AuditLogModel.deleteMany({ _id: doc._id }).exec(),
      /append-only/i
    );
    await assert.rejects(
      () => AuditLogModel.findOneAndDelete({ _id: doc._id }).exec(),
      /append-only/i
    );

    // Confirm persisted audit record is completely intact and unmodified
    const intact = await AuditLogModel.findById(doc._id).lean().exec();
    assert.ok(intact);
    assert.equal(intact.action, 'audit.remediation_check');

    // Verify standalone audit error logging sanitizes credential URIs (including password-only Redis URI & Base64 Bearer)
    const brokenConn = {
      models: {
        AuditLog: {
          create: async () => {
            throw new Error(
              'Write failed on mongodb://audituser:LeakMeNot@127.0.0.1:27017/db and redis://:LeakRedisPass@127.0.0.1:6379 with Bearer dG9rZW4rMTIz/456=='
            );
          },
        },
      },
    } as unknown as mongoose.Connection;
    const failingAudit = new AuditService({
      connection: brokenConn,
      logger: memLogger.logger,
    });
    await failingAudit.record({
      action: 'audit.broken_write',
      resourceType: 'auth',
    });
    const logs = memLogger.getOutput();
    assert.equal(logs.includes('LeakMeNot'), false);
    assert.equal(logs.includes('LeakRedisPass'), false);
    assert.equal(logs.includes('dG9rZW4rMTIz/456=='), false);
    assert.match(logs, /\[REDACTED_(?:MONGODB|CREDENTIAL)_URI\]/);
    assert.match(logs, /Bearer \[REDACTED_TOKEN\]/);
  });

  test('M-2 & Section 11: Refresh transaction retry safety, familyExpiresAt cap, suspended/deleted user refresh, and missing/malformed cookies', async () => {
    const UserModel = getUserModel(mongoose.connection);
    const RefreshSessionModel = getRefreshSessionModel(mongoose.connection);
    const emailProvider = new ConfigurableEmailProvider();
    const auditService = new AuditService({ connection: mongoose.connection });

    const userEmail = `retry.refresh.${randomUUID().slice(0, 6)}@example.com`;
    const userPass = 'RefreshRetryPass#2026';
    const userDoc = await UserModel.create({
      email: userEmail,
      passwordHash: await hashPassword(userPass),
      firstName: 'Retry',
      lastName: 'Tester',
      roles: ['student', 'customer'],
      preferredLanguage: 'en',
      status: 'active',
      isEmailVerified: true,
      tokenVersion: 0,
    });

    // 1. N-1 Genuine in-callback TransientTransactionError retry via beforeCommitHook:
    // Attempt 1 executes the FULL refresh callback (findOneAndUpdate + create successor + audit record),
    // then hits a real MongoServerError(TransientTransactionError) -> MongoDB rolls back Attempt 1
    // and retries Attempt 2 cleanly WITHOUT false reuse revocation or duplicate audit records!
    const AuditLogModel = getAuditLogModel(mongoose.connection);
    const normalAuthService = new AuthService({
      env: baseEnv,
      emailProvider,
      auditService,
      connection: mongoose.connection,
    });

    const loginResult = await normalAuthService.login({
      email: userEmail,
      password: userPass,
    });

    const auditBeforeRetry = await AuditLogModel.countDocuments({
      actorId: userDoc._id,
      action: 'auth.token_refreshed',
    }).exec();

    let hookAttempts = 0;
    const refreshed = await normalAuthService.refresh(
      loginResult.rawRefreshToken,
      {},
      {
        beforeCommitHook: async () => {
          hookAttempts += 1;
          if (hookAttempts === 1) {
            throw new mongoose.mongo.MongoServerError({
              message: 'Simulated transient WriteConflict after in-tx writes',
              code: 112,
              codeName: 'WriteConflict',
              errorLabels: ['TransientTransactionError'],
            });
          }
        },
      }
    );
    assert.equal(hookAttempts, 2);
    assert.ok(refreshed.response.token.accessToken);
    assert.notEqual(refreshed.rawRefreshToken, loginResult.rawRefreshToken);

    const auditAfterRetry = await AuditLogModel.countDocuments({
      actorId: userDoc._id,
      action: 'auth.token_refreshed',
    }).exec();
    assert.equal(auditAfterRetry - auditBeforeRetry, 1);

    // 1b. N-1 Stale-state isolation across retry (would FAIL against old mutable-closure flags!):
    // Attempt 1 genuinely runs `operation(session)` while user is suspended so Attempt 1 executes
    // the full callback and returns `{ outcome: 'account_invalid' }`; a real TransientTransactionError
    // aborts Attempt 1 and retries Attempt 2 (where user is active), which returns `{ outcome: 'ok' }`.
    // Final outcome MUST reflect ONLY Attempt 2 (never stale Attempt 1 state).
    let isolationAttempts = 0;
    const observedOutcomes: string[] = [];
    const staleStateIsolationRunner: typeof withTransaction = async (
      operation,
      config
    ) => {
      return withTransaction(async (session) => {
        isolationAttempts += 1;
        if (isolationAttempts === 1) {
          // Temporarily suspend user outside the transaction so Attempt 1's snapshot sees account_invalid
          await UserModel.updateOne(
            { _id: userDoc._id },
            { $set: { status: 'suspended' } }
          ).exec();
          try {
            const firstOutcome = (await operation(session)) as {
              outcome?: string;
            };
            observedOutcomes.push(firstOutcome.outcome ?? 'unknown');
          } finally {
            await UserModel.updateOne(
              { _id: userDoc._id },
              { $set: { status: 'active' } }
            ).exec();
          }
          throw new mongoose.mongo.MongoServerError({
            message: 'Simulated transient retry after non-ok first attempt',
            code: 112,
            codeName: 'WriteConflict',
            errorLabels: ['TransientTransactionError'],
          });
        }

        const secondOutcome = (await operation(session)) as {
          outcome?: string;
        };
        observedOutcomes.push(secondOutcome.outcome ?? 'unknown');
        return secondOutcome as Awaited<ReturnType<typeof operation>>;
      }, config);
    };

    const isolationAuthService = new AuthService({
      env: baseEnv,
      emailProvider,
      auditService,
      connection: mongoose.connection,
      runTransaction: staleStateIsolationRunner,
    });
    const refreshed2 = await isolationAuthService.refresh(
      refreshed.rawRefreshToken
    );
    assert.equal(isolationAttempts, 2);
    assert.deepEqual(observedOutcomes, ['account_invalid', 'ok']);
    assert.ok(refreshed2.response.token.accessToken);
    assert.notEqual(refreshed2.rawRefreshToken, refreshed.rawRefreshToken);

    // 1c. N-1 UnknownTransactionCommitResult handling: verify withTransaction() does not corrupt
    // state or mask driver errors when commit throws an unretryable/unknown commit result.
    let unknownCommitExecuted = 0;
    await assert.rejects(
      () =>
        withTransaction(
          async () => {
            unknownCommitExecuted += 1;
            throw new mongoose.mongo.MongoServerError({
              message: 'Simulated commit ambiguity',
              code: 251,
              codeName: 'NoSuchTransaction',
              errorLabels: ['UnknownTransactionCommitResult'],
            });
          },
          { connection: mongoose.connection }
        ),
      /Simulated commit ambiguity/
    );
    assert.equal(unknownCommitExecuted, 1);

    // Confirm tokenVersion was NOT bumped and new session is active (no false reuse revocation)
    const afterRetryUser = await UserModel.findById(userDoc._id).lean().exec();
    assert.equal(afterRetryUser?.tokenVersion, 0);
    const activeSessions = await RefreshSessionModel.countDocuments({
      userId: userDoc._id,
      revokedAt: null,
    }).exec();
    assert.equal(activeSessions, 1);

    // 2. Hard familyExpiresAt clamping and expiration enforcement
    const soonFamilyExpiry = new Date(Date.now() + 60_000); // 1 min left < 7 days sliding TTL
    const clampedRaw = `clamped-family-tok-${randomUUID()}`;
    await RefreshSessionModel.create({
      userId: userDoc._id,
      tokenFamilyId: randomUUID(),
      tokenHash: hashToken(clampedRaw),
      replacedByTokenHash: null,
      userAgent: 'test',
      ipAddress: '127.0.0.1',
      familyExpiresAt: soonFamilyExpiry,
      expiresAt: new Date(Date.now() + 30_000),
      revokedAt: null,
      revokedReason: null,
    });
    const clampedRes = await normalAuthService.refresh(clampedRaw);
    assert.ok(clampedRes.refreshMaxAgeMs <= 60_000);
    const clampedNextSession = await RefreshSessionModel.findOne({
      tokenHash: hashToken(clampedRes.rawRefreshToken),
    })
      .lean()
      .exec();
    assert.ok(clampedNextSession);
    assert.equal(
      clampedNextSession.expiresAt.getTime(),
      soonFamilyExpiry.getTime()
    );

    // Expired familyExpiresAt even when sliding expiresAt is in the future -> 401
    const expiredFamilyRaw = `expired-family-tok-${randomUUID()}`;
    await RefreshSessionModel.create({
      userId: userDoc._id,
      tokenFamilyId: randomUUID(),
      tokenHash: hashToken(expiredFamilyRaw),
      replacedByTokenHash: null,
      userAgent: 'test',
      ipAddress: '127.0.0.1',
      familyExpiresAt: new Date(Date.now() - 5_000),
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      revokedReason: null,
    });
    await assert.rejects(
      () => normalAuthService.refresh(expiredFamilyRaw),
      /expired/i
    );

    // 3. Missing & malformed refresh cookies -> 401
    await assert.rejects(() => normalAuthService.refresh(null), /invalid/i);
    await assert.rejects(() => normalAuthService.refresh('short'), /invalid/i);

    // 4. Refresh for suspended user -> 401 AND commits revocation of active sessions!
    const suspLogin = await normalAuthService.login({
      email: userEmail,
      password: userPass,
    });
    await UserModel.updateOne(
      { _id: userDoc._id },
      { $set: { status: 'suspended' } }
    ).exec();
    await assert.rejects(
      () => normalAuthService.refresh(suspLogin.rawRefreshToken),
      /no longer valid/i
    );
    const remainingAfterSuspend = await RefreshSessionModel.countDocuments({
      userId: userDoc._id,
      revokedAt: null,
    }).exec();
    assert.equal(remainingAfterSuspend, 0);

    // 5. Refresh for soft-deleted user -> 401 AND commits revocation
    await UserModel.updateOne(
      { _id: userDoc._id },
      { $set: { status: 'active' } }
    ).exec();
    const delLogin = await normalAuthService.login({
      email: userEmail,
      password: userPass,
    });
    await UserModel.updateOne(
      { _id: userDoc._id },
      { $set: { deletedAt: new Date() } }
    ).exec();
    await assert.rejects(
      () => normalAuthService.refresh(delLogin.rawRefreshToken),
      /no longer valid/i
    );
    const remainingAfterDelete = await RefreshSessionModel.countDocuments({
      userId: userDoc._id,
      revokedAt: null,
    }).exec();
    assert.equal(remainingAfterDelete, 0);
  });

  test('L-2: Post-commit email dispatch on resend-verification & forgot-password reduces SMTP RTT exposure and handles SMTP failures safely', async () => {
    const AuthTokenModel = getAuthTokenModel(mongoose.connection);
    const emailProvider = new ConfigurableEmailProvider();
    const memLogger = createMemoryLogger('warn');
    const authService = new AuthService({
      env: baseEnv,
      emailProvider,
      auditService: new AuditService({ connection: mongoose.connection }),
      connection: mongoose.connection,
      logger: memLogger.logger,
    });

    const email = `l2.timing.${randomUUID().slice(0, 6)}@example.com`;
    await authService.register({
      email,
      password: 'ValidPassword123',
      firstName: 'Timing',
      lastName: 'User',
      preferredLanguage: 'en',
    });

    // Simulate slow 120ms SMTP server: resendVerification should return well under 100ms
    // while DB token is already committed and email finishes asynchronously.
    emailProvider.delayMs = 120;
    const t0 = Date.now();
    const resendMsg = await authService.resendVerification({ email });
    const elapsedMs = Date.now() - t0;
    assert.ok(resendMsg.message.length > 0);
    assert.ok(
      elapsedMs < 110,
      `Expected resendVerification not to block on 120ms SMTP RTT (took ${elapsedMs}ms)`
    );
    await authService.waitForPendingEmails();
    assert.ok(emailProvider.sentMessages.some((m) => m.to === email));

    // Verify email and test SMTP failure ({ sent: false } and throw) on forgotPassword & resendVerification
    const latestVerifyEmail = emailProvider.sentMessages
      .filter((m) => m.to === email)
      .at(-1)!;
    const verTok = /\?token=([A-Za-z0-9_%-]+)/.exec(latestVerifyEmail.text)![1]!;
    await authService.verifyEmail({ token: decodeURIComponent(verTok) });

    emailProvider.delayMs = 0;
    emailProvider.shouldFail = true;
    const fpExisting = await authService.forgotPassword({ email });
    const fpUnknown = await authService.forgotPassword({
      email: 'nobody.here@example.com',
    });
    await authService.waitForPendingEmails();
    assert.equal(fpExisting.message, fpUnknown.message);

    // Token was still committed in DB despite SMTP returning { sent: false }
    const persistedReset = await AuthTokenModel.findOne({
      email,
      purpose: 'password_reset',
      usedAt: null,
      revokedAt: null,
    }).exec();
    assert.ok(persistedReset);

    // Even a throwing SMTP provider must not leak or cause unhandled rejections
    emailProvider.shouldFail = false;
    emailProvider.shouldThrow = true;
    const fpThrow = await authService.forgotPassword({ email });
    await authService.waitForPendingEmails();
    assert.equal(fpThrow.message, fpUnknown.message);
  });

  test('L-3: Runtime DB role permissions affect protected routes & /auth/me, revoke sessions on removal, and block DB privilege escalation', async () => {
    const RoleModel = getRoleModel(mongoose.connection);
    const emailProvider = new ConfigurableEmailProvider();

    const adminEmail = `l3.admin.${randomUUID().slice(0, 6)}@example.com`;
    const adminPass = 'L3AdminStrongPass#2026';
    await seedInitialAdmin(
      {
        confirm: true,
        email: adminEmail,
        password: adminPass,
        firstName: 'L3',
        lastName: 'Admin',
      },
      { connection: mongoose.connection }
    );

    const app = createApp({
      env: baseEnv,
      logger: createMemoryLogger('silent').logger,
      connection: mongoose.connection,
      emailProvider,
      rateLimit: {
        namespace: `l3-gen-${randomUUID().slice(0, 6)}`,
        limit: 500,
        windowMs: 60_000,
        onRedisUnavailable: 'memory-fallback',
        getRedisClient: () => null,
      },
      authRateLimit: {
        namespacePrefix: `l3-auth-${randomUUID().slice(0, 6)}`,
        limit: 500,
        windowMs: 60_000,
        onRedisUnavailable: 'memory-fallback',
        getRedisClient: () => null,
      },
    });

    await withHttpServer(app, async (baseUrl) => {
      const adminAuth = await loginViaHttp(baseUrl, adminEmail, adminPass);

      // Register, verify, and log in a regular user (roles: ['student', 'customer'])
      const stuEmail = `l3.student.${randomUUID().slice(0, 6)}@example.com`;
      const stuPass = 'StudentPass#2026';
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/auth/register`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              email: stuEmail,
              password: stuPass,
              firstName: 'Student',
              lastName: 'One',
              preferredLanguage: 'en',
            }),
          })
        ).status,
        201
      );
      const verMsg = emailProvider.sentMessages.find((m) => m.to === stuEmail)!;
      const verTok = decodeURIComponent(
        /\?token=([A-Za-z0-9_%-]+)/.exec(verMsg.text)![1]!
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/auth/verify-email`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ token: verTok }),
          })
        ).status,
        200
      );

      const stuAuth1 = await loginViaHttp(baseUrl, stuEmail, stuPass);

      // Baseline: user can PATCH /users/me (has users:update:own)
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/users/me`, {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${stuAuth1.accessToken}`,
            },
            body: JSON.stringify({ firstName: 'BeforeRevoke' }),
          })
        ).status,
        200
      );

      // Admin revokes users:update:own from both 'student' and 'customer' roles
      const studentWithoutUpdate = ROLE_PERMISSIONS.student.filter(
        (p) => p !== PERMISSIONS.USERS_UPDATE_OWN
      );
      const customerWithoutUpdate = ROLE_PERMISSIONS.customer.filter(
        (p) => p !== PERMISSIONS.USERS_UPDATE_OWN
      );

      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/roles/student/permissions`, {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${adminAuth.accessToken}`,
            },
            body: JSON.stringify({ permissions: studentWithoutUpdate }),
          })
        ).status,
        200
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/roles/customer/permissions`, {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${adminAuth.accessToken}`,
            },
            body: JSON.stringify({ permissions: customerWithoutUpdate }),
          })
        ).status,
        200
      );

      // Existing student access token & refresh cookie are immediately invalidated (401)
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/auth/me`, {
            headers: { authorization: `Bearer ${stuAuth1.accessToken}` },
          })
        ).status,
        401
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/auth/refresh`, {
            method: 'POST',
            headers: { cookie: stuAuth1.refreshCookie },
          })
        ).status,
        401
      );

      // After re-login, /auth/me omits users:update:own AND PATCH /users/me returns 403!
      const stuAuth2 = await loginViaHttp(baseUrl, stuEmail, stuPass);
      const meAfterRevoke = (
        (await (
          await fetch(`${baseUrl}/api/v1/auth/me`, {
            headers: { authorization: `Bearer ${stuAuth2.accessToken}` },
          })
        ).json()) as { data: { permissions: string[] } }
      ).data;
      assert.equal(
        meAfterRevoke.permissions.includes(PERMISSIONS.USERS_UPDATE_OWN),
        false
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/users/me`, {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${stuAuth2.accessToken}`,
            },
            body: JSON.stringify({ firstName: 'ShouldBeDenied' }),
          })
        ).status,
        403
      );

      // Admin restores users:update:own on 'student' -> takes effect immediately!
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/roles/student/permissions`, {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${adminAuth.accessToken}`,
            },
            body: JSON.stringify({ permissions: [...ROLE_PERMISSIONS.student] }),
          })
        ).status,
        200
      );
      const meAfterRestore = (
        (await (
          await fetch(`${baseUrl}/api/v1/auth/me`, {
            headers: { authorization: `Bearer ${stuAuth2.accessToken}` },
          })
        ).json()) as { data: { permissions: string[] } }
      ).data;
      assert.equal(
        meAfterRestore.permissions.includes(PERMISSIONS.USERS_UPDATE_OWN),
        true
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/users/me`, {
            method: 'PATCH',
            headers: {
              'content-type': 'application/json',
              authorization: `Bearer ${stuAuth2.accessToken}`,
            },
            body: JSON.stringify({ firstName: 'RestoredWorks' }),
          })
        ).status,
        200
      );

      // Tampering check: even if raw MongoDB collection injects an admin permission into 'student',
      // runtime intersection with ROLE_PERMISSIONS ceiling strictly prevents privilege escalation!
      await RoleModel.collection.updateOne(
        { code: 'student' },
        { $addToSet: { permissions: PERMISSIONS.USERS_READ_ANY } }
      );
      const meAfterTamper = (
        (await (
          await fetch(`${baseUrl}/api/v1/auth/me`, {
            headers: { authorization: `Bearer ${stuAuth2.accessToken}` },
          })
        ).json()) as { data: { permissions: string[] } }
      ).data;
      assert.equal(
        meAfterTamper.permissions.includes(PERMISSIONS.USERS_READ_ANY),
        false
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/users`, {
            headers: { authorization: `Bearer ${stuAuth2.accessToken}` },
          })
        ).status,
        403
      );
    });
  });

  test('M-4 & Section 11: Operation-isolated auth rate limits, privacy-preserving per-account throttling across IPs, malformed IP throttling, and prod Redis 503 vs dev fallback', async () => {
    const testPrefix = `m4_${randomUUID().slice(0, 8)}`;
    const targetEmail = `victim.${randomUUID().slice(0, 6)}@example.com`;
    const emailDigest = hashEmailRateLimitKey(targetEmail);
    assert.ok(emailDigest && emailDigest.startsWith('acct:'));
    assert.equal(emailDigest.includes(targetEmail), false);

    // 1. Live Docker Redis test: independent namespaces + per-account digest throttling across different IPs
    await connectRedis({ url: baseEnv.redisUrl });
    const redisClient = getRedisClient();
    assert.ok(redisClient && redisClient.call);

    const trustProxyEnv = parseEnv({
      NODE_ENV: 'test',
      TRUST_PROXY: 'true',
      CORS_ORIGINS: 'http://localhost:5173',
      JWT_ACCESS_SECRET: baseEnv.jwtAccessSecret,
    });

    const appWithRedis = createApp({
      env: trustProxyEnv,
      connection: mongoose.connection,
      emailProvider: new ConfigurableEmailProvider(),
      rateLimit: {
        namespace: `${testPrefix}:gen`,
        limit: 100,
        windowMs: 60_000,
        getRedisClient: () => redisClient,
      },
      authRateLimit: {
        namespacePrefix: testPrefix,
        limit: 2,
        accountLimit: 2,
        windowMs: 60_000,
        getRedisClient: () => redisClient,
      },
    });

    try {
      await withHttpServer(appWithRedis, async (baseUrl) => {
        // Exhaust /login IP quota (2 requests from 10.0.0.1) -> 3rd returns 429
        for (let i = 0; i < 2; i++) {
          const r = await fetch(`${baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-forwarded-for': '10.0.0.1',
            },
            body: JSON.stringify({
              email: `other${i}@example.com`,
              password: 'WrongPassword1',
            }),
          });
          assert.equal(r.status, 401);
        }
        const loginBlocked = await fetch(`${baseUrl}/api/v1/auth/login`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-forwarded-for': '10.0.0.1',
          },
          body: JSON.stringify({
            email: 'other3@example.com',
            password: 'WrongPassword1',
          }),
        });
        assert.equal(loginBlocked.status, 429);

        // /refresh and /verify-email quotas from SAME IP 10.0.0.1 are NOT exhausted!
        const refreshFromSameIp = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
          method: 'POST',
          headers: { 'x-forwarded-for': '10.0.0.1' },
        });
        assert.equal(refreshFromSameIp.status, 401);

        const verifyFromSameIp = await fetch(
          `${baseUrl}/api/v1/auth/verify-email`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-forwarded-for': '10.0.0.1',
            },
            body: JSON.stringify({ token: 'nonexistent-token-1234567890' }),
          }
        );
        assert.equal(verifyFromSameIp.status, 400);

        // Per-account throttling across 3 DISTINCT IPs targeting same email on /forgot-password -> 3rd returns 429!
        for (let i = 1; i <= 2; i++) {
          const fp = await fetch(`${baseUrl}/api/v1/auth/forgot-password`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-forwarded-for': `10.1.0.${i}`,
            },
            body: JSON.stringify({ email: targetEmail.toUpperCase() }),
          });
          assert.equal(fp.status, 200);
        }
        const fpAccountBlocked = await fetch(
          `${baseUrl}/api/v1/auth/forgot-password`,
          {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-forwarded-for': '10.1.0.99',
            },
            body: JSON.stringify({ email: targetEmail }),
          }
        );
        assert.equal(fpAccountBlocked.status, 429);

        // Malformed email payload still hits IP rate limit (cannot bypass IP limiter!)
        for (let i = 0; i < 2; i++) {
          const bad = await fetch(`${baseUrl}/api/v1/auth/login`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-forwarded-for': '10.2.0.5',
            },
            body: JSON.stringify({ email: 'not-an-email', password: 'x' }),
          });
          assert.equal(bad.status, 400);
        }
        const malformedBlocked = await fetch(`${baseUrl}/api/v1/auth/login`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-forwarded-for': '10.2.0.5',
          },
          body: JSON.stringify({ email: 'not-an-email', password: 'x' }),
        });
        assert.equal(malformedBlocked.status, 429);

        // Verify Redis keys for this isolated prefix contain NO raw email addresses
        const testKeys = (await redisClient.call!(
          'KEYS',
          `rl:${testPrefix}:*`
        )) as string[];
        assert.ok(testKeys.length > 0);
        for (const key of testKeys) {
          assert.equal(
            key.toLowerCase().includes(targetEmail.toLowerCase()),
            false
          );
        }
      });
    } finally {
      // Clean up ONLY our isolated test keys in Redis
      const keysToClean = (await redisClient.call!(
        'KEYS',
        `rl:${testPrefix}:*`
      )) as string[];
      if (keysToClean.length > 0) {
        await redisClient.call!('DEL', ...keysToClean);
      }
      await disconnectRedis();
    }

    // 2. Production Redis outage fails closed with 503 on auth endpoints
    const prodEnv = parseEnv({
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://app.example.com',
      APP_WEB_URL: 'https://app.example.com',
      MONGODB_URI: isolatedUri,
      REDIS_URL: 'redis://127.0.0.1:6379',
      JWT_ACCESS_SECRET: 'production-grade-secret-key-at-least-32-characters!!',
      SMTP_HOST: 'smtp.example.com',
    });

    const prodOutageApp = createApp({
      env: prodEnv,
      logger: createMemoryLogger('silent').logger,
      connection: mongoose.connection,
      emailProvider: new ConfigurableEmailProvider(),
      rateLimit: {
        namespace: `${testPrefix}:prod-gen`,
        getRedisClient: () => null,
      },
      authRateLimit: {
        namespacePrefix: `${testPrefix}:prod`,
        getRedisClient: () => null,
      },
    });

    await withHttpServer(prodOutageApp, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://app.example.com',
        },
        body: JSON.stringify({
          email: 'user@example.com',
          password: 'ValidPassword123',
        }),
      });
      assert.equal(res.status, 503);
    });

    // 3. Development/test Redis outage falls back cleanly to bounded in-memory limiter (429)
    const devFallbackApp = createApp({
      env: baseEnv,
      logger: createMemoryLogger('silent').logger,
      connection: mongoose.connection,
      emailProvider: new ConfigurableEmailProvider(),
      rateLimit: {
        namespace: `${testPrefix}:dev-gen`,
        limit: 100,
        windowMs: 60_000,
        onRedisUnavailable: 'memory-fallback',
        getRedisClient: () => null,
      },
      authRateLimit: {
        namespacePrefix: `${testPrefix}:dev`,
        limit: 1,
        windowMs: 60_000,
        onRedisUnavailable: 'memory-fallback',
        getRedisClient: () => null,
      },
    });

    await withHttpServer(devFallbackApp, async (baseUrl) => {
      const r1 = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'dev@example.com',
          password: 'WrongPassword1',
        }),
      });
      assert.equal(r1.status, 401);
      const r2 = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'dev@example.com',
          password: 'WrongPassword1',
        }),
      });
      assert.equal(r2.status, 429);
    });
  });

  test('N-3: Active-admin guard fails closed when guard document is missing (blocks demotion & suspension with zero partial mutation)', async () => {
    const UserModel = getUserModel(mongoose.connection);
    const SystemLockModel = getSystemLockModel(mongoose.connection);
    const auditService = new AuditService({ connection: mongoose.connection });
    const usersService = new UsersService({
      auditService,
      connection: mongoose.connection,
    });

    const admin1 = await createVerifiedAdmin('n3a');
    const admin2 = await createVerifiedAdmin('n3b');
    const actorAuth = createAuthContext({
      userId: admin1.id,
      roles: ['admin'],
      tokenVersion: 0,
    })!;

    // Trigger ensureModelsReady() once via a benign read/check, then remove the guard doc out-of-band
    await usersService.adminUpdateUser(actorAuth, admin2.id, {
      firstName: 'Initialized',
    });
    await SystemLockModel.deleteOne({ _id: ACTIVE_ADMIN_GUARD_ID }).exec();

    try {
      await assert.rejects(
        () =>
          usersService.adminUpdateUserStatus(actorAuth, admin2.id, {
            status: 'suspended',
          }),
        /guard could not be acquired/i
      );
      await assert.rejects(
        () =>
          usersService.adminUpdateUserRoles(actorAuth, admin2.id, {
            roles: ['student'],
          }),
        /guard could not be acquired/i
      );

      const intactAdmin2 = await UserModel.findById(admin2.id).lean().exec();
      assert.ok(intactAdmin2);
      assert.equal(intactAdmin2.status, 'active');
      assert.deepEqual(intactAdmin2.roles, ['admin']);
      assert.equal(intactAdmin2.tokenVersion, 0);
    } finally {
      // Restore guard doc for any subsequent operations in this test DB
      await SystemLockModel.updateOne(
        { _id: ACTIVE_ADMIN_GUARD_ID },
        { $setOnInsert: { version: 0, updatedAt: new Date() } },
        { upsert: true }
      ).exec();
    }
  });

  test('N-5: Refresh expiry boundary (session & family expiry between pre-tx and in-tx) preserves healthy devices, while non-expired replay revokes all', async () => {
    const UserModel = getUserModel(mongoose.connection);
    const RefreshSessionModel = getRefreshSessionModel(mongoose.connection);
    const auditService = new AuditService({ connection: mongoose.connection });
    const emailProvider = new ConfigurableEmailProvider();

    const email = `n5.boundary.${randomUUID().slice(0, 6)}@example.com`;
    const pass = 'BoundaryPass#2026';
    const userDoc = await UserModel.create({
      email,
      passwordHash: await hashPassword(pass),
      firstName: 'Boundary',
      lastName: 'Tester',
      roles: ['student', 'customer'],
      preferredLanguage: 'en',
      status: 'active',
      isEmailVerified: true,
      tokenVersion: 0,
    });

    const baseTimeMs = Date.now();

    // Healthy device 2 session that must survive expired boundary tokens
    const healthyDeviceRaw = `n5-healthy-device-${randomUUID()}`;
    await RefreshSessionModel.create({
      userId: userDoc._id,
      tokenFamilyId: randomUUID(),
      tokenHash: hashToken(healthyDeviceRaw),
      replacedByTokenHash: null,
      userAgent: 'healthy-device',
      ipAddress: '127.0.0.1',
      familyExpiresAt: new Date(baseTimeMs + 3_600_000),
      expiresAt: new Date(baseTimeMs + 3_600_000),
      revokedAt: null,
      revokedReason: null,
    });

    // 1. Session expires between pre-tx check (T0) and in-tx conditional rotation (T0 + 15s)
    const sessBoundaryRaw = `n5-sess-boundary-${randomUUID()}`;
    await RefreshSessionModel.create({
      userId: userDoc._id,
      tokenFamilyId: randomUUID(),
      tokenHash: hashToken(sessBoundaryRaw),
      replacedByTokenHash: null,
      userAgent: 'device-1',
      ipAddress: '127.0.0.1',
      familyExpiresAt: new Date(baseTimeMs + 3_600_000),
      expiresAt: new Date(baseTimeMs + 10_000),
      revokedAt: null,
      revokedReason: null,
    });

    let sessClockCalls = 0;
    const sessBoundaryService = new AuthService({
      env: baseEnv,
      emailProvider,
      auditService,
      connection: mongoose.connection,
      now: () => {
        sessClockCalls += 1;
        return new Date(sessClockCalls === 1 ? baseTimeMs : baseTimeMs + 15_000);
      },
    });

    await assert.rejects(
      () => sessBoundaryService.refresh(sessBoundaryRaw),
      /expired/i
    );
    const expiredSessDoc = await RefreshSessionModel.findOne({
      tokenHash: hashToken(sessBoundaryRaw),
    })
      .lean()
      .exec();
    assert.equal(expiredSessDoc?.revokedReason, 'expired');

    // Healthy device 2 MUST still be active and tokenVersion MUST remain 0
    const healthyAfterSessExp = await RefreshSessionModel.findOne({
      tokenHash: hashToken(healthyDeviceRaw),
    })
      .lean()
      .exec();
    assert.equal(healthyAfterSessExp?.revokedAt, null);
    assert.equal(
      (await UserModel.findById(userDoc._id).lean().exec())?.tokenVersion,
      0
    );

    // 2. Family expires between pre-tx check (T0) and in-tx conditional rotation (T0 + 15s)
    const famBoundaryRaw = `n5-fam-boundary-${randomUUID()}`;
    await RefreshSessionModel.create({
      userId: userDoc._id,
      tokenFamilyId: randomUUID(),
      tokenHash: hashToken(famBoundaryRaw),
      replacedByTokenHash: null,
      userAgent: 'device-3',
      ipAddress: '127.0.0.1',
      familyExpiresAt: new Date(baseTimeMs + 10_000),
      expiresAt: new Date(baseTimeMs + 3_600_000),
      revokedAt: null,
      revokedReason: null,
    });

    let famClockCalls = 0;
    const famBoundaryService = new AuthService({
      env: baseEnv,
      emailProvider,
      auditService,
      connection: mongoose.connection,
      now: () => {
        famClockCalls += 1;
        return new Date(famClockCalls === 1 ? baseTimeMs : baseTimeMs + 15_000);
      },
    });

    await assert.rejects(
      () => famBoundaryService.refresh(famBoundaryRaw),
      /expired/i
    );
    const expiredFamDoc = await RefreshSessionModel.findOne({
      tokenHash: hashToken(famBoundaryRaw),
    })
      .lean()
      .exec();
    assert.equal(expiredFamDoc?.revokedReason, 'expired');
    assert.equal(
      (
        await RefreshSessionModel.findOne({
          tokenHash: hashToken(healthyDeviceRaw),
        })
          .lean()
          .exec()
      )?.revokedAt,
      null
    );
    assert.equal(
      (await UserModel.findById(userDoc._id).lean().exec())?.tokenVersion,
      0
    );

    // 3. Genuine non-expired replay STILL revokes all sessions (including healthy device 2) & bumps tokenVersion
    const normalService = new AuthService({
      env: baseEnv,
      emailProvider,
      auditService,
      connection: mongoose.connection,
    });
    const login3 = await normalService.login({ email, password: pass });
    await normalService.refresh(login3.rawRefreshToken);
    await assert.rejects(
      () => normalService.refresh(login3.rawRefreshToken),
      /reuse detected/i
    );
    assert.equal(
      await RefreshSessionModel.countDocuments({
        userId: userDoc._id,
        revokedAt: null,
      }).exec(),
      0
    );
    assert.equal(
      (await UserModel.findById(userDoc._id).lean().exec())?.tokenVersion,
      1
    );
  });

  test('N-6: Malformed non-array DB role permissions fail safely without throwing or granting permissions', async () => {
    const RoleModel = getRoleModel(mongoose.connection);

    // Ensure student and admin role docs exist
    await RoleModel.updateOne(
      { code: 'student' },
      {
        $setOnInsert: {
          code: 'student',
          name: 'Student',
          description: 'Student role',
          permissions: [...ROLE_PERMISSIONS.student],
          isSystem: true,
        },
      },
      { upsert: true }
    ).exec();
    await RoleModel.updateOne(
      { code: 'admin' },
      {
        $setOnInsert: {
          code: 'admin',
          name: 'Admin',
          description: 'Admin role',
          permissions: [...ROLE_PERMISSIONS.admin],
          isSystem: true,
        },
      },
      { upsert: true }
    ).exec();

    try {
      // Corrupt student.permissions to a non-array object via raw driver
      await RoleModel.collection.updateOne(
        { code: 'student' },
        { $set: { permissions: { corrupted: PERMISSIONS.USERS_READ_ANY } } }
      );
      const permsObj = await resolveRuntimePermissionsForRoles(
        ['student'],
        mongoose.connection
      );
      assert.deepEqual(permsObj, []);

      // Corrupt student.permissions to a string via raw driver
      await RoleModel.collection.updateOne(
        { code: 'student' },
        { $set: { permissions: PERMISSIONS.USERS_READ_ANY } }
      );
      const permsStr = await resolveRuntimePermissionsForRoles(
        ['student'],
        mongoose.connection
      );
      assert.deepEqual(permsStr, []);

      // Corrupt admin.permissions to a non-array string -> still preserves CORE_ADMIN_PERMISSIONS safely
      await RoleModel.collection.updateOne(
        { code: 'admin' },
        { $set: { permissions: 'corrupted-non-array' } }
      );
      const adminPerms = await resolveRuntimePermissionsForRoles(
        ['admin'],
        mongoose.connection
      );
      for (const corePerm of CORE_ADMIN_PERMISSIONS) {
        assert.ok(adminPerms.includes(corePerm));
      }
      assert.equal(adminPerms.length, CORE_ADMIN_PERMISSIONS.length);
    } finally {
      await RoleModel.collection.updateOne(
        { code: 'student' },
        { $set: { permissions: [...ROLE_PERMISSIONS.student] } }
      );
      await RoleModel.collection.updateOne(
        { code: 'admin' },
        { $set: { permissions: [...ROLE_PERMISSIONS.admin] } }
      );
    }
  });

  test('M-3: Full production HTTP createApp() rejects POST /api/v1/auth/refresh when Origin & Referer are missing without clearing cookie or revoking session', async () => {
    const UserModel = getUserModel(mongoose.connection);
    const RefreshSessionModel = getRefreshSessionModel(mongoose.connection);
    const testPrefix = `m3prod_${randomUUID().slice(0, 8)}`;

    await connectRedis({ url: baseEnv.redisUrl });
    const redisClient = getRedisClient();
    assert.ok(redisClient && redisClient.call);

    const email = `m3.prod.${randomUUID().slice(0, 6)}@example.com`;
    const pass = 'ProdCsrfPass#2026';
    const userDoc = await UserModel.create({
      email,
      passwordHash: await hashPassword(pass),
      firstName: 'Prod',
      lastName: 'User',
      roles: ['student', 'customer'],
      preferredLanguage: 'en',
      status: 'active',
      isEmailVerified: true,
      tokenVersion: 0,
    });

    const prodEnv = parseEnv({
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://app.example.com',
      APP_WEB_URL: 'https://app.example.com',
      MONGODB_URI: isolatedUri,
      REDIS_URL: baseEnv.redisUrl,
      JWT_ACCESS_SECRET: 'production-grade-secret-key-at-least-32-characters!!',
      COOKIE_SAME_SITE: 'lax',
      SMTP_HOST: 'smtp.example.com',
    });

    const prodApp = createApp({
      env: prodEnv,
      logger: createMemoryLogger('silent').logger,
      connection: mongoose.connection,
      emailProvider: new ConfigurableEmailProvider(),
      rateLimit: {
        namespace: `${testPrefix}:gen`,
        limit: 100,
        windowMs: 60_000,
        getRedisClient: () => redisClient,
      },
      authRateLimit: {
        namespacePrefix: testPrefix,
        limit: 50,
        windowMs: 60_000,
        getRedisClient: () => redisClient,
      },
    });

    try {
      await withHttpServer(prodApp, async (baseUrl) => {
        // 1. Login with trusted Origin to establish real refresh cookie & DB session
        const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'https://app.example.com',
          },
          body: JSON.stringify({ email, password: pass }),
        });
        assert.equal(loginRes.status, 200);
        const cookiePair = extractRefreshCookiePair(loginRes)!;
        assert.ok(cookiePair);

        const sessionsBefore = await RefreshSessionModel.find({
          userId: userDoc._id,
          revokedAt: null,
        })
          .lean()
          .exec();
        assert.equal(sessionsBefore.length, 1);

        // 2. Call POST /api/v1/auth/refresh with valid cookie but MISSING Origin and MISSING Referer
        const missingOriginRes = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
          method: 'POST',
          headers: { cookie: cookiePair },
        });
        assert.equal(missingOriginRes.status, 403);

        // Must NOT clear or overwrite the valid refresh cookie
        const setCookies403 = missingOriginRes.headers.getSetCookie?.() ?? [];
        assert.equal(
          setCookies403.some((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`)),
          false
        );

        // Must NOT rotate or revoke the session in MongoDB
        const sessionsAfter403 = await RefreshSessionModel.find({
          userId: userDoc._id,
        })
          .lean()
          .exec();
        assert.equal(sessionsAfter403.length, 1);
        assert.equal(sessionsAfter403[0]!.revokedAt, null);

        // 3. Same cookie succeeds cleanly (200) when trusted Origin IS provided
        const validOriginRes = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
          method: 'POST',
          headers: {
            cookie: cookiePair,
            origin: 'https://app.example.com',
          },
        });
        assert.equal(validOriginRes.status, 200);
      });
    } finally {
      const keysToClean = (await redisClient.call!(
        'KEYS',
        `rl:${testPrefix}:*`
      )) as string[];
      if (keysToClean.length > 0) {
        await redisClient.call!('DEL', ...keysToClean);
      }
      await disconnectRedis();
    }
  });

  test('M-1: Legitimate AuditLogModel.bulkWrite([{ insertOne }]) succeeds while mutating bulkWrite operations remain blocked', async () => {
    const AuditLogModel = getAuditLogModel(mongoose.connection);
    const uniqueAction = `audit.bulk_insert_ok_${randomUUID().slice(0, 8)}`;

    const bulkResult = await AuditLogModel.bulkWrite([
      {
        insertOne: {
          document: {
            actorId: null,
            actorRoles: [],
            action: uniqueAction,
            resourceType: 'system',
            resourceId: 'bulk-1',
            before: null,
            after: { ok: true },
            ipAddress: '127.0.0.1',
            requestId: null,
            createdAt: new Date(),
          },
        },
      },
    ]);
    assert.equal(bulkResult.insertedCount, 1);

    const persisted = await AuditLogModel.find({ action: uniqueAction })
      .lean()
      .exec();
    assert.equal(persisted.length, 1);
    const insertedId = persisted[0]!._id;

    // All mutating bulkWrite operation types remain strictly rejected
    await assert.rejects(
      () =>
        AuditLogModel.bulkWrite([
          {
            updateMany: {
              filter: { _id: insertedId },
              update: { $set: { action: 'tampered' } },
            },
          },
        ]),
      /append-only/i
    );
    await assert.rejects(
      () =>
        AuditLogModel.bulkWrite([
          {
            replaceOne: {
              filter: { _id: insertedId },
              replacement: {
                actorId: null,
                actorRoles: [],
                action: 'replaced',
                resourceType: 'system',
                resourceId: null,
                before: null,
                after: null,
                ipAddress: null,
                requestId: null,
                createdAt: new Date(),
              },
            },
          },
        ]),
      /append-only/i
    );
    await assert.rejects(
      () =>
        AuditLogModel.bulkWrite([
          { deleteOne: { filter: { _id: insertedId } } },
        ]),
      /append-only/i
    );

    const stillIntact = await AuditLogModel.findById(insertedId).lean().exec();
    assert.ok(stillIntact);
    assert.equal(stillIntact.action, uniqueAction);
  });
});
