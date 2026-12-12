import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import test, { after, before, describe } from 'node:test';
import mongoose from 'mongoose';
import type { Transporter } from 'nodemailer';
import {
  API_ERROR_CODES,
  CORE_ADMIN_PERMISSIONS,
  PERMISSIONS,
} from '@robotics-platform/shared';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { parseEnv } from '../src/config/env.js';
import { createLogger } from '../src/logger/logger.js';
import { getAuditLogModel } from '../src/modules/audit/audit-log.model.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { getAuthTokenModel } from '../src/modules/auth/auth-token.model.js';
import { REFRESH_COOKIE_NAME } from '../src/modules/auth/auth.cookies.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { getRefreshSessionModel } from '../src/modules/auth/refresh-session.model.js';
import { getUserModel } from '../src/modules/users/user.model.js';
import type {
  EmailMessage,
  EmailSendResult,
  IEmailProvider,
} from '../src/providers/email/email.interface.js';
import {
  buildPasswordResetEmail,
  buildVerificationEmail,
  escapeHtml,
} from '../src/providers/email/email-templates.js';
import { SmtpEmailProvider } from '../src/providers/email/smtp.provider.js';
import { seedInitialAdmin } from '../src/seeds/admin.seed.js';
import { hashToken, verifyPassword } from '../src/utils/crypto.js';
import { createJwtConfigFromEnv, signAccessToken } from '../src/utils/jwt.js';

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

class CapturingEmailProvider implements IEmailProvider {
  public sentMessages: EmailMessage[] = [];
  public shouldFail = false;

  async send(message: EmailMessage): Promise<EmailSendResult> {
    if (this.shouldFail) {
      return { sent: false };
    }
    this.sentMessages.push(message);
    return { sent: true, messageId: `msg-${this.sentMessages.length}` };
  }

  getLatestTokenFor(email: string): string {
    const matches = this.sentMessages.filter((m) => m.to === email);
    const latest = matches[matches.length - 1];
    assert.ok(latest, `Expected email sent to ${email}`);
    const match = /\?token=([A-Za-z0-9_%-]+)/.exec(latest.text);
    assert.ok(match?.[1], `Expected token query parameter in email to ${email}`);
    return decodeURIComponent(match[1]);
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

function extractRawRefreshCookieValue(res: Response): string | null {
  const pair = extractRefreshCookiePair(res);
  if (!pair) return null;
  const idx = pair.indexOf('=');
  if (idx === -1) return null;
  const val = pair.slice(idx + 1);
  return val.length > 0 ? val : null;
}

describe('Email templates & SMTP provider security (unit)', () => {
  test('escapes user-controlled HTML in verification and password-reset templates', () => {
    const xssName = `<script>alert("xss")</script>'&/`;
    assert.equal(escapeHtml(xssName).includes('<script>'), false);

    const verifyEmail = buildVerificationEmail({
      to: 'user@example.com',
      firstName: xssName,
      token: 'tok-1234567890abcdef',
      appWebUrl: 'https://app.example.com',
      expiresHours: 24,
      language: 'en',
    });
    assert.equal(verifyEmail.html.includes('<script>'), false);
    assert.ok(verifyEmail.html.includes('&lt;script&gt;'));
    assert.ok(
      verifyEmail.text.includes(
        'https://app.example.com/verify-email?token=tok-1234567890abcdef'
      )
    );

    const resetAr = buildPasswordResetEmail({
      to: 'user@example.com',
      firstName: xssName,
      token: 'reset-1234567890abcdef',
      appWebUrl: 'https://app.example.com/',
      expiresMinutes: 60,
      language: 'ar',
    });
    assert.equal(resetAr.html.includes('<script>'), false);
    assert.ok(resetAr.html.includes('dir="rtl"'));
  });

  test('SmtpEmailProvider handles SMTP failures safely without marking sent or leaking credentials', async () => {
    const { logger, getOutput } = createMemoryLogger('error');
    const env = parseEnv({ NODE_ENV: 'test' });
    const failingTransporter = {
      sendMail: async () => {
        throw new Error(
          'EAUTH smtps://mailer:TopSecretSmtpPass@smtp.example.net:465 AUTH TopSecretSmtpPass'
        );
      },
    } as unknown as Transporter;

    const provider = new SmtpEmailProvider(env, logger, failingTransporter);
    const result = await provider.send({
      to: 'test@example.com',
      subject: 'Test Subject',
      text: 'Hello',
      html: '<p>Hello</p>',
    });

    assert.equal(result.sent, false);
    const logs = getOutput();
    assert.equal(logs.includes('TopSecretSmtpPass'), false);
    assert.match(logs, /\[REDACTED_SMTP_URI\]/);
  });
});

describe('Complete Backend IAM Lifecycle (isolated MongoDB Replica Set integration)', () => {
  const baseEnv = parseEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'info',
    CORS_ORIGINS: 'http://localhost:5173',
    JWT_ACCESS_SECRET: 'stage-f-deterministic-test-jwt-secret-32+characters!',
    JWT_ACCESS_TTL: '15m',
    REFRESH_TOKEN_TTL_DAYS: '7',
    REFRESH_FAMILY_MAX_DAYS: '30',
  });
  const tempDbName = `_test_stage_f_iam_${Date.now()}_${randomUUID().slice(0, 8)}`;
  const isolatedUri = buildIsolatedTestMongoUri(baseEnv.mongodbUri, tempDbName);

  const emailProvider = new CapturingEmailProvider();
  const memLogger = createMemoryLogger('info');

  let baseUrl = '';
  let closeServer: () => Promise<void>;

  before(async () => {
    await disconnectDatabase();
    await connectDatabase({
      uri: isolatedUri,
      isProduction: false,
      serverSelectionTimeoutMS: 5_000,
      connectTimeoutMS: 5_000,
    });

    const app = createApp({
      env: baseEnv,
      logger: memLogger.logger,
      connection: mongoose.connection,
      emailProvider,
      rateLimit: {
        namespace: `stage-f-gen-${randomUUID().slice(0, 6)}`,
        limit: 500,
        windowMs: 60_000,
        onRedisUnavailable: 'memory-fallback',
        getRedisClient: () => null,
      },
      authRateLimit: {
        namespace: `stage-f-auth-${randomUUID().slice(0, 6)}`,
        limit: 500,
        windowMs: 60_000,
        onRedisUnavailable: 'memory-fallback',
        getRedisClient: () => null,
      },
    });

    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
    closeServer = () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
  });

  after(async () => {
    try {
      await closeServer?.();
      if (
        mongoose.connection.readyState === 1 &&
        mongoose.connection.name === tempDbName
      ) {
        await mongoose.connection.dropDatabase();
      }
    } finally {
      await disconnectDatabase();
    }
  });

  async function registerAndVerifyUser(
    emailPrefix: string,
    password = 'UserStrongPass#2026'
  ): Promise<{
    email: string;
    password: string;
    userId: string;
    accessToken: string;
    refreshCookie: string;
    rawRefreshToken: string;
  }> {
    const email = `${emailPrefix}.${randomUUID().slice(0, 6)}@example.com`;
    const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        firstName: 'Ada',
        lastName: 'Lovelace',
        preferredLanguage: 'en',
      }),
    });
    assert.equal(regRes.status, 201);
    const regBody = (await regRes.json()) as {
      data: { user: { id: string; roles: string[]; status: string } };
    };
    const token = emailProvider.getLatestTokenFor(email);

    const verRes = await fetch(`${baseUrl}/api/v1/auth/verify-email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    assert.equal(verRes.status, 200);

    const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    assert.equal(loginRes.status, 200);
    const loginBody = (await loginRes.json()) as {
      data: { token: { accessToken: string } };
    };
    const refreshCookie = extractRefreshCookiePair(loginRes)!;
    const rawRefreshToken = extractRawRefreshCookieValue(loginRes)!;
    assert.ok(refreshCookie);
    assert.ok(rawRefreshToken);

    return {
      email,
      password,
      userId: regBody.data.user.id,
      accessToken: loginBody.data.token.accessToken,
      refreshCookie,
      rawRefreshToken,
    };
  }

  test('Registration: validates input, hashes Argon2id, assigns default roles, blocks role injection, handles duplicates/concurrency, and handles SMTP failure', async () => {
    const UserModel = getUserModel(mongoose.connection);
    const AuthTokenModel = getAuthTokenModel(mongoose.connection);

    // 1. Client-supplied privileged role rejected by strict Zod schema
    const roleInject = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'hack@example.com',
        password: 'ValidPassword123',
        firstName: 'Bad',
        lastName: 'Actor',
        roles: ['admin'],
      }),
    });
    assert.equal(roleInject.status, 400);

    // 2. Valid registration + concurrent duplicate race -> one 201, one 409 DUPLICATE_RESOURCE
    const raceEmail = `race.${randomUUID().slice(0, 6)}@example.com`;
    const secretPassword = 'RegSecretPassword#2026';
    const payload = JSON.stringify({
      email: `  ${raceEmail.toUpperCase()}  `,
      password: secretPassword,
      firstName: 'Sara',
      lastName: 'Engineer',
    });

    const [r1, r2] = await Promise.all([
      fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
      }),
      fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);

    const createdRes = r1.status === 201 ? r1 : r2;
    const conflictRes = r1.status === 409 ? r1 : r2;

    // No session cookie issued on registration
    assert.equal(extractRefreshCookiePair(createdRes), null);

    const createdBody = (await createdRes.json()) as {
      data: {
        user: {
          id: string;
          email: string;
          roles: string[];
          status: string;
          isEmailVerified: boolean;
          passwordHash?: string;
        };
        emailDispatched: boolean;
      };
    };
    assert.equal(createdBody.data.user.email, raceEmail);
    assert.deepEqual(createdBody.data.user.roles, ['student', 'customer']);
    assert.equal(createdBody.data.user.status, 'pending_verification');
    assert.equal(createdBody.data.user.isEmailVerified, false);
    assert.equal(createdBody.data.user.passwordHash, undefined);
    assert.equal(createdBody.data.emailDispatched, true);

    const conflictBody = (await conflictRes.json()) as {
      error: { code: string };
    };
    assert.equal(conflictBody.error.code, API_ERROR_CODES.DUPLICATE_RESOURCE);

    // Verify Argon2id passwordHash in DB & only SHA-256 verification digest persisted
    const dbUser = await UserModel.findOne({ email: raceEmail })
      .select('+passwordHash')
      .exec();
    assert.ok(dbUser?.passwordHash.startsWith('$argon2id$'));
    assert.equal(await verifyPassword(secretPassword, dbUser!.passwordHash), true);

    const rawVerToken = emailProvider.getLatestTokenFor(raceEmail);
    const storedToken = await AuthTokenModel.findOne({
      userId: dbUser!._id,
      purpose: 'email_verification',
    }).exec();
    assert.ok(storedToken);
    assert.equal(storedToken.tokenHash, hashToken(rawVerToken));
    assert.notEqual(storedToken.tokenHash, rawVerToken);

    // 3. SMTP delivery failure handled safely without losing registration or leaking SMTP error
    emailProvider.shouldFail = true;
    try {
      const failMailEmail = `smtpf.${randomUUID().slice(0, 6)}@example.com`;
      const failRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: failMailEmail,
          password: 'ValidPassword123',
          firstName: 'Mail',
          lastName: 'Fail',
        }),
      });
      assert.equal(failRes.status, 201);
      const failBody = (await failRes.json()) as {
        data: { emailDispatched: boolean };
      };
      assert.equal(failBody.data.emailDispatched, false);
    } finally {
      emailProvider.shouldFail = false;
    }

    assert.equal(memLogger.getOutput().includes(secretPassword), false);
    assert.equal(memLogger.getOutput().includes(rawVerToken), false);
  });

  test('Email Verification: enforces single-use, concurrent safety, resend anti-enumeration, invalid/expired rejection', async () => {
    const AuthTokenModel = getAuthTokenModel(mongoose.connection);
    const email = `verify.${randomUUID().slice(0, 6)}@example.com`;
    await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email,
        password: 'ValidPassword123',
        firstName: 'Ver',
        lastName: 'User',
      }),
    });
    const firstToken = emailProvider.getLatestTokenFor(email);

    // Unverified account cannot log in
    const unverifiedLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: 'ValidPassword123' }),
    });
    assert.equal(unverifiedLogin.status, 403);

    // Resend verification: anti-enumeration identical response for unknown & existing email
    const [resendExisting, resendUnknown] = await Promise.all([
      fetch(`${baseUrl}/api/v1/auth/resend-verification`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
      }),
      fetch(`${baseUrl}/api/v1/auth/resend-verification`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'does.not.exist@example.com' }),
      }),
    ]);
    assert.equal(resendExisting.status, 200);
    assert.equal(resendUnknown.status, 200);
    const msgExisting = ((await resendExisting.json()) as { data: { message: string } })
      .data.message;
    const msgUnknown = ((await resendUnknown.json()) as { data: { message: string } })
      .data.message;
    assert.equal(msgExisting, msgUnknown);

    // First token was invalidated by resend
    const oldTokenRes = await fetch(`${baseUrl}/api/v1/auth/verify-email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: firstToken }),
    });
    assert.equal(oldTokenRes.status, 400);

    // Concurrent verification with second token -> strictly ONE 200 and ONE 400
    const secondToken = emailProvider.getLatestTokenFor(email);
    const [v1, v2] = await Promise.all([
      fetch(`${baseUrl}/api/v1/auth/verify-email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: secondToken }),
      }),
      fetch(`${baseUrl}/api/v1/auth/verify-email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: secondToken }),
      }),
    ]);
    assert.deepEqual([v1.status, v2.status].sort((a, b) => a - b), [200, 400]);

    // Replay of used token -> 400
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/verify-email`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token: secondToken }),
        })
      ).status,
      400
    );

    // Expired token -> 400
    const expiredRaw = 'expired-token-value-1234567890';
    await AuthTokenModel.create({
      userId: new mongoose.Types.ObjectId(),
      purpose: 'email_verification',
      email: 'exp@example.com',
      tokenHash: hashToken(expiredRaw),
      expiresAt: new Date(Date.now() - 60_000),
      usedAt: null,
      revokedAt: null,
    });
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/verify-email`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token: expiredRaw }),
        })
      ).status,
      400
    );
  });

  test('Login & Authentication Middleware: validates credentials, rejects expired/invalid/mismatched-version/deleted/forged tokens', async () => {
    const user = await registerAndVerifyUser('logincheck');

    // Wrong password & unknown account return identical generic 401
    const [wrongPw, unknownAcc] = await Promise.all([
      fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: user.email, password: 'WrongPassword123' }),
      }),
      fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'nobody@example.com',
          password: 'WrongPassword123',
        }),
      }),
    ]);
    assert.equal(wrongPw.status, 401);
    assert.equal(unknownAcc.status, 401);
    assert.equal(
      ((await wrongPw.json()) as { error: { message: string } }).error.message,
      ((await unknownAcc.json()) as { error: { message: string } }).error.message
    );

    // Valid Bearer token accesses /auth/me cleanly without leaking passwordHash
    const meRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { authorization: `Bearer ${user.accessToken}` },
    });
    assert.equal(meRes.status, 200);
    const meRaw = await meRes.text();
    assert.equal(meRaw.includes('passwordHash'), false);
    assert.equal(meRaw.includes('tokenVersion'), false);
    const meBody = JSON.parse(meRaw) as {
      data: { id: string; roles: string[]; permissions: string[] };
    };
    assert.equal(meBody.data.id, user.userId);
    assert.deepEqual(meBody.data.roles, ['student', 'customer']);
    assert.ok(meBody.data.permissions.includes(PERMISSIONS.USERS_READ_OWN));

    // Forged client headers without valid Bearer JWT -> 401
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/me`, {
          headers: { 'x-user-id': user.userId, 'x-roles': 'admin' },
        })
      ).status,
      401
    );

    // Expired JWT -> 401 TOKEN_EXPIRED
    const expiredJwt = await signAccessToken(
      { sub: user.userId, roles: ['student'], tokenVersion: 0 },
      createJwtConfigFromEnv(baseEnv),
      { nowEpochSeconds: Math.floor(Date.now() / 1_000) - 3_600 }
    );
    const expRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
      headers: { authorization: `Bearer ${expiredJwt.accessToken}` },
    });
    assert.equal(expRes.status, 401);
    assert.equal(
      ((await expRes.json()) as { error: { code: string } }).error.code,
      API_ERROR_CODES.TOKEN_EXPIRED
    );

    // Wrong signature / wrong issuer -> 401
    const badSigJwt = await signAccessToken(
      { sub: user.userId, roles: ['student'], tokenVersion: 0 },
      {
        secret: 'completely-wrong-secret-key-at-least-32-characters!!',
        expiresIn: '15m',
      }
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/me`, {
          headers: { authorization: `Bearer ${badSigJwt.accessToken}` },
        })
      ).status,
      401
    );

    // Token version mismatch -> 401
    const staleVersionJwt = await signAccessToken(
      { sub: user.userId, roles: ['student'], tokenVersion: 99 },
      createJwtConfigFromEnv(baseEnv)
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/me`, {
          headers: { authorization: `Bearer ${staleVersionJwt.accessToken}` },
        })
      ).status,
      401
    );

    // Soft-deleted user cannot use existing valid access token -> 401
    const UserModel = getUserModel(mongoose.connection);
    await UserModel.updateOne(
      { _id: user.userId },
      { $set: { deletedAt: new Date() } }
    ).exec();
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/me`, {
          headers: { authorization: `Bearer ${user.accessToken}` },
        })
      ).status,
      401
    );
  });

  test('Refresh Tokens & Sessions: rotation, reuse revokes ALL user sessions + bumps tokenVersion, concurrent refresh race, CSRF origin block, logout/logout-all, and DB rollback', async () => {
    const RefreshSessionModel = getRefreshSessionModel(mongoose.connection);
    const user = await registerAndVerifyUser('refreshflow');

    // Verify no plaintext refresh token stored in MongoDB
    const sessions = await RefreshSessionModel.find({
      userId: user.userId,
    }).exec();
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0]!.tokenHash, hashToken(user.rawRefreshToken));
    assert.notEqual(sessions[0]!.tokenHash, user.rawRefreshToken);

    // Cross-site Origin on /refresh rejected by CSRF check (403)
    const csrfRes = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: {
        cookie: user.refreshCookie,
        origin: 'https://evil-attacker.example.net',
      },
    });
    assert.equal(csrfRes.status, 403);

    // Login a second independent device session for the same user
    const device2Login = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: user.email, password: user.password }),
    });
    assert.equal(device2Login.status, 200);
    const device2Cookie = extractRefreshCookiePair(device2Login)!;

    // 1. Valid refresh rotates token cleanly and sets no-store cache headers
    const refresh1 = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: {
        cookie: user.refreshCookie,
        origin: 'http://localhost:5173',
      },
    });
    assert.equal(refresh1.status, 200);
    assert.equal(refresh1.headers.get('cache-control'), 'no-store');
    const rotatedCookie = extractRefreshCookiePair(refresh1)!;
    const rotatedBody = (await refresh1.json()) as {
      data: { token: { accessToken: string } };
    };
    assert.notEqual(rotatedCookie, user.refreshCookie);

    // 2. Replay of OLD rotated token triggers REUSE DETECTION -> revokes ALL sessions (including device 2 & rotated token!) + bumps tokenVersion
    const replayRes = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { cookie: user.refreshCookie },
    });
    assert.equal(replayRes.status, 401);

    // Rotated token AND device 2 cookie are BOTH now revoked!
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/refresh`, {
          method: 'POST',
          headers: { cookie: rotatedCookie },
        })
      ).status,
      401
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/refresh`, {
          method: 'POST',
          headers: { cookie: device2Cookie },
        })
      ).status,
      401
    );
    // Existing access token issued before reuse detection is immediately invalidated by tokenVersion bump!
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/me`, {
          headers: { authorization: `Bearer ${rotatedBody.data.token.accessToken}` },
        })
      ).status,
      401
    );

    // 3. Concurrent refresh race: two simultaneous refreshes with same token MUST NOT produce two valid sessions
    const freshLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: user.email, password: user.password }),
    });
    assert.equal(freshLogin.status, 200);
    const raceCookie = extractRefreshCookiePair(freshLogin)!;

    const [cr1, cr2] = await Promise.all([
      fetch(`${baseUrl}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { cookie: raceCookie },
      }),
      fetch(`${baseUrl}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { cookie: raceCookie },
      }),
    ]);
    const raceStatuses = [cr1.status, cr2.status].sort((a, b) => a - b);
    // One wins or both detect conflict/reuse; NEVER two 200s!
    assert.equal(raceStatuses.filter((s) => s === 200).length <= 1, true);
    assert.equal(raceStatuses.includes(401), true);
    // After concurrent reuse detection, zero active sessions remain for the user
    const activeAfterRace = await RefreshSessionModel.countDocuments({
      userId: user.userId,
      revokedAt: null,
    });
    assert.equal(activeAfterRace, 0);

    // 4. DB failure during rotation rolls back atomically (leaves original session intact)
    const rollbackLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: user.email, password: user.password }),
    });
    const rollbackRawToken = extractRawRefreshCookieValue(rollbackLogin)!;
    const directAuthService = new AuthService({
      env: baseEnv,
      emailProvider,
      auditService: new AuditService({ connection: mongoose.connection }),
      connection: mongoose.connection,
    });
    await assert.rejects(
      () =>
        directAuthService.refresh(rollbackRawToken, {}, {
          beforeCommitHook: async () => {
            throw new Error('Simulated DB failure during refresh rotation');
          },
        }),
      /Simulated DB failure during refresh rotation/
    );
    const stillUnrevoked = await RefreshSessionModel.findOne({
      tokenHash: hashToken(rollbackRawToken),
      revokedAt: null,
    }).exec();
    assert.ok(stillUnrevoked);

    // 5. Expired refresh token is rejected without revoking another active device session
    const healthyLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: user.email, password: user.password }),
    });
    assert.equal(healthyLogin.status, 200);
    assert.equal(healthyLogin.headers.get('cache-control'), 'no-store');
    const healthyCookie = extractRefreshCookiePair(healthyLogin)!;

    const expiredRefreshRaw = `expired-refresh-${randomUUID()}`;
    await RefreshSessionModel.create({
      userId: user.userId,
      tokenFamilyId: randomUUID(),
      tokenHash: hashToken(expiredRefreshRaw),
      replacedByTokenHash: null,
      userAgent: 'test-agent',
      ipAddress: '127.0.0.1',
      familyExpiresAt: new Date(Date.now() - 60_000),
      expiresAt: new Date(Date.now() - 60_000),
      revokedAt: null,
      revokedReason: null,
    });
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/refresh`, {
          method: 'POST',
          headers: { cookie: `${REFRESH_COOKIE_NAME}=${expiredRefreshRaw}` },
        })
      ).status,
      401
    );
    // Healthy device session remains refreshable after expired token rejection
    const healthyRefreshRes = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { cookie: healthyCookie },
    });
    assert.equal(healthyRefreshRes.status, 200);
    const healthyRotatedCookie = extractRefreshCookiePair(healthyRefreshRes)!;

    // 6. Single-device Logout revokes ONLY that device family while preserving another device
    const deviceBLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: user.email, password: user.password }),
    });
    assert.equal(deviceBLogin.status, 200);
    const deviceBAccess = (
      (await deviceBLogin.json()) as { data: { token: { accessToken: string } } }
    ).data.token.accessToken;
    const deviceBCookie = extractRefreshCookiePair(deviceBLogin)!;

    const singleLogoutRes = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${deviceBAccess}`,
        cookie: deviceBCookie,
        origin: 'http://localhost:5173',
      },
    });
    assert.equal(singleLogoutRes.status, 200);
    // Healthy device A still refreshes cleanly after device B logged out
    const stillHealthyA = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { cookie: healthyRotatedCookie },
    });
    assert.equal(stillHealthyA.status, 200);
    // Presenting device B's logged-out cookie is rejected (401)
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/refresh`, {
          method: 'POST',
          headers: { cookie: deviceBCookie },
        })
      ).status,
      401
    );

    // 7. Logout-All revokes all sessions and invalidates access tokens immediately
    const logoutLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: user.email, password: user.password }),
    });
    const logoutAccess = (
      (await logoutLogin.json()) as { data: { token: { accessToken: string } } }
    ).data.token.accessToken;
    const logoutCookie = extractRefreshCookiePair(logoutLogin)!;

    const logoutAllRes = await fetch(`${baseUrl}/api/v1/auth/logout-all`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${logoutAccess}`,
        cookie: logoutCookie,
      },
    });
    assert.equal(logoutAllRes.status, 200);
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/me`, {
          headers: { authorization: `Bearer ${logoutAccess}` },
        })
      ).status,
      401
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/refresh`, {
          method: 'POST',
          headers: { cookie: logoutCookie },
        })
      ).status,
      401
    );
  });

  test('Password Recovery & Change Password: anti-enumeration, single-use/concurrent reset, session invalidation, wrong current password', async () => {
    const user = await registerAndVerifyUser('pwrecover', 'InitialPass#2026');

    // Forgot-password returns identical generic 200 for existing and unknown email
    const [fpExisting, fpUnknown] = await Promise.all([
      fetch(`${baseUrl}/api/v1/auth/forgot-password`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: user.email }),
      }),
      fetch(`${baseUrl}/api/v1/auth/forgot-password`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'nonexistent.user@example.com' }),
      }),
    ]);
    assert.equal(fpExisting.status, 200);
    assert.equal(fpUnknown.status, 200);
    assert.equal(
      ((await fpExisting.json()) as { data: { message: string } }).data.message,
      ((await fpUnknown.json()) as { data: { message: string } }).data.message
    );

    const resetToken = emailProvider.getLatestTokenFor(user.email);

    // Expired reset token rejected (400)
    const AuthTokenModel = getAuthTokenModel(mongoose.connection);
    const expiredResetRaw = `expired-reset-${randomUUID()}`;
    await AuthTokenModel.create({
      userId: user.userId,
      purpose: 'password_reset',
      email: user.email,
      tokenHash: hashToken(expiredResetRaw),
      expiresAt: new Date(Date.now() - 60_000),
      usedAt: null,
      revokedAt: null,
    });
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/reset-password`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            token: expiredResetRaw,
            newPassword: 'ExpiredResetPass#2026',
          }),
        })
      ).status,
      400
    );

    // Concurrent reset attempts -> strictly ONE 200 and ONE 400
    const [rs1, rs2] = await Promise.all([
      fetch(`${baseUrl}/api/v1/auth/reset-password`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          token: resetToken,
          newPassword: 'ResetNewPass#2026',
        }),
      }),
      fetch(`${baseUrl}/api/v1/auth/reset-password`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          token: resetToken,
          newPassword: 'ResetNewPass#2026',
        }),
      }),
    ]);
    assert.deepEqual([rs1.status, rs2.status].sort((a, b) => a - b), [200, 400]);

    // Old access token and old refresh token are BOTH invalidated!
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/me`, {
          headers: { authorization: `Bearer ${user.accessToken}` },
        })
      ).status,
      401
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/refresh`, {
          method: 'POST',
          headers: { cookie: user.refreshCookie },
        })
      ).status,
      401
    );

    // Sign in with new password, test wrong current password -> 401, then valid password change -> revokes sessions
    const loginNew = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: user.email,
        password: 'ResetNewPass#2026',
      }),
    });
    assert.equal(loginNew.status, 200);
    const newAccess = (
      (await loginNew.json()) as { data: { token: { accessToken: string } } }
    ).data.token.accessToken;
    const newCookie = extractRefreshCookiePair(loginNew)!;

    const wrongCurr = await fetch(`${baseUrl}/api/v1/users/me/password`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${newAccess}`,
      },
      body: JSON.stringify({
        currentPassword: 'WrongCurrentPass#1',
        newPassword: 'ChangedPass#2026',
      }),
    });
    assert.equal(wrongCurr.status, 401);

    const changed = await fetch(`${baseUrl}/api/v1/users/me/password`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${newAccess}`,
      },
      body: JSON.stringify({
        currentPassword: 'ResetNewPass#2026',
        newPassword: 'ChangedPass#2026',
      }),
    });
    assert.equal(changed.status, 200);

    // Sessions revoked after password change
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/me`, {
          headers: { authorization: `Bearer ${newAccess}` },
        })
      ).status,
      401
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/refresh`, {
          method: 'POST',
          headers: { cookie: newCookie },
        })
      ).status,
      401
    );
  });

  test('Profile & Saved Addresses: allowlist updates, mass-assignment block, CRUD, cross-user IDOR denial, and single-default concurrency safety', async () => {
    const userA = await registerAndVerifyUser('profilea');
    const userB = await registerAndVerifyUser('profileb');

    // Mass-assignment attempt rejected (400)
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/users/me`, {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userA.accessToken}`,
          },
          body: JSON.stringify({ firstName: 'Legit', roles: ['admin'] }),
        })
      ).status,
      400
    );

    // Valid profile update
    const updRes = await fetch(`${baseUrl}/api/v1/users/me`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${userA.accessToken}`,
      },
      body: JSON.stringify({
        firstName: 'UpdatedAda',
        phone: '+201001234567',
        preferredLanguage: 'ar',
      }),
    });
    assert.equal(updRes.status, 200);
    const updBody = (await updRes.json()) as {
      data: { firstName: string; preferredLanguage: string; passwordHash?: string };
    };
    assert.equal(updBody.data.firstName, 'UpdatedAda');
    assert.equal(updBody.data.preferredLanguage, 'ar');
    assert.equal(updBody.data.passwordHash, undefined);

    // Address CRUD + single-default invariant
    const addr1Res = await fetch(`${baseUrl}/api/v1/users/me/addresses`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${userA.accessToken}`,
      },
      body: JSON.stringify({
        label: 'Home',
        recipientName: 'Ada Lovelace',
        phone: '+201001234567',
        line1: '10 Nile Corniche',
        city: 'Cairo',
        state: 'Cairo',
        country: 'Egypt',
      }),
    });
    assert.equal(addr1Res.status, 201);
    const addr1 = (
      (await addr1Res.json()) as { data: { id: string; isDefault: boolean } }
    ).data;
    assert.equal(addr1.isDefault, true);

    const addr2Res = await fetch(`${baseUrl}/api/v1/users/me/addresses`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${userA.accessToken}`,
      },
      body: JSON.stringify({
        label: 'Lab',
        recipientName: 'Ada Lovelace',
        phone: '+201001234567',
        line1: '20 Smart Village',
        city: 'Giza',
        state: 'Giza',
        country: 'Egypt',
        isDefault: true,
      }),
    });
    assert.equal(addr2Res.status, 201);
    const addr2 = (
      (await addr2Res.json()) as { data: { id: string; isDefault: boolean } }
    ).data;
    assert.equal(addr2.isDefault, true);

    // Cross-user IDOR denied (userB cannot read, update, or delete userA's address!)
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/users/me/addresses/${addr1.id}`, {
          headers: { authorization: `Bearer ${userB.accessToken}` },
        })
      ).status,
      404
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/users/me/addresses/${addr1.id}`, {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${userB.accessToken}`,
          },
          body: JSON.stringify({ label: 'Stolen' }),
        })
      ).status,
      404
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/users/me/addresses/${addr1.id}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${userB.accessToken}` },
        })
      ).status,
      404
    );

    // Concurrent default-address updates must BOTH succeed (200) and leave strictly ONE default in DB
    const [concPatch1, concPatch2] = await Promise.all([
      fetch(`${baseUrl}/api/v1/users/me/addresses/${addr1.id}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${userA.accessToken}`,
        },
        body: JSON.stringify({ isDefault: true }),
      }),
      fetch(`${baseUrl}/api/v1/users/me/addresses/${addr2.id}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${userA.accessToken}`,
        },
        body: JSON.stringify({ isDefault: true }),
      }),
    ]);
    assert.equal(concPatch1.status, 200);
    assert.equal(concPatch2.status, 200);

    // Concurrent creation of default addresses must BOTH succeed (201) and leave strictly ONE default in DB
    const [concCreate1, concCreate2] = await Promise.all([
      fetch(`${baseUrl}/api/v1/users/me/addresses`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${userA.accessToken}`,
        },
        body: JSON.stringify({
          label: 'Workshop A',
          recipientName: 'Ada Lovelace',
          phone: '+201001234567',
          line1: '30 Robotics Park',
          city: 'Cairo',
          state: 'Cairo',
          country: 'Egypt',
          isDefault: true,
        }),
      }),
      fetch(`${baseUrl}/api/v1/users/me/addresses`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${userA.accessToken}`,
        },
        body: JSON.stringify({
          label: 'Workshop B',
          recipientName: 'Ada Lovelace',
          phone: '+201001234567',
          line1: '40 Maker Space',
          city: 'Alexandria',
          state: 'Alexandria',
          country: 'Egypt',
          isDefault: true,
        }),
      }),
    ]);
    assert.equal(concCreate1.status, 201);
    assert.equal(concCreate2.status, 201);

    const listRes = await fetch(`${baseUrl}/api/v1/users/me/addresses`, {
      headers: { authorization: `Bearer ${userA.accessToken}` },
    });
    const listData = (
      (await listRes.json()) as { data: Array<{ id: string; isDefault: boolean }> }
    ).data;
    assert.equal(listData.length, 4);
    assert.equal(listData.filter((a) => a.isDefault).length, 1);

    // Verify persisted DB invariant directly
    const UserModel = getUserModel(mongoose.connection);
    const persistedUserA = await UserModel.findById(userA.userId).lean().exec();
    assert.equal(persistedUserA?.addresses.length, 4);
    assert.equal(
      persistedUserA?.addresses.filter((a) => a.isDefault).length,
      1
    );

    // Deleting current default promotes a remaining address to default
    const currentDefault = listData.find((a) => a.isDefault)!;
    const delRes = await fetch(
      `${baseUrl}/api/v1/users/me/addresses/${currentDefault.id}`,
      {
        method: 'DELETE',
        headers: { authorization: `Bearer ${userA.accessToken}` },
      }
    );
    assert.equal(delRes.status, 200);

    const afterDel = (
      (await (
        await fetch(`${baseUrl}/api/v1/users/me/addresses`, {
          headers: { authorization: `Bearer ${userA.accessToken}` },
        })
      ).json()) as { data: Array<{ isDefault: boolean }> }
    ).data;
    assert.equal(afterDel.length, 3);
    assert.equal(afterDel.filter((a) => a.isDefault).length, 1);
  });

  test('Administrative User Management, Roles & Append-Only Audit Logs: RBAC, last-admin protection, session revocation, and immutability', async () => {
    const adminEmail = `root.admin.${randomUUID().slice(0, 6)}@example.com`;
    const adminPass = 'RootAdminStrongPass#2026';

    const seeded = await seedInitialAdmin(
      {
        confirm: true,
        email: adminEmail,
        password: adminPass,
        firstName: 'Root',
        lastName: 'Admin',
      },
      { connection: mongoose.connection }
    );

    const adminLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: adminEmail, password: adminPass }),
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = (
      (await adminLogin.json()) as { data: { token: { accessToken: string } } }
    ).data.token.accessToken;

    const regularUser = await registerAndVerifyUser('manageduser');

    // Non-admin denied (403) on admin endpoints & audit logs
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/users`, {
          headers: { authorization: `Bearer ${regularUser.accessToken}` },
        })
      ).status,
      403
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/users/${regularUser.userId}/roles`, {
          method: 'PUT',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${regularUser.accessToken}`,
          },
          body: JSON.stringify({ roles: ['admin'] }),
        })
      ).status,
      403
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/admin/audit-logs`, {
          headers: { authorization: `Bearer ${regularUser.accessToken}` },
        })
      ).status,
      403
    );

    // Admin lists & searches users with bounded pagination
    const listRes = await fetch(
      `${baseUrl}/api/v1/users?q=${encodeURIComponent(regularUser.email)}&page=1&limit=10`,
      { headers: { authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(listRes.status, 200);
    const listBody = (await listRes.json()) as {
      data: Array<{ id: string; passwordHash?: string }>;
      meta: { pagination: { total: number } };
    };
    assert.equal(listBody.data.length, 1);
    assert.equal(listBody.data[0]!.id, regularUser.userId);
    assert.equal(listBody.data[0]!.passwordHash, undefined);
    assert.equal(listBody.meta.pagination.total, 1);

    // Admin GET /users/:id & PATCH /users/:id + concurrent admin updates
    const getOneRes = await fetch(`${baseUrl}/api/v1/users/${regularUser.userId}`, {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(getOneRes.status, 200);
    const getOneRaw = await getOneRes.text();
    assert.equal(getOneRaw.includes('passwordHash'), false);

    const [adminPatch1, adminPatch2] = await Promise.all([
      fetch(`${baseUrl}/api/v1/users/${regularUser.userId}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ firstName: 'AdminEditedOne' }),
      }),
      fetch(`${baseUrl}/api/v1/users/${regularUser.userId}`, {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ lastName: 'AdminEditedTwo' }),
      }),
    ]);
    assert.equal(adminPatch1.status, 200);
    assert.equal(adminPatch2.status, 200);
    const afterConcurrentAdminPatch = (
      (await (
        await fetch(`${baseUrl}/api/v1/users/${regularUser.userId}`, {
          headers: { authorization: `Bearer ${adminToken}` },
        })
      ).json()) as { data: { firstName: string; lastName: string } }
    ).data;
    assert.equal(afterConcurrentAdminPatch.firstName, 'AdminEditedOne');
    assert.equal(afterConcurrentAdminPatch.lastName, 'AdminEditedTwo');

    // Admin cannot bypass mandatory email verification by activating a pending_verification user
    const unverifiedEmail = `unver.admin.${randomUUID().slice(0, 6)}@example.com`;
    const unverReg = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: unverifiedEmail,
        password: 'ValidPassword123',
        firstName: 'Pending',
        lastName: 'User',
      }),
    });
    assert.equal(unverReg.status, 201);
    const unverUserId = (
      (await unverReg.json()) as { data: { user: { id: string } } }
    ).data.user.id;
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/users/${unverUserId}/status`, {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ status: 'active' }),
        })
      ).status,
      422
    );

    // Last-admin protection: cannot suspend or demote the sole active Admin
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/users/${seeded.adminUserId}/status`, {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ status: 'suspended' }),
        })
      ).status,
      422
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/users/${seeded.adminUserId}/roles`, {
          method: 'PUT',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ roles: ['student'] }),
        })
      ).status,
      422
    );

    // Invalid guest role rejected (400)
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/users/${regularUser.userId}/roles`, {
          method: 'PUT',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ roles: ['guest'] }),
        })
      ).status,
      400
    );

    // Admin assigns instructor role -> revokes regularUser's existing access & refresh tokens!
    const roleAssignRes = await fetch(
      `${baseUrl}/api/v1/users/${regularUser.userId}/roles`,
      {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ roles: ['instructor', 'student', 'customer'] }),
      }
    );
    assert.equal(roleAssignRes.status, 200);
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/me`, {
          headers: { authorization: `Bearer ${regularUser.accessToken}` },
        })
      ).status,
      401
    );

    // Admin suspends user -> user cannot log in
    const suspendRes = await fetch(
      `${baseUrl}/api/v1/users/${regularUser.userId}/status`,
      {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ status: 'suspended', reason: 'Policy violation' }),
      }
    );
    assert.equal(suspendRes.status, 200);
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/auth/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            email: regularUser.email,
            password: regularUser.password,
          }),
        })
      ).status,
      403
    );

    // Roles management: list roles & block removing CORE_ADMIN_PERMISSIONS or escalating student
    const rolesListRes = await fetch(`${baseUrl}/api/v1/roles`, {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(rolesListRes.status, 200);

    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/roles/admin/permissions`, {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ permissions: [PERMISSIONS.COURSES_READ_PUBLIC] }),
        })
      ).status,
      422
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/roles/student/permissions`, {
          method: 'PATCH',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({
            permissions: [
              PERMISSIONS.ENROLLMENTS_READ_OWN,
              CORE_ADMIN_PERMISSIONS[0],
            ],
          }),
        })
      ).status,
      422
    );

    // Audit logs: queryable by Admin, contain zero passwords/tokens/hashes, and strictly append-only!
    const auditRes = await fetch(
      `${baseUrl}/api/v1/admin/audit-logs?action=roles.assign`,
      { headers: { authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(auditRes.status, 200);
    const auditRaw = await auditRes.text();
    assert.equal(auditRaw.includes(adminPass), false);
    assert.equal(auditRaw.includes('$argon2id$'), false);
    const auditBody = JSON.parse(auditRaw) as {
      data: Array<{ action: string; resourceId: string }>;
    };
    assert.ok(
      auditBody.data.some(
        (entry) =>
          entry.action === 'roles.assign' &&
          entry.resourceId === regularUser.userId
      )
    );

    const AuditLogModel = getAuditLogModel(mongoose.connection);
    await assert.rejects(
      () => AuditLogModel.updateOne({}, { $set: { action: 'tampered' } }).exec(),
      /append-only/i
    );
    await assert.rejects(
      () => AuditLogModel.deleteMany({}).exec(),
      /append-only/i
    );
  });
});
