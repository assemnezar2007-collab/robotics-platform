import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import test, { after, afterEach, before, describe } from 'node:test';
import mongoose from 'mongoose';
import {
  ALL_ROLES,
  API_ERROR_CODES,
  CORE_ADMIN_PERMISSIONS,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  type AssignableRole,
  type Permission,
} from '@robotics-platform/shared';
import { createApp } from '../src/app.js';
import {
  allPolicies,
  anyPolicy,
  createAuthContext,
  evaluateAccess,
  requireOwnershipOrAnyPermission,
  requireResourceAttribute,
} from '../src/authorization/index.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { parseEnv } from '../src/config/env.js';
import {
  connectRedis,
  disconnectRedis,
  getRedisClient,
  type RedisClientLike,
} from '../src/config/redis.js';
import { createLogger } from '../src/logger/logger.js';
import { createRateLimiter } from '../src/middleware/rate-limit.middleware.js';
import {
  requireAbacPolicy,
  requireAllPermissions,
  requireAnyPermission,
  requireAuth,
  requireRole,
} from '../src/middleware/rbac.middleware.js';
import { getRoleModel } from '../src/modules/roles/role.model.js';
import { getUserModel } from '../src/modules/users/user.model.js';
import {
  AdminSeedError,
  parseAdminSeedConfig,
  readAdminSeedInputFromEnv,
  seedInitialAdmin,
} from '../src/seeds/admin.seed.js';
import { verifyPassword } from '../src/utils/crypto.js';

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

function buildIsolatedTestMongoUri(baseUri: string, testDbName: string): string {
  const parsed = new URL(baseUri);
  parsed.pathname = `/${testDbName}`;
  return parsed.toString();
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

describe('RBAC Authorization Middleware & AuthContext (unit)', () => {
  const testEnv = parseEnv({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });

  test('validates AuthContext, rejects guest/unknown roles, and resolves multi-role permission union', () => {
    const multiRole = createAuthContext({
      userId: 'user-1',
      roles: ['student', 'customer'],
      tokenVersion: 0,
      jti: 'jti-1',
    });
    assert.ok(multiRole);
    assert.deepEqual(multiRole.roles, ['student', 'customer']);
    assert.ok(multiRole.permissions.includes(PERMISSIONS.ENROLLMENTS_READ_OWN));
    assert.ok(multiRole.permissions.includes(PERMISSIONS.ORDERS_READ_OWN));
    assert.equal(
      multiRole.permissions.includes(PERMISSIONS.USERS_ROLES_ASSIGN),
      false
    );

    // Guests are strictly anonymous and cannot become authenticated users
    assert.equal(
      createAuthContext({ userId: 'u1', roles: ['guest'], tokenVersion: 0 }),
      null
    );
    assert.equal(
      createAuthContext({
        userId: 'u1',
        roles: ['student', 'guest'],
        tokenVersion: 0,
      }),
      null
    );
    assert.equal(
      createAuthContext({
        userId: 'u1',
        roles: ['superadmin'],
        tokenVersion: 0,
      }),
      null
    );
    assert.equal(
      createAuthContext({ userId: '', roles: ['student'], tokenVersion: 0 }),
      null
    );
    assert.equal(
      createAuthContext({ userId: 'u1', roles: [], tokenVersion: 0 }),
      null
    );
  });

  test('enforces single-role, multi-role, all/any permissions, default-deny, and 401/403 API error envelopes', async () => {
    const testUsers: Record<string, ReturnType<typeof createAuthContext>> = {
      student: createAuthContext({
        userId: 'u-student',
        roles: ['student'],
        tokenVersion: 0,
      }),
      studentCustomer: createAuthContext({
        userId: 'u-both',
        roles: ['student', 'customer'],
        tokenVersion: 0,
      }),
      instructor: createAuthContext({
        userId: 'u-inst',
        roles: ['instructor'],
        tokenVersion: 0,
      }),
      admin: createAuthContext({
        userId: 'u-admin',
        roles: ['admin'],
        tokenVersion: 0,
      }),
    };

    const app = createApp({
      env: testEnv,
      registerRoutes(expressApp) {
        // Test-only harness injecting server-side auth context by test key (never client roles)
        expressApp.use('/_test/rbac', (req, _res, next) => {
          const actorKey = req.header('x-test-actor');
          if (actorKey && actorKey in testUsers) {
            const ctx = testUsers[actorKey];
            if (ctx) {
              req.auth = ctx;
            }
          } else if (actorKey === 'corrupt-guest') {
            req.auth = {
              userId: 'u-guest',
              roles: ['guest' as AssignableRole],
              permissions: [PERMISSIONS.USERS_ROLES_ASSIGN],
              tokenVersion: 0,
            };
          }
          next();
        });

        expressApp.get('/_test/rbac/auth-only', requireAuth(), (_req, res) => {
          res.json({ ok: true });
        });
        expressApp.get(
          '/_test/rbac/admin-role',
          requireRole('admin'),
          (_req, res) => {
            res.json({ ok: true });
          }
        );
        expressApp.get(
          '/_test/rbac/all-perms',
          requireAllPermissions(
            PERMISSIONS.ENROLLMENTS_READ_OWN,
            PERMISSIONS.ORDERS_READ_OWN
          ),
          (_req, res) => {
            res.json({ ok: true });
          }
        );
        expressApp.get(
          '/_test/rbac/any-perm',
          requireAnyPermission(
            PERMISSIONS.COURSES_CREATE,
            PERMISSIONS.COURSES_PUBLISH
          ),
          (_req, res) => {
            res.json({ ok: true });
          }
        );
        expressApp.get(
          '/_test/rbac/unknown-perm',
          requireAllPermissions('nonexistent:perm' as Permission),
          (_req, res) => {
            res.json({ ok: true });
          }
        );
        expressApp.get(
          '/_test/rbac/empty-roles',
          requireRole(),
          (_req, res) => {
            res.json({ ok: true });
          }
        );
        expressApp.post(
          '/_test/rbac/ignore-client-roles',
          requireRole('admin'),
          (_req, res) => {
            res.json({ ok: true });
          }
        );
      },
    });

    await withServer(app, async (baseUrl) => {
      // 1. Missing identity -> 401 UNAUTHORIZED
      const unauth = await fetch(`${baseUrl}/_test/rbac/auth-only`);
      assert.equal(unauth.status, 401);
      const unauthBody = (await unauth.json()) as {
        success: boolean;
        error: { code: string };
      };
      assert.equal(unauthBody.success, false);
      assert.equal(unauthBody.error.code, API_ERROR_CODES.UNAUTHORIZED);

      // 2. Corrupted guest identity -> 401 UNAUTHORIZED (ignores tampered permissions array)
      const guestAttempt = await fetch(`${baseUrl}/_test/rbac/auth-only`, {
        headers: { 'x-test-actor': 'corrupt-guest' },
      });
      assert.equal(guestAttempt.status, 401);

      // 3. Single role check: student denied 403, admin allowed 200
      const studentAdmin = await fetch(`${baseUrl}/_test/rbac/admin-role`, {
        headers: { 'x-test-actor': 'student' },
      });
      assert.equal(studentAdmin.status, 403);
      const forbiddenBody = (await studentAdmin.json()) as {
        success: boolean;
        error: { code: string };
      };
      assert.equal(forbiddenBody.success, false);
      assert.equal(forbiddenBody.error.code, API_ERROR_CODES.FORBIDDEN);

      assert.equal(
        (
          await fetch(`${baseUrl}/_test/rbac/admin-role`, {
            headers: { 'x-test-actor': 'admin' },
          })
        ).status,
        200
      );

      // 4. Multi-role permission union + all-required permissions
      assert.equal(
        (
          await fetch(`${baseUrl}/_test/rbac/all-perms`, {
            headers: { 'x-test-actor': 'studentCustomer' },
          })
        ).status,
        200
      );

      // 5. Any-required permission: instructor has COURSES_CREATE, student has neither
      assert.equal(
        (
          await fetch(`${baseUrl}/_test/rbac/any-perm`, {
            headers: { 'x-test-actor': 'instructor' },
          })
        ).status,
        200
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/_test/rbac/any-perm`, {
            headers: { 'x-test-actor': 'student' },
          })
        ).status,
        403
      );

      // 6. Unknown permission & empty role requirement fail closed (403) even for Admin
      assert.equal(
        (
          await fetch(`${baseUrl}/_test/rbac/unknown-perm`, {
            headers: { 'x-test-actor': 'admin' },
          })
        ).status,
        403
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/_test/rbac/empty-roles`, {
            headers: { 'x-test-actor': 'admin' },
          })
        ).status,
        403
      );

      // 7. Client-supplied roles in headers/body/query are completely ignored
      const spoofed = await fetch(
        `${baseUrl}/_test/rbac/ignore-client-roles?roles=admin`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-test-actor': 'student',
            'x-roles': 'admin',
          },
          body: JSON.stringify({ roles: ['admin'], permissions: ['users:roles:assign'] }),
        }
      );
      assert.equal(spoofed.status, 403);
    });
  });
});

describe('ABAC Foundation & RBAC+ABAC Composition (unit)', () => {
  const testEnv = parseEnv({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
  const ownerAuth = createAuthContext({
    userId: 'user-owner',
    roles: ['student', 'customer'],
    tokenVersion: 0,
  })!;
  const otherAuth = createAuthContext({
    userId: 'user-other',
    roles: ['student', 'customer'],
    tokenVersion: 0,
  })!;
  const adminAuth = createAuthContext({
    userId: 'user-admin',
    roles: ['admin'],
    tokenVersion: 0,
  })!;

  test('evaluates ownership, elevated :any permission, missing attributes, RBAC precedence, and throwing policies safely', async () => {
    const ownershipPolicy = requireOwnershipOrAnyPermission(
      PERMISSIONS.ORDERS_READ_ANY
    );

    // 1. Valid ownership -> allowed
    const allowedOwn = await evaluateAccess({
      auth: ownerAuth,
      action: PERMISSIONS.ORDERS_READ_OWN,
      rbacPermissions: [PERMISSIONS.ORDERS_READ_OWN, PERMISSIONS.ORDERS_READ_ANY],
      resource: { type: 'record', id: 'rec-1', ownerId: 'user-owner' },
      policy: ownershipPolicy,
    });
    assert.equal(allowedOwn.allowed, true);
    assert.equal(allowedOwn.statusCode, 200);

    // 2. Non-owner without :any -> denied 403
    const deniedOther = await evaluateAccess({
      auth: otherAuth,
      action: PERMISSIONS.ORDERS_READ_OWN,
      rbacPermissions: [PERMISSIONS.ORDERS_READ_OWN, PERMISSIONS.ORDERS_READ_ANY],
      resource: { type: 'record', id: 'rec-1', ownerId: 'user-owner' },
      policy: ownershipPolicy,
    });
    assert.equal(deniedOther.allowed, false);
    assert.equal(deniedOther.statusCode, 403);

    // 3. Admin with :any permission -> allowed
    const allowedAdmin = await evaluateAccess({
      auth: adminAuth,
      action: PERMISSIONS.ORDERS_READ_OWN,
      rbacPermissions: [PERMISSIONS.ORDERS_READ_OWN, PERMISSIONS.ORDERS_READ_ANY],
      resource: { type: 'record', id: 'rec-1', ownerId: 'user-owner' },
      policy: ownershipPolicy,
    });
    assert.equal(allowedAdmin.allowed, true);

    // 4. Missing ownerId attribute -> denied 403
    const missingOwner = await evaluateAccess({
      auth: ownerAuth,
      action: PERMISSIONS.ORDERS_READ_OWN,
      resource: { type: 'record', id: 'rec-1' },
      policy: ownershipPolicy,
    });
    assert.equal(missingOwner.allowed, false);
    assert.equal(missingOwner.statusCode, 403);

    // 5. Missing resource / invalid context -> denied 403; missing auth -> 401
    const missingResource = await evaluateAccess({
      auth: ownerAuth,
      action: PERMISSIONS.ORDERS_READ_OWN,
      resource: null,
      policy: ownershipPolicy,
    });
    assert.equal(missingResource.allowed, false);
    assert.equal(missingResource.statusCode, 403);

    const missingAuth = await evaluateAccess({
      auth: undefined,
      action: PERMISSIONS.ORDERS_READ_OWN,
      resource: { type: 'record', ownerId: 'user-owner' },
      policy: ownershipPolicy,
    });
    assert.equal(missingAuth.allowed, false);
    assert.equal(missingAuth.statusCode, 401);

    // 6. RBAC denial CANNOT be overridden by ABAC (ABAC policy is never even called)
    let abacCalled = false;
    const rbacDenied = await evaluateAccess({
      auth: ownerAuth, // lacks COURSES_PUBLISH
      action: PERMISSIONS.COURSES_PUBLISH,
      resource: { type: 'record', ownerId: 'user-owner' },
      policy: () => {
        abacCalled = true;
        return { allowed: true, reason: 'Attempted override' };
      },
    });
    assert.equal(rbacDenied.allowed, false);
    assert.equal(rbacDenied.statusCode, 403);
    assert.equal(abacCalled, false);

    // 7. Unexpected policy error denies safely (fail closed)
    const throwingPolicy = await evaluateAccess({
      auth: ownerAuth,
      action: PERMISSIONS.ORDERS_READ_OWN,
      resource: { type: 'record', ownerId: 'user-owner' },
      policy: () => {
        throw new Error('Unexpected runtime policy failure');
      },
    });
    assert.equal(throwingPolicy.allowed, false);
    assert.equal(throwingPolicy.statusCode, 403);

    // 8. Resource attribute policy + combinators (missing attribute & empty combinators deny)
    const attrPolicy = allPolicies<{ editable?: boolean }>(
      requireOwnershipOrAnyPermission(),
      requireResourceAttribute('editable', (val) => val === true)
    );
    assert.equal(
      (
        await evaluateAccess({
          auth: ownerAuth,
          action: PERMISSIONS.ORDERS_READ_OWN,
          resource: {
            type: 'record',
            ownerId: 'user-owner',
            attributes: { editable: true },
          },
          policy: attrPolicy,
        })
      ).allowed,
      true
    );
    assert.equal(
      (
        await evaluateAccess({
          auth: ownerAuth,
          action: PERMISSIONS.ORDERS_READ_OWN,
          resource: { type: 'record', ownerId: 'user-owner', attributes: {} },
          policy: attrPolicy,
        })
      ).allowed,
      false
    );
    assert.equal(
      (
        await evaluateAccess({
          auth: ownerAuth,
          action: PERMISSIONS.ORDERS_READ_OWN,
          resource: { type: 'record', ownerId: 'user-owner' },
          policy: allPolicies(),
        })
      ).allowed,
      false
    );
    assert.equal(
      (
        await evaluateAccess({
          auth: ownerAuth,
          action: PERMISSIONS.ORDERS_READ_OWN,
          resource: { type: 'record', ownerId: 'user-owner' },
          policy: anyPolicy(),
        })
      ).allowed,
      false
    );
  });

  test('requireAbacPolicy middleware integrates RBAC gate before resource resolution and returns 401/403 envelopes', async () => {
    let resolverCalls = 0;

    const app = createApp({
      env: testEnv,
      registerRoutes(expressApp) {
        expressApp.use('/_test/abac', (req, _res, next) => {
          const actor = req.header('x-test-actor');
          if (actor === 'owner') req.auth = ownerAuth;
          if (actor === 'other') req.auth = otherAuth;
          if (actor === 'admin') req.auth = adminAuth;
          next();
        });

        expressApp.get(
          '/_test/abac/items/:ownerId',
          requireAbacPolicy({
            action: PERMISSIONS.ORDERS_READ_OWN,
            rbacPermissions: [
              PERMISSIONS.ORDERS_READ_OWN,
              PERMISSIONS.ORDERS_READ_ANY,
            ],
            resolveResource: (req) => {
              resolverCalls += 1;
              return {
                type: 'generic_item',
                id: 'item-1',
                ownerId: String(req.params.ownerId ?? ''),
              };
            },
            policy: requireOwnershipOrAnyPermission(PERMISSIONS.ORDERS_READ_ANY),
          }),
          (_req, res) => {
            res.json({ ok: true });
          }
        );

        expressApp.get(
          '/_test/abac/admin-action',
          requireAbacPolicy({
            action: PERMISSIONS.COURSES_PUBLISH,
            resolveResource: () => {
              resolverCalls += 1;
              return { type: 'generic_item', ownerId: 'user-owner' };
            },
            policy: () => ({ allowed: true, reason: 'ok' }),
          }),
          (_req, res) => {
            res.json({ ok: true });
          }
        );
      },
    });

    await withServer(app, async (baseUrl) => {
      assert.equal(
        (await fetch(`${baseUrl}/_test/abac/items/user-owner`)).status,
        401
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/_test/abac/items/user-owner`, {
            headers: { 'x-test-actor': 'owner' },
          })
        ).status,
        200
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/_test/abac/items/user-owner`, {
            headers: { 'x-test-actor': 'other' },
          })
        ).status,
        403
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/_test/abac/items/user-owner`, {
            headers: { 'x-test-actor': 'admin' },
          })
        ).status,
        200
      );

      // RBAC fails BEFORE resolveResource is called
      const callsBefore = resolverCalls;
      assert.equal(
        (
          await fetch(`${baseUrl}/_test/abac/admin-action`, {
            headers: { 'x-test-actor': 'owner' },
          })
        ).status,
        403
      );
      assert.equal(resolverCalls, callsBefore);
    });
  });
});

describe('Secure Distributed Rate Limiting (unit + live Docker Redis integration)', () => {
  const env = parseEnv({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
  const createdRedisKeys: string[] = [];

  afterEach(async () => {
    const client = getRedisClient();
    if (client && client.status === 'ready' && typeof client.call === 'function') {
      for (const key of createdRedisKeys.splice(0)) {
        try {
          await client.call('DEL', key);
        } catch {
          // Best-effort cleanup of test-owned keys only.
        }
      }
    }
    await disconnectRedis();
  });

  test('shares distributed limits across multiple API limiter instances via live Redis, isolates namespaces/users, and emits 429 headers', async () => {
    await connectRedis({ url: env.redisUrl });

    const runId = randomUUID().slice(0, 8);
    const sharedNamespace = `_test_stage_e_shared_${runId}`;
    const isolatedNamespace = `_test_stage_e_iso_${runId}`;

    // Track exact Redis keys we create so cleanup deletes ONLY our test keys
    createdRedisKeys.push(
      `rl:${sharedNamespace}:ip:127.0.0.1`,
      `rl:${isolatedNamespace}:ip:127.0.0.1`,
      `rl:${sharedNamespace}:user:u-alpha`,
      `rl:${sharedNamespace}:user:u-beta`
    );

    const buildInstance = (ns: string) =>
      createApp({
        env,
        registerRoutes(app) {
          app.use('/_test/rl', (req, _res, next) => {
            const uid = req.header('x-test-uid');
            if (uid) {
              const ctx = createAuthContext({
                userId: uid,
                roles: ['student'],
                tokenVersion: 0,
              });
              if (ctx) req.auth = ctx;
            }
            next();
          });
          app.get(
            '/_test/rl/ping',
            createRateLimiter({
              namespace: ns,
              windowMs: 30_000,
              limit: 2,
              env: { isProduction: false },
              onRedisUnavailable: 'fail-closed',
            }),
            (_req, res) => {
              res.json({ ok: true });
            }
          );
        },
      });

    const instanceA = buildInstance(sharedNamespace);
    const instanceB = buildInstance(sharedNamespace);
    const isolatedApp = buildInstance(isolatedNamespace);

    await withServer(instanceA, async (urlA) => {
      await withServer(instanceB, async (urlB) => {
        await withServer(isolatedApp, async (urlIso) => {
          // Hit 1 on instance A -> 200
          const r1 = await fetch(`${urlA}/_test/rl/ping`);
          assert.equal(r1.status, 200);
          assert.ok(r1.headers.get('ratelimit') || r1.headers.get('ratelimit-policy'));

          // Hit 2 on instance B -> 200 (shares same Redis counter!)
          const r2 = await fetch(`${urlB}/_test/rl/ping`);
          assert.equal(r2.status, 200);

          // Hit 3 on instance A -> 429 RATE_LIMITED (distributed limit reached across A + B!)
          const r3 = await fetch(`${urlA}/_test/rl/ping`);
          assert.equal(r3.status, 429);
          assert.ok(Number(r3.headers.get('retry-after')) >= 1);
          const body3 = (await r3.json()) as {
            success: boolean;
            error: { code: string; message: string };
          };
          assert.equal(body3.success, false);
          assert.equal(body3.error.code, API_ERROR_CODES.RATE_LIMITED);

          // Different namespace is cleanly isolated -> 200
          assert.equal((await fetch(`${urlIso}/_test/rl/ping`)).status, 200);

          // Authenticated user keys isolate separate users on the same IP
          assert.equal(
            (
              await fetch(`${urlA}/_test/rl/ping`, {
                headers: { 'x-test-uid': 'u-alpha' },
              })
            ).status,
            200
          );
          assert.equal(
            (
              await fetch(`${urlB}/_test/rl/ping`, {
                headers: { 'x-test-uid': 'u-alpha' },
              })
            ).status,
            200
          );
          assert.equal(
            (
              await fetch(`${urlA}/_test/rl/ping`, {
                headers: { 'x-test-uid': 'u-alpha' },
              })
            ).status,
            429
          );
          // Distinct user on same IP is NOT blocked by u-alpha's quota
          assert.equal(
            (
              await fetch(`${urlA}/_test/rl/ping`, {
                headers: { 'x-test-uid': 'u-beta' },
              })
            ).status,
            200
          );
        });
      });
    });
  });

  test('resists X-Forwarded-For spoofing when trustProxy is false and honors single trusted hop when trustProxy is true', async () => {
    const noProxyEnv = parseEnv({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      TRUST_PROXY: 'false',
    });
    const appNoProxy = createApp({
      env: noProxyEnv,
      registerRoutes(app) {
        app.get(
          '/_test/spoof',
          createRateLimiter({
            namespace: `spoof-no-proxy-${randomUUID().slice(0, 6)}`,
            windowMs: 30_000,
            limit: 2,
            env: { isProduction: false },
            onRedisUnavailable: 'memory-fallback',
            getRedisClient: () => null,
          }),
          (_req, res) => res.json({ ok: true })
        );
      },
    });

    await withServer(appNoProxy, async (baseUrl) => {
      // Spoofing distinct X-Forwarded-For headers MUST NOT reset the IP bucket
      assert.equal(
        (
          await fetch(`${baseUrl}/_test/spoof`, {
            headers: { 'x-forwarded-for': '203.0.113.10' },
          })
        ).status,
        200
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/_test/spoof`, {
            headers: { 'x-forwarded-for': '203.0.113.11' },
          })
        ).status,
        200
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/_test/spoof`, {
            headers: { 'x-forwarded-for': '203.0.113.12' },
          })
        ).status,
        429
      );
    });

    // With trustProxy = true (trust proxy = 1), rightmost hop is trusted; prepended spoofed IPs are ignored
    const proxyEnv = parseEnv({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      TRUST_PROXY: 'true',
    });
    const appProxy = createApp({
      env: proxyEnv,
      registerRoutes(app) {
        app.get(
          '/_test/spoof-proxy',
          createRateLimiter({
            namespace: `spoof-proxy-${randomUUID().slice(0, 6)}`,
            windowMs: 30_000,
            limit: 1,
            env: { isProduction: false },
            onRedisUnavailable: 'memory-fallback',
            getRedisClient: () => null,
          }),
          (_req, res) => res.json({ ok: true })
        );
      },
    });

    await withServer(appProxy, async (baseUrl) => {
      assert.equal(
        (
          await fetch(`${baseUrl}/_test/spoof-proxy`, {
            headers: { 'x-forwarded-for': '198.51.100.1, 198.51.100.99' },
          })
        ).status,
        200
      );
      // Prepending a different spoofed IP while rightmost proxy-appended IP stays 198.51.100.99 -> blocked!
      assert.equal(
        (
          await fetch(`${baseUrl}/_test/spoof-proxy`, {
            headers: { 'x-forwarded-for': '198.51.100.2, 198.51.100.99' },
          })
        ).status,
        429
      );
    });
  });

  test('fails closed with 503 in production when Redis is unavailable (never silently falls back) and recovers automatically when Redis returns', async () => {
    const { logger, getOutput } = createMemoryLogger('warn');
    await connectRedis({ url: env.redisUrl });
    const liveClient = getRedisClient()!;

    const runId = randomUUID().slice(0, 8);
    const ns = `_test_stage_e_recovery_${runId}`;
    createdRedisKeys.push(`rl:${ns}:ip:127.0.0.1`);

    let simulatedOutage = true;
    const controlledClient: RedisClientLike = {
      get status() {
        return simulatedOutage ? 'reconnecting' : liveClient.status;
      },
      connect: () => liveClient.connect(),
      ping: () => liveClient.ping(),
      quit: () => liveClient.quit(),
      disconnect: (r) => liveClient.disconnect(r),
      call: (cmd, ...args) => {
        if (simulatedOutage) {
          return Promise.reject(
            new Error('ECONNREFUSED redis://admin:SecretPass@127.0.0.1:6379')
          );
        }
        return liveClient.call!(cmd, ...args);
      },
      on: (...a) => {
        liveClient.on(...a);
        return controlledClient;
      },
    };

    const app = createApp({
      env,
      logger,
      registerRoutes(expressApp) {
        // Even if caller mistakenly passes 'memory-fallback', isProduction=true MUST force fail-closed
        const prodLimiter = createRateLimiter({
          namespace: ns,
          windowMs: 30_000,
          limit: 2,
          env: { isProduction: true },
          onRedisUnavailable: 'memory-fallback',
          getRedisClient: () => controlledClient,
          logger,
        });

        expressApp.get('/_test/prod-rl', prodLimiter, (_req, res) => {
          res.json({ ok: true });
        });
      },
    });

    await withServer(app, async (baseUrl) => {
      // 1. Redis unavailable -> 503 SERVICE_UNAVAILABLE, no Redis internals leaked
      const failRes = await fetch(`${baseUrl}/_test/prod-rl`);
      assert.equal(failRes.status, 503);
      const rawFail = await failRes.text();
      assert.equal(rawFail.includes('SecretPass'), false);
      assert.equal(rawFail.includes('redis://'), false);
      const failBody = JSON.parse(rawFail) as { error: { code: string } };
      assert.equal(failBody.error.code, API_ERROR_CODES.SERVICE_UNAVAILABLE);

      // Health liveness endpoint remains unaffected (200)
      assert.equal((await fetch(`${baseUrl}/api/v1/health/live`)).status, 200);
      assert.equal((await fetch(`${baseUrl}/api/health`)).status, 200);

      // 2. Redis recovers -> distributed rate limiting automatically resumes without restarting API
      simulatedOutage = false;
      assert.equal((await fetch(`${baseUrl}/_test/prod-rl`)).status, 200);
      assert.equal((await fetch(`${baseUrl}/_test/prod-rl`)).status, 200);
      assert.equal((await fetch(`${baseUrl}/_test/prod-rl`)).status, 429);

      assert.equal(getOutput().includes('SecretPass'), false);
    });
  });

  test('non-production memory fallback is strictly bounded and never grows unboundedly', async () => {
    const app = createApp({
      env,
      registerRoutes(expressApp) {
        expressApp.get(
          '/_test/bounded-fallback',
          createRateLimiter({
            namespace: `bounded-${randomUUID().slice(0, 6)}`,
            windowMs: 30_000,
            limit: 1,
            env: { isProduction: false },
            onRedisUnavailable: 'memory-fallback',
            getRedisClient: () => null,
            maxMemoryFallbackEntries: 2,
            keyGenerator: (req) => `k:${req.header('x-k') ?? 'default'}`,
          }),
          (_req, res) => res.json({ ok: true })
        );
      },
    });

    await withServer(app, async (baseUrl) => {
      assert.equal(
        (await fetch(`${baseUrl}/_test/bounded-fallback`, { headers: { 'x-k': '1' } }))
          .status,
        200
      );
      assert.equal(
        (await fetch(`${baseUrl}/_test/bounded-fallback`, { headers: { 'x-k': '1' } }))
          .status,
        429
      );
      // Fill past cap (2) -> oldest key ('1') evicted, proving bounded size
      assert.equal(
        (await fetch(`${baseUrl}/_test/bounded-fallback`, { headers: { 'x-k': '2' } }))
          .status,
        200
      );
      assert.equal(
        (await fetch(`${baseUrl}/_test/bounded-fallback`, { headers: { 'x-k': '3' } }))
          .status,
        200
      );
      assert.equal(
        (await fetch(`${baseUrl}/_test/bounded-fallback`, { headers: { 'x-k': '1' } }))
          .status,
        200
      );
    });
  });

  test('app startup while Redis is offline fails closed in production (503), keeps health excluded, then auto-reloads Lua scripts and shares limits across instances on Redis recovery', async () => {
    // 1. Ensure Redis is completely disconnected BEFORE creating both production Express apps
    await disconnectRedis();
    assert.equal(getRedisClient(), null);

    const { logger, getOutput } = createMemoryLogger('warn');
    const prodEnv = parseEnv({
      NODE_ENV: 'production',
      LOG_LEVEL: 'silent',
      CORS_ORIGINS: 'https://app.example.com',
      TRUST_PROXY: 'false',
      MONGODB_URI: env.mongodbUri,
      REDIS_URL: env.redisUrl,
      APP_WEB_URL: 'https://app.example.com',
      JWT_ACCESS_SECRET: 'prod-review-test-jwt-secret-key-at-least-32-chars!',
      SMTP_HOST: '127.0.0.1',
    });

    const runId = randomUUID().slice(0, 8);
    const sharedNs = `_test_stage_e_boot_recover_${runId}`;
    createdRedisKeys.push(`rl:${sharedNs}:ip:127.0.0.1`);

    // 2. Create two production API instances while Redis is offline (must NOT crash or reject)
    const buildProdInstance = () =>
      createApp({
        env: prodEnv,
        logger,
        rateLimit: {
          namespace: sharedNs,
          windowMs: 30_000,
          limit: 2,
          // Even if caller passes memory-fallback, production MUST force fail-closed
          onRedisUnavailable: 'memory-fallback',
        },
        registerRoutes(app) {
          app.get('/api/v1/_test/protected-ping', (_req, res) => {
            res.json({ ok: true });
          });
        },
      });

    const appA = buildProdInstance();
    const appB = buildProdInstance();

    await withServer(appA, async (urlA) => {
      await withServer(appB, async (urlB) => {
        // 3. While Redis is unavailable, protected API endpoints fail closed (503),
        //    while health endpoints remain excluded from rate limiting
        const offlineRes = await fetch(`${urlA}/api/v1/_test/protected-ping`);
        assert.equal(offlineRes.status, 503);
        const offlineBody = (await offlineRes.json()) as {
          error: { code: string };
        };
        assert.equal(offlineBody.error.code, API_ERROR_CODES.SERVICE_UNAVAILABLE);
        assert.equal((await fetch(`${urlA}/api/health`)).status, 200);
        assert.equal((await fetch(`${urlA}/api/v1/health/live`)).status, 200);

        // 4. Redis becomes available AFTER startup -> connect live Docker Redis
        await connectRedis({ url: env.redisUrl });
        assert.ok(getRedisClient());

        // 5. First subsequent request on instance A MUST reload Lua script and succeed (200)
        const postRecover1 = await fetch(`${urlA}/api/v1/_test/protected-ping`);
        assert.equal(postRecover1.status, 200);

        // 6. Second request on instance B shares the same Redis state and succeeds (200)
        const postRecover2 = await fetch(`${urlB}/api/v1/_test/protected-ping`);
        assert.equal(postRecover2.status, 200);

        // 7. Third request on instance A hits shared limit (429 RATE_LIMITED)
        //    even with spoofed Authorization / X-Forwarded-For / X-User-Id headers
        const postRecover3 = await fetch(`${urlA}/api/v1/_test/protected-ping`, {
          headers: {
            authorization: 'Bearer spoofed.jwt.token',
            'x-user-id': 'spoofed-admin',
            'x-forwarded-for': '203.0.113.55',
          },
        });
        assert.equal(postRecover3.status, 429);
        assert.ok(Number(postRecover3.headers.get('retry-after')) >= 1);
        const limitBody = (await postRecover3.json()) as {
          error: { code: string };
        };
        assert.equal(limitBody.error.code, API_ERROR_CODES.RATE_LIMITED);

        // Health remains excluded even after client IP is rate-limited
        assert.equal((await fetch(`${urlA}/api/v1/health/live`)).status, 200);
        assert.equal(getOutput().includes('redis://'), false);
      });
    });
  });
});

describe('Secure Admin Seed (isolated MongoDB Replica Set integration)', () => {
  const env = parseEnv({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
  const tempDbName = `_test_stage_e_seed_${Date.now()}_${randomUUID().slice(0, 8)}`;
  const isolatedUri = buildIsolatedTestMongoUri(env.mongodbUri, tempDbName);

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
    }
  });

  test('enforces explicit opt-in and rejects missing or weak credentials without echoing secrets', () => {
    const rawOptOut = readAdminSeedInputFromEnv({
      SEED_ADMIN_EMAIL: 'admin@example.com',
      SEED_ADMIN_PASSWORD: 'StrongAdminPassword123',
      SEED_ADMIN_FIRST_NAME: 'System',
      SEED_ADMIN_LAST_NAME: 'Admin',
    });
    assert.throws(
      () => parseAdminSeedConfig(rawOptOut),
      (err: unknown) =>
        err instanceof AdminSeedError && err.code === 'OPT_IN_REQUIRED'
    );

    const weakSecret = 'Short1A!';
    assert.throws(
      () =>
        parseAdminSeedConfig({
          confirm: true,
          email: 'admin@example.com',
          password: weakSecret,
          firstName: 'System',
          lastName: 'Admin',
        }),
      (err: unknown) =>
        err instanceof AdminSeedError &&
        err.code === 'INVALID_CONFIG' &&
        !err.message.includes(weakSecret)
    );

    assert.throws(
      () =>
        parseAdminSeedConfig({
          confirm: true,
          email: 'not-an-email',
          password: 'StrongAdminPassword123',
          firstName: 'System',
          lastName: 'Admin',
        }),
      (err: unknown) =>
        err instanceof AdminSeedError && err.code === 'INVALID_CONFIG'
    );
  });

  test('creates initial Admin with Argon2id hash, seeds canonical roles, logs no secrets, and stays idempotent without overwriting', async () => {
    const { logger, getOutput } = createMemoryLogger('info');
    const adminEmail = `admin.${randomUUID().slice(0, 6)}@example.com`;
    const initialPassword = 'InitialStrongAdminPass#2026';

    // Pre-existing unrelated user must remain completely untouched
    const UserModel = getUserModel(mongoose.connection);
    await UserModel.init();
    const unrelatedEmail = `unrelated.${randomUUID().slice(0, 6)}@example.com`;
    await UserModel.create({
      email: unrelatedEmail,
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
      firstName: 'Keep',
      lastName: 'Me',
      roles: ['student', 'customer'],
      status: 'active',
      isEmailVerified: true,
    });

    const first = await seedInitialAdmin(
      {
        confirm: true,
        email: adminEmail.toUpperCase(),
        password: initialPassword,
        firstName: 'Root',
        lastName: 'Operator',
      },
      { connection: mongoose.connection, logger }
    );

    assert.equal(first.outcome, 'created');
    assert.equal(first.email, adminEmail);
    assert.equal(first.rolesSeeded, ALL_ROLES.length);

    // Verify Argon2id hash stored and hidden by default select:false
    const hiddenDoc = await UserModel.findOne({ email: adminEmail }).exec();
    assert.ok(hiddenDoc);
    assert.equal(hiddenDoc.passwordHash, undefined);
    assert.deepEqual(hiddenDoc.roles, ['admin']);
    assert.equal(hiddenDoc.status, 'active');
    assert.equal(hiddenDoc.isEmailVerified, true);

    const withHash = await UserModel.findOne({ email: adminEmail })
      .select('+passwordHash')
      .exec();
    assert.ok(withHash?.passwordHash.startsWith('$argon2id$'));
    assert.equal(
      await verifyPassword(initialPassword, withHash!.passwordHash),
      true
    );
    const originalHash = withHash!.passwordHash;

    // Verify all 5 canonical roles match shared ROLE_PERMISSIONS
    const RoleModel = getRoleModel(mongoose.connection);
    const roles = await RoleModel.find({}).exec();
    assert.equal(roles.length, ALL_ROLES.length);
    const adminRole = roles.find((r) => r.code === 'admin');
    assert.ok(adminRole);
    assert.deepEqual(adminRole.permissions, [...ROLE_PERMISSIONS.admin]);

    // Idempotent second run with DIFFERENT password & name MUST NOT overwrite existing Admin
    const second = await seedInitialAdmin(
      {
        confirm: true,
        email: adminEmail,
        password: 'AttemptedOverwritePass#9999',
        firstName: 'Overwrite',
        lastName: 'Attempt',
      },
      { connection: mongoose.connection, logger }
    );
    assert.equal(second.outcome, 'already_exists');
    assert.equal(second.adminUserId, first.adminUserId);

    const afterSecond = await UserModel.findOne({ email: adminEmail })
      .select('+passwordHash')
      .exec();
    assert.equal(afterSecond!.passwordHash, originalHash);
    assert.equal(afterSecond!.firstName, 'Root');
    assert.equal(afterSecond!.lastName, 'Operator');

    // Unrelated user untouched (no destructive operations)
    const unrelatedAfter = await UserModel.findOne({ email: unrelatedEmail }).exec();
    assert.ok(unrelatedAfter);
    assert.equal(unrelatedAfter.firstName, 'Keep');

    // No plaintext password or hash leaked into logs
    const logs = getOutput();
    assert.equal(logs.includes(initialPassword), false);
    assert.equal(logs.includes('AttemptedOverwritePass#9999'), false);
    assert.equal(logs.includes('$argon2id$'), false);
  });

  test('refuses privilege escalation when an existing non-admin account already owns the email', async () => {
    const UserModel = getUserModel(mongoose.connection);
    const existingEmail = `student.${randomUUID().slice(0, 6)}@example.com`;
    await UserModel.create({
      email: existingEmail,
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
      firstName: 'Regular',
      lastName: 'Learner',
      roles: ['student', 'customer'],
      status: 'active',
      isEmailVerified: true,
    });

    await assert.rejects(
      () =>
        seedInitialAdmin(
          {
            confirm: true,
            email: existingEmail,
            password: 'StrongAdminPassword123',
            firstName: 'System',
            lastName: 'Admin',
          },
          { connection: mongoose.connection }
        ),
      (err: unknown) =>
        err instanceof AdminSeedError &&
        err.code === 'PRIVILEGE_ESCALATION_BLOCKED'
    );

    const unchanged = await UserModel.findOne({ email: existingEmail }).exec();
    assert.deepEqual(unchanged?.roles, ['student', 'customer']);
  });

  test('handles concurrent duplicate seed executions safely with exactly one Admin created', async () => {
    const concurrentEmail = `concurrent.${randomUUID().slice(0, 6)}@example.com`;
    const input = {
      confirm: true,
      email: concurrentEmail,
      password: 'ConcurrentAdminPassword123',
      firstName: 'Concurrent',
      lastName: 'Admin',
    };

    const [res1, res2] = await Promise.all([
      seedInitialAdmin(input, { connection: mongoose.connection }),
      seedInitialAdmin(input, { connection: mongoose.connection }),
    ]);

    const outcomes = [res1.outcome, res2.outcome].sort();
    assert.deepEqual(outcomes, ['already_exists', 'created']);
    assert.equal(res1.adminUserId, res2.adminUserId);

    const UserModel = getUserModel(mongoose.connection);
    assert.equal(await UserModel.countDocuments({ email: concurrentEmail }), 1);
  });

  test('rolls back transaction cleanly if a failure occurs before commit', async () => {
    const rollbackEmail = `rollback.${randomUUID().slice(0, 6)}@example.com`;

    await assert.rejects(
      () =>
        seedInitialAdmin(
          {
            confirm: true,
            email: rollbackEmail,
            password: 'RollbackAdminPassword123',
            firstName: 'Rollback',
            lastName: 'Admin',
          },
          {
            connection: mongoose.connection,
            beforeCommitHook: async () => {
              throw new Error('Simulated pre-commit seed failure');
            },
          }
        ),
      /Simulated pre-commit seed failure/
    );

    const UserModel = getUserModel(mongoose.connection);
    assert.equal(await UserModel.countDocuments({ email: rollbackEmail }), 0);
  });

  test('sanitizes drifted system role records during seed and enforces Role/User model integrity constraints', async () => {
    const RoleModel = getRoleModel(mongoose.connection);
    const UserModel = getUserModel(mongoose.connection);
    const { logger, getOutput } = createMemoryLogger('warn');

    // 1. RoleModel validator rejects permissions exceeding ROLE_PERMISSIONS[code] or stripping CORE_ADMIN_PERMISSIONS
    await assert.rejects(
      () =>
        new RoleModel({
          code: 'student',
          name: 'Student',
          description: 'Invalid escalated student role',
          permissions: [
            PERMISSIONS.ENROLLMENTS_READ_OWN,
            PERMISSIONS.USERS_ROLES_ASSIGN,
          ],
          isSystem: true,
        }).validate(),
      /approved shared definitions/i
    );

    await assert.rejects(
      () =>
        new RoleModel({
          code: 'admin',
          name: 'Admin',
          description: 'Admin missing core permissions',
          permissions: [PERMISSIONS.COURSES_READ_PUBLIC],
          isSystem: true,
        }).validate(),
      /approved shared definitions/i
    );

    // 2. UserModel rejects 'guest' role, deduplicates roles, normalizes email, and enforces integer tokenVersion
    const normalizedUser = new UserModel({
      email: '  Mixed.Case@Example.COM  ',
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
      firstName: '  Test ',
      lastName: ' User ',
      roles: ['student', 'customer', 'student'],
      tokenVersion: 0,
    });
    await normalizedUser.validate();
    assert.equal(normalizedUser.email, 'mixed.case@example.com');
    assert.deepEqual(normalizedUser.roles, ['student', 'customer']);

    await assert.rejects(
      () =>
        new UserModel({
          email: 'guest-attempt@example.com',
          passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
          firstName: 'Guest',
          lastName: 'Invalid',
          roles: ['guest' as AssignableRole],
        }).validate(),
      /guest/i
    );

    await assert.rejects(
      () =>
        new UserModel({
          email: 'float-tv@example.com',
          passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
          firstName: 'Float',
          lastName: 'Version',
          roles: ['student'],
          tokenVersion: 1.5,
        }).validate(),
      /non-negative integer/i
    );

    // 3. Simulate pre-existing drifted DB role documents written directly to MongoDB collection
    await RoleModel.collection.updateOne(
      { code: 'student' },
      {
        $set: {
          permissions: [
            PERMISSIONS.ENROLLMENTS_READ_OWN,
            PERMISSIONS.USERS_ROLES_ASSIGN, // unauthorized excess permission
          ],
          isSystem: false,
        },
      },
      { upsert: true }
    );
    await RoleModel.collection.updateOne(
      { code: 'admin' },
      {
        $set: {
          permissions: [PERMISSIONS.COURSES_READ_PUBLIC], // missing CORE_ADMIN_PERMISSIONS
          isSystem: true,
        },
      },
      { upsert: true }
    );

    const driftEmail = `drift.admin.${randomUUID().slice(0, 6)}@example.com`;
    const seedRes = await seedInitialAdmin(
      {
        confirm: true,
        email: driftEmail,
        password: 'DriftSafeAdminPassword123',
        firstName: 'Drift',
        lastName: 'Admin',
      },
      { connection: mongoose.connection, logger }
    );
    assert.equal(seedRes.outcome, 'created');

    // Verify student excess permission stripped while valid subset preserved
    const studentAfter = await RoleModel.findOne({ code: 'student' }).exec();
    assert.ok(studentAfter);
    assert.equal(studentAfter.isSystem, true);
    assert.deepEqual(studentAfter.permissions, [PERMISSIONS.ENROLLMENTS_READ_OWN]);

    // Verify admin core permissions restored
    const adminAfter = await RoleModel.findOne({ code: 'admin' }).exec();
    assert.ok(adminAfter);
    for (const corePerm of CORE_ADMIN_PERMISSIONS) {
      assert.ok(
        adminAfter.permissions.includes(corePerm),
        `Expected core admin permission ${corePerm} to be restored`
      );
    }

    assert.match(getOutput(), /Sanitized drifted permissions/);
  });
});
