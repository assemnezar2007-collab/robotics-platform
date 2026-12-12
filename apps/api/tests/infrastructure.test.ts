import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import test, { describe } from 'node:test';
import { z } from 'zod';
import { API_ERROR_CODES } from '@robotics-platform/shared';
import { createApp } from '../src/app.js';
import { parseEnv, type AppEnv } from '../src/config/env.js';
import type { RedisClientLike } from '../src/config/redis.js';
import { ApplicationError, NotFoundError } from '../src/errors/index.js';
import { createLogger } from '../src/logger/logger.js';
import { validateRequest } from '../src/middleware/validate.middleware.js';
import { sendSuccess } from '../src/types/api-response.js';

function createUnitTestRedisStub(): RedisClientLike {
  const counts = new Map<string, number>();
  const stub: RedisClientLike = {
    status: 'ready',
    async connect() {},
    async ping() {
      return 'PONG';
    },
    async quit() {
      return 'OK';
    },
    disconnect() {},
    async call(command, ...args) {
      const cmd = command.toUpperCase();
      if (cmd === 'SCRIPT') {
        return 'stub-sha1';
      }
      if (cmd === 'EVALSHA') {
        const key = String(args[2] ?? 'k');
        const windowMs = Number(args[3] ?? 60_000);
        const next = (counts.get(key) ?? 0) + 1;
        counts.set(key, next);
        return [next, windowMs];
      }
      return 'OK';
    },
    on() {
      return stub;
    },
  };
  return stub;
}

async function withServer<T>(
  app: ReturnType<typeof createApp>,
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

const VALID_PROD_ENV = {
  NODE_ENV: 'production',
  PORT: '8080',
  LOG_LEVEL: 'warn',
  CORS_ORIGINS: 'https://app.example.com, https://admin.example.com',
  TRUST_PROXY: 'true',
  MONGODB_URI: 'mongodb+srv://cluster.example.net/robotics_platform',
  REDIS_URL: 'rediss://cache.example.net:6380',
  APP_WEB_URL: 'https://app.example.com',
  JWT_ACCESS_SECRET: 'a-very-strong-production-secret-key-at-least-32-chars',
  SMTP_HOST: 'smtp.example.net',
  SMTP_PORT: '587',
};

describe('Environment configuration (parseEnv)', () => {
  test('provides safe defaults in development', () => {
    const env = parseEnv({});
    assert.equal(env.nodeEnv, 'development');
    assert.equal(env.port, 4000);
    assert.equal(env.logLevel, 'debug');
    assert.deepEqual(env.corsOrigins, [
      'http://localhost:5173',
      'http://127.0.0.1:5173',
    ]);
    assert.equal(env.trustProxy, false);
    assert.equal(
      env.mongodbUri,
      'mongodb://127.0.0.1:27017/robotics_platform?replicaSet=rs0&directConnection=true'
    );
    assert.equal(env.redisUrl, 'redis://127.0.0.1:6379');
    assert.equal(env.appWebUrl, 'http://localhost:5173');
    assert.equal(env.usingDefaultJwtSecret, true);
    assert.equal(env.jwtAccessTtl, '15m');
    assert.equal(env.refreshTokenTtlDays, 7);
    assert.equal(env.refreshFamilyMaxDays, 30);
    assert.equal(env.cookieSameSite, 'lax');
    assert.equal(env.smtpHost, '127.0.0.1');
    assert.equal(env.smtpPort, 1025);
    assert.equal(env.isDevelopment, true);
    assert.equal(env.isProduction, false);
  });

  test('accepts valid explicit production configuration', () => {
    const env = parseEnv(VALID_PROD_ENV);
    assert.equal(env.nodeEnv, 'production');
    assert.equal(env.port, 8080);
    assert.equal(env.logLevel, 'warn');
    assert.deepEqual(env.corsOrigins, [
      'https://app.example.com',
      'https://admin.example.com',
    ]);
    assert.equal(env.trustProxy, true);
    assert.equal(env.usingDefaultJwtSecret, false);
    assert.equal(env.smtpPort, 587);
    assert.equal(env.isProduction, true);
  });

  test('rejects malformed PORT values', () => {
    for (const badPort of ['4000abc', '4000.5', '0', '-1', '65536', '04000']) {
      assert.throws(
        () => parseEnv({ PORT: badPort }),
        /Invalid environment configuration[\s\S]*PORT/,
        `Expected PORT="${badPort}" to fail validation`
      );
    }
  });

  test('rejects invalid NODE_ENV and LOG_LEVEL', () => {
    assert.throws(() => parseEnv({ NODE_ENV: 'staging' }), /NODE_ENV/);
    assert.throws(() => parseEnv({ LOG_LEVEL: 'verbose' }), /LOG_LEVEL/);
  });

  test('requires explicit non-wildcard CORS_ORIGINS in production', () => {
    assert.throws(
      () => parseEnv({ ...VALID_PROD_ENV, CORS_ORIGINS: '' }),
      /CORS_ORIGINS is required in production/
    );
    assert.throws(
      () => parseEnv({ ...VALID_PROD_ENV, CORS_ORIGINS: '*' }),
      /Wildcard "\*" is not permitted/
    );
    assert.throws(
      () =>
        parseEnv({
          ...VALID_PROD_ENV,
          CORS_ORIGINS: 'https://app.example.com/some-path',
        }),
      /Invalid origin in CORS_ORIGINS/
    );
  });

  test('validates MONGODB_URI, REDIS_URL, JWT_ACCESS_SECRET, SMTP, and refresh TTL bounds', () => {
    assert.throws(
      () => parseEnv({ ...VALID_PROD_ENV, MONGODB_URI: '' }),
      /MONGODB_URI is required in production/
    );
    assert.throws(
      () => parseEnv({ MONGODB_URI: 'http://127.0.0.1:27017/db' }),
      /MONGODB_URI must be a valid mongodb/
    );
    assert.throws(
      () => parseEnv({ ...VALID_PROD_ENV, REDIS_URL: '' }),
      /REDIS_URL is required in production/
    );
    assert.throws(
      () => parseEnv({ REDIS_URL: 'http://127.0.0.1:6379' }),
      /REDIS_URL must be a valid redis/
    );
    assert.throws(
      () => parseEnv({ ...VALID_PROD_ENV, JWT_ACCESS_SECRET: '' }),
      /JWT_ACCESS_SECRET is required in production/
    );
    assert.throws(
      () => parseEnv({ JWT_ACCESS_SECRET: 'too-short-secret' }),
      /JWT_ACCESS_SECRET must be at least 32 characters/
    );
    assert.throws(
      () =>
        parseEnv({
          REFRESH_TOKEN_TTL_DAYS: '30',
          REFRESH_FAMILY_MAX_DAYS: '7',
        }),
      /REFRESH_FAMILY_MAX_DAYS must be greater than or equal/
    );
    assert.throws(
      () => parseEnv({ SMTP_PORT: '70000' }),
      /SMTP_PORT must be a valid integer/
    );
    assert.throws(
      () => parseEnv({ SMTP_USER: 'only-user' }),
      /SMTP_USER and SMTP_PASS/
    );
  });
});

describe('Structured logger redaction', () => {
  test('emits ISO timestamp and redacts sensitive fields', () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk, _enc, cb) {
        lines.push(chunk.toString('utf8'));
        cb();
      },
    });

    const logger = createLogger({ nodeEnv: 'production', logLevel: 'info' }, sink);
    logger.info(
      {
        password: 'super-secret-password',
        token: 'jwt-secret-token',
        req: {
          headers: {
            authorization: 'Bearer abc.def.ghi',
            cookie: 'refresh_token=xyz',
          },
        },
        safeField: 'visible',
      },
      'Redaction test'
    );

    assert.equal(lines.length, 1);
    const parsed = JSON.parse(lines[0]!) as Record<string, unknown>;
    assert.equal(parsed.service, 'api');
    assert.equal(parsed.env, 'production');
    assert.equal(typeof parsed.time, 'string');
    assert.equal(parsed.password, '[REDACTED]');
    assert.equal(parsed.token, '[REDACTED]');
    assert.equal(parsed.safeField, 'visible');
    const reqObj = parsed.req as { headers: Record<string, string> };
    assert.equal(reqObj.headers.authorization, '[REDACTED]');
    assert.equal(reqObj.headers.cookie, '[REDACTED]');
  });
});

describe('HTTP infrastructure, security headers, CORS, errors, and validation', () => {
  const prodEnv: AppEnv = parseEnv({
    ...VALID_PROD_ENV,
    LOG_LEVEL: 'silent',
    CORS_ORIGINS: 'https://app.example.com',
  });

  const devEnv: AppEnv = parseEnv({
    NODE_ENV: 'development',
    LOG_LEVEL: 'silent',
  });

  test('health endpoints preserve legacy /api/health and expose versioned /api/v1/health/live', async () => {
    const app = createApp({ env: prodEnv });

    await withServer(app, async (baseUrl) => {
      const legacy = await fetch(`${baseUrl}/api/health`);
      assert.equal(legacy.status, 200);
      assert.equal(legacy.headers.get('x-powered-by'), null);
      assert.ok(legacy.headers.get('x-request-id'));
      const legacyBody = (await legacy.json()) as Record<string, unknown>;
      assert.equal(legacyBody.status, 'ok');
      assert.equal(legacyBody.service, 'api');
      assert.equal(typeof legacyBody.timestamp, 'string');

      const v1 = await fetch(`${baseUrl}/api/v1/health/live`, {
        headers: { 'X-Request-Id': 'req-custom-123' },
      });
      assert.equal(v1.status, 200);
      assert.equal(v1.headers.get('x-request-id'), 'req-custom-123');
      const v1Body = (await v1.json()) as {
        success: boolean;
        data: { status: string; service: string; timestamp: string };
        meta: { requestId: string };
      };
      assert.equal(v1Body.success, true);
      assert.equal(v1Body.data.status, 'ok');
      assert.equal(v1Body.data.service, 'api');
      assert.equal(v1Body.meta.requestId, 'req-custom-123');
    });
  });

  test('sets Helmet security headers and strips x-powered-by', async () => {
    const app = createApp({ env: prodEnv });

    await withServer(app, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/health`);
      assert.equal(res.headers.get('x-powered-by'), null);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.ok(res.headers.get('content-security-policy'));
      assert.ok(res.headers.get('referrer-policy'));
    });
  });

  test('enforces strict CORS allowlist without wildcard origins', async () => {
    const app = createApp({ env: prodEnv });

    await withServer(app, async (baseUrl) => {
      const allowed = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://app.example.com' },
      });
      assert.equal(allowed.status, 200);
      assert.equal(
        allowed.headers.get('access-control-allow-origin'),
        'https://app.example.com'
      );
      assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true');

      const blocked = await fetch(`${baseUrl}/api/health`, {
        headers: { Origin: 'https://evil.example.com' },
      });
      assert.equal(blocked.status, 403);
      assert.equal(blocked.headers.get('access-control-allow-origin'), null);
      const blockedBody = (await blocked.json()) as {
        success: boolean;
        error: { code: string };
      };
      assert.equal(blockedBody.success, false);
      assert.equal(blockedBody.error.code, API_ERROR_CODES.CORS_NOT_ALLOWED);
    });
  });

  test('handles 404, operational ApplicationError, malformed JSON, and prod vs dev stack traces', async () => {
    const unitRedis = createUnitTestRedisStub();
    const prodApp = createApp({
      env: prodEnv,
      rateLimit: {
        getRedisClient: () => unitRedis,
      },
      registerRoutes(app) {
        app.get('/api/v1/_test/custom-error', () => {
          throw new ApplicationError('Custom conflict', 409, 'TEST_CONFLICT');
        });
        app.get('/api/v1/_test/not-found', () => {
          throw new NotFoundError('Item does not exist');
        });
        app.get('/api/v1/_test/crash', () => {
          throw new Error('Sensitive internal DB password leak');
        });
      },
    });

    await withServer(prodApp, async (baseUrl) => {
      const unknown = await fetch(`${baseUrl}/api/v1/does-not-exist`);
      assert.equal(unknown.status, 404);
      const unknownBody = (await unknown.json()) as {
        success: boolean;
        error: { code: string; stack?: string };
        meta: { requestId: string };
      };
      assert.equal(unknownBody.success, false);
      assert.equal(unknownBody.error.code, API_ERROR_CODES.RESOURCE_NOT_FOUND);
      assert.equal(unknownBody.error.stack, undefined);
      assert.ok(unknownBody.meta.requestId);

      const custom = await fetch(`${baseUrl}/api/v1/_test/custom-error`);
      assert.equal(custom.status, 409);
      const customBody = (await custom.json()) as {
        error: { code: string; message: string };
      };
      assert.equal(customBody.error.code, 'TEST_CONFLICT');
      assert.equal(customBody.error.message, 'Custom conflict');

      const notFound = await fetch(`${baseUrl}/api/v1/_test/not-found`);
      assert.equal(notFound.status, 404);

      const crash = await fetch(`${baseUrl}/api/v1/_test/crash`);
      assert.equal(crash.status, 500);
      const crashBody = (await crash.json()) as {
        success: boolean;
        error: { code: string; message: string; stack?: string };
      };
      assert.equal(crashBody.success, false);
      assert.equal(crashBody.error.code, API_ERROR_CODES.INTERNAL_SERVER_ERROR);
      assert.equal(crashBody.error.message, 'An unexpected error occurred');
      assert.equal(crashBody.error.stack, undefined);

      const badJson = await fetch(`${baseUrl}/api/v1/health/live`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{ invalid json',
      });
      assert.equal(badJson.status, 400);
      const badJsonBody = (await badJson.json()) as {
        error: { code: string; message: string };
      };
      assert.equal(badJsonBody.error.code, API_ERROR_CODES.BAD_REQUEST);
      assert.equal(badJsonBody.error.message, 'Invalid JSON payload');
    });

    const devApp = createApp({
      env: devEnv,
      registerRoutes(app) {
        app.get('/api/v1/_test/crash', () => {
          throw new Error('Development diagnostic failure');
        });
      },
    });

    await withServer(devApp, async (baseUrl) => {
      const crash = await fetch(`${baseUrl}/api/v1/_test/crash`);
      assert.equal(crash.status, 500);
      const crashBody = (await crash.json()) as {
        error: { stack?: string };
      };
      assert.equal(typeof crashBody.error.stack, 'string');
      assert.ok(crashBody.error.stack!.includes('Development diagnostic failure'));
    });
  });

  test('validates body, params, and query cleanly via Zod middleware (Express 5 compatible)', async () => {
    const unitRedis = createUnitTestRedisStub();
    const app = createApp({
      env: prodEnv,
      rateLimit: {
        getRedisClient: () => unitRedis,
      },
      registerRoutes(expressApp) {
        expressApp.post(
          '/api/v1/_test/echo/:id',
          validateRequest({
            params: z.object({ id: z.string().regex(/^\d+$/, 'id must be numeric') }),
            query: z.object({
              page: z.coerce.number().int().min(1).default(1),
            }),
            body: z
              .object({
                label: z.string().trim().min(2),
              })
              .strict(),
          }),
          (req, res) => {
            sendSuccess(res, {
              params: req.validated?.params,
              query: req.validated?.query,
              body: req.validated?.body,
            });
          }
        );
      },
    });

    await withServer(app, async (baseUrl) => {
      const invalid = await fetch(`${baseUrl}/api/v1/_test/echo/abc?page=0`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: 'x', extra: true }),
      });
      assert.equal(invalid.status, 400);
      const invalidBody = (await invalid.json()) as {
        success: boolean;
        error: { code: string; details?: Array<{ field?: string; issue: string }> };
      };
      assert.equal(invalidBody.success, false);
      assert.equal(invalidBody.error.code, API_ERROR_CODES.VALIDATION_ERROR);
      assert.ok(Array.isArray(invalidBody.error.details));
      const fields = invalidBody.error.details!.map((d) => d.field);
      assert.ok(fields.includes('params.id'));
      assert.ok(fields.includes('query.page'));
      assert.ok(fields.includes('body.label'));

      const valid = await fetch(`${baseUrl}/api/v1/_test/echo/42?page=3`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: '  ESP32  ' }),
      });
      assert.equal(valid.status, 200);
      const validBody = (await valid.json()) as {
        success: boolean;
        data: {
          params: { id: string };
          query: { page: number };
          body: { label: string };
        };
      };
      assert.equal(validBody.success, true);
      assert.deepEqual(validBody.data, {
        params: { id: '42' },
        query: { page: 3 },
        body: { label: 'ESP32' },
      });
    });
  });
});
