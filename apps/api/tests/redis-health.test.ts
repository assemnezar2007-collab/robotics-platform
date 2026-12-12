import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import test, { afterEach, describe } from 'node:test';
import type { RedisOptions } from 'ioredis';
import { API_ERROR_CODES } from '@robotics-platform/shared';
import { createApp } from '../src/app.js';
import type { DatabaseHealthStatus } from '../src/config/database.js';
import { parseEnv } from '../src/config/env.js';
import {
  canUseInMemoryFallback,
  checkRedisHealth,
  connectRedis,
  connectRedisFromEnv,
  createRedisRetryStrategy,
  disconnectRedis,
  getRedisClient,
  isRedisReady,
  sanitizeRedisErrorMessage,
  type RedisClientLike,
  type RedisHealthStatus,
} from '../src/config/redis.js';
import { createLogger } from '../src/logger/logger.js';
import { createServerLifecycle } from '../src/server-lifecycle.js';

function createMemoryLogger(
  level: 'error' | 'warn' | 'info' | 'silent' = 'warn'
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

class FakeRedisClient extends EventEmitter implements RedisClientLike {
  public status = 'wait';
  public connectCalls = 0;
  public pingCalls = 0;
  public quitCalls = 0;
  public disconnectCalls: Array<boolean | undefined> = [];
  public throwOnDisconnect = false;
  public connectImpl: () => Promise<void> = async () => {
    this.status = 'ready';
    this.emit('ready');
  };
  public pingImpl: () => Promise<string> = async () => 'PONG';
  public quitImpl: () => Promise<string> = async () => {
    this.status = 'end';
    this.emit('end');
    return 'OK';
  };

  async connect(): Promise<void> {
    this.connectCalls += 1;
    await this.connectImpl();
  }

  async ping(): Promise<string> {
    this.pingCalls += 1;
    return this.pingImpl();
  }

  async quit(): Promise<string> {
    this.quitCalls += 1;
    return this.quitImpl();
  }

  disconnect(reconnect?: boolean): void {
    this.disconnectCalls.push(reconnect);
    if (this.throwOnDisconnect) {
      throw new Error('Simulated disconnect failure');
    }
    this.status = 'end';
    this.emit('close');
    this.emit('end');
  }
}

async function allocateUnusedLocalPort(): Promise<number> {
  const probe = net.createServer();
  await new Promise<void>((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => resolve());
  });
  const port = (probe.address() as AddressInfo).port;
  await new Promise<void>((resolve, reject) => {
    probe.close((err) => (err ? reject(err) : resolve()));
  });
  return port;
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

describe('Redis connection, retry policy, sanitization & health checks (unit)', () => {
  afterEach(async () => {
    await disconnectRedis();
  });

  test('starts in disconnected state and reports unhealthy health check', async () => {
    assert.equal(getRedisClient(), null);
    assert.equal(isRedisReady(), false);

    const health = await checkRedisHealth();
    assert.equal(health.ok, false);
    assert.equal(health.state, 'disconnected');
    assert.equal(health.responsive, false);
  });

  test('runtime retry strategy uses capped exponential backoff with bounded jitter, resets on recovery, and stops only on disposal', () => {
    let disposed = false;

    // Deterministic midpoint random (0.5 -> jitter factor 1.0) verifies exact exponential progression & 30s cap
    const exactStrategy = createRedisRetryStrategy({
      baseDelayMs: 250,
      maxDelayMs: 30_000,
      jitterRatio: 0.2,
      randomFn: () => 0.5,
      isDisposed: () => disposed,
    });

    assert.equal(exactStrategy(1), 250);
    assert.equal(exactStrategy(2), 500);
    assert.equal(exactStrategy(3), 1_000);
    assert.equal(exactStrategy(4), 2_000);
    assert.equal(exactStrategy(5), 4_000);
    assert.equal(exactStrategy(6), 8_000);
    assert.equal(exactStrategy(7), 16_000);
    assert.equal(exactStrategy(8), 30_000);
    // High attempt counts remain capped and NEVER permanently terminate runtime recovery
    assert.equal(exactStrategy(25), 30_000);
    assert.equal(exactStrategy(100), 30_000);

    // Retry progression resets immediately when attempt returns to 1 after recovery
    assert.equal(exactStrategy(1), 250);

    // Verify bounded jitter range (low random = 0.0 -> -20%, high random = 1.0 -> +20% capped at maxDelayMs)
    const lowJitter = createRedisRetryStrategy({
      baseDelayMs: 250,
      maxDelayMs: 30_000,
      jitterRatio: 0.2,
      randomFn: () => 0,
      isDisposed: () => disposed,
    });
    const highJitter = createRedisRetryStrategy({
      baseDelayMs: 250,
      maxDelayMs: 30_000,
      jitterRatio: 0.2,
      randomFn: () => 1,
      isDisposed: () => disposed,
    });

    assert.equal(lowJitter(1), 200);
    assert.equal(highJitter(1), 300);
    assert.equal(lowJitter(10), 24_000);
    assert.equal(highJitter(10), 30_000);

    // Explicit disposal stops reconnection immediately
    disposed = true;
    assert.equal(exactStrategy(1), null);
    assert.equal(lowJitter(1), null);
    assert.equal(highJitter(1), null);
  });

  test('concurrent connectRedis() calls share one in-flight connection and create no duplicate clients', async () => {
    let factoryCalls = 0;
    let releaseConnect!: () => void;
    const connectGate = new Promise<void>((resolve) => {
      releaseConnect = resolve;
    });

    const fake = new FakeRedisClient();
    fake.connectImpl = async () => {
      await connectGate;
      fake.status = 'ready';
      fake.emit('ready');
    };

    const options = {
      url: 'redis://127.0.0.1:6379',
      clientFactory: () => {
        factoryCalls += 1;
        return fake;
      },
    };

    const p1 = connectRedis(options);
    const p2 = connectRedis(options);
    const p3 = connectRedis(options);

    // Release the shared connection attempt while all three callers are awaiting
    releaseConnect();
    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);

    assert.equal(factoryCalls, 1);
    assert.equal(fake.connectCalls, 1);
    assert.equal(fake.pingCalls, 1);
    assert.deepEqual(r1, r2);
    assert.deepEqual(r2, r3);
    assert.equal(r1.ok, true);
    assert.equal(getRedisClient(), fake);
  });

  test('disconnectRedis() during in-flight connectRedis() disposes pending client, prevents orphan activation, and allows fresh reconnect', async () => {
    const fakePending = new FakeRedisClient();
    let capturedRetryStrategy: RedisOptions['retryStrategy'];

    // Simulate a stalled connect() that never resolves on its own
    fakePending.connectImpl = () =>
      new Promise<void>(() => {
        // Intentionally never resolves; disconnectRedis() must abort promptly
      });

    const connectPromise = connectRedis({
      url: 'redis://127.0.0.1:6379',
      connectTimeoutMs: 5_000,
      clientFactory: (_url, opts) => {
        capturedRetryStrategy = opts.retryStrategy;
        return fakePending;
      },
    });

    const startedAt = Date.now();
    const [, connectOutcome] = await Promise.all([
      disconnectRedis(),
      connectPromise.then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error })
      ),
    ]);
    const elapsedMs = Date.now() - startedAt;

    // Must settle promptly (not wait for 5_000ms connectTimeoutMs)
    assert.ok(elapsedMs < 1_000, `Expected prompt abort, took ${elapsedMs}ms`);
    assert.equal(connectOutcome.ok, false);
    assert.match(
      connectOutcome.error instanceof Error ? connectOutcome.error.message : '',
      /aborted due to disconnect/i
    );
    assert.deepEqual(fakePending.disconnectCalls, [false]);
    assert.equal(getRedisClient(), null);
    assert.equal(isRedisReady(), false);
    assert.equal(capturedRetryStrategy?.(1), null);

    // Late socket errors on disposed pending client must not throw unhandled errors
    assert.doesNotThrow(() => {
      fakePending.emit('error', new Error('late socket reset'));
    });

    // A new connectRedis() after completed disconnect succeeds cleanly
    const freshFake = new FakeRedisClient();
    const freshHealth = await connectRedis({
      url: 'redis://127.0.0.1:6379',
      clientFactory: () => freshFake,
    });
    assert.equal(freshHealth.ok, true);
    assert.equal(getRedisClient(), freshFake);
    assert.equal(isRedisReady(), true);
  });

  test('disconnectRedis() during pending initial PING aborts promptly, disposes client, and allows fresh reconnect', async () => {
    const fakePendingPing = new FakeRedisClient();
    let capturedRetryStrategy: RedisOptions['retryStrategy'];
    let notifyPingStarted!: () => void;
    const pingStarted = new Promise<void>((resolve) => {
      notifyPingStarted = resolve;
    });

    fakePendingPing.pingImpl = () => {
      notifyPingStarted();
      return new Promise<string>(() => {
        // Intentionally never resolves; disconnectRedis() must abort promptly
      });
    };

    const connectPromise = connectRedis({
      url: 'redis://127.0.0.1:6379',
      pingTimeoutMs: 5_000,
      clientFactory: (_url, opts) => {
        capturedRetryStrategy = opts.retryStrategy;
        return fakePendingPing;
      },
    });

    await pingStarted;

    const startedAt = Date.now();
    const [, connectOutcome] = await Promise.all([
      disconnectRedis(),
      connectPromise.then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error })
      ),
    ]);
    const elapsedMs = Date.now() - startedAt;

    assert.ok(elapsedMs < 1_000, `Expected prompt abort during PING, took ${elapsedMs}ms`);
    assert.equal(connectOutcome.ok, false);
    assert.match(
      connectOutcome.error instanceof Error ? connectOutcome.error.message : '',
      /aborted due to disconnect/i
    );
    assert.deepEqual(fakePendingPing.disconnectCalls, [false]);
    assert.equal(getRedisClient(), null);
    assert.equal(isRedisReady(), false);
    assert.equal(capturedRetryStrategy?.(1), null);

    // Subsequent fresh connection succeeds cleanly
    const freshFake = new FakeRedisClient();
    const freshHealth = await connectRedis({
      url: 'redis://127.0.0.1:6379',
      clientFactory: () => freshFake,
    });
    assert.equal(freshHealth.ok, true);
    assert.equal(getRedisClient(), freshFake);
    assert.equal(isRedisReady(), true);
  });

  test('preserves internal/pre-existing close listeners while detaching only application-owned handlers and absorbing late errors', async () => {
    const { logger, getOutput } = createMemoryLogger('info');
    const fake = new FakeRedisClient();
    let internalCloseFired = 0;
    let internalReadyFired = 0;
    let connectSettledByInternalClose = false;

    // Simulate ioredis internal once('close') / once('ready') listeners attached on the instance
    fake.connectImpl = () =>
      new Promise<void>((resolve, reject) => {
        fake.once('ready', () => {
          internalReadyFired += 1;
          resolve();
        });
        fake.once('close', () => {
          internalCloseFired += 1;
          connectSettledByInternalClose = true;
          reject(new Error('Connection is closed.'));
        });
      });

    const connectPromise = connectRedis({
      url: 'redis://127.0.0.1:6379',
      connectTimeoutMs: 5_000,
      logger,
      clientFactory: () => fake,
    });

    await Promise.all([
      disconnectRedis(logger),
      connectPromise.catch(() => {}),
    ]);

    // Internal ioredis close listener MUST still fire when disconnect(false) emits 'close'
    assert.equal(internalCloseFired, 1);
    assert.equal(connectSettledByInternalClose, true);
    assert.equal(internalReadyFired, 0);

    // Application-owned handlers were removed (no new logs on reconnecting/ready/end/error)
    const logLenAfterDispose = getOutput().length;
    assert.equal(fake.listenerCount('reconnecting'), 0);
    assert.equal(fake.listenerCount('end'), 0);
    fake.emit('reconnecting', 250);
    fake.emit('end');
    assert.doesNotThrow(() => {
      fake.emit('error', new Error('late socket teardown error'));
    });
    assert.equal(getOutput().length, logLenAfterDispose);

    // Repeated disposal remains idempotent and safe
    await assert.doesNotReject(() => disconnectRedis(logger));
  });

  test('concurrent disconnectRedis() calls share one in-flight teardown and resolve only after quit() completes', async () => {
    const fake = new FakeRedisClient();
    let quitFinished = false;
    let releaseQuit!: () => void;
    const quitGate = new Promise<void>((resolve) => {
      releaseQuit = resolve;
    });

    fake.quitImpl = async () => {
      await quitGate;
      quitFinished = true;
      fake.status = 'end';
      fake.emit('end');
      return 'OK';
    };

    await connectRedis({
      url: 'redis://127.0.0.1:6379',
      clientFactory: () => fake,
    });

    let secondCallerResolvedEarly = false;
    const d1 = disconnectRedis();
    const d2 = disconnectRedis().then(() => {
      if (!quitFinished) {
        secondCallerResolvedEarly = true;
      }
    });

    // Yield to allow d2 a chance to erroneously resolve early before quit() finishes
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(quitFinished, false);
    assert.equal(secondCallerResolvedEarly, false);

    releaseQuit();
    await Promise.all([d1, d2]);

    assert.equal(quitFinished, true);
    assert.equal(secondCallerResolvedEarly, false);
    assert.equal(fake.quitCalls, 1);
    assert.equal(getRedisClient(), null);

    // Subsequent fresh connection works cleanly after shared disconnect finishes
    const freshFake = new FakeRedisClient();
    const freshHealth = await connectRedis({
      url: 'redis://127.0.0.1:6379',
      clientFactory: () => freshFake,
    });
    assert.equal(freshHealth.ok, true);
    assert.equal(getRedisClient(), freshFake);
  });

  test('connectRedisFromEnv() does not emit misleading non-production degraded warning on intentional shutdown abort', async () => {
    const { logger, getOutput } = createMemoryLogger('warn');
    const fakeStalled = new FakeRedisClient();
    fakeStalled.connectImpl = () =>
      new Promise<void>(() => {
        // Intentionally stalled until shutdown aborts it
      });

    let notifyStarted!: () => void;
    const redisStarted = new Promise<void>((resolve) => {
      notifyStarted = resolve;
    });

    const lifecycle = createServerLifecycle({
      env: { port: 0, nodeEnv: 'development' },
      host: '127.0.0.1',
      logger,
      async connectDb() {},
      async disconnectDb() {},
      async connectRedis() {
        const pending = connectRedisFromEnv(
          { redisUrl: 'redis://127.0.0.1:6379', isProduction: false },
          logger,
          { connectTimeoutMs: 5_000, clientFactory: () => fakeStalled }
        );
        notifyStarted();
        await pending;
      },
      disconnectRedis: () => disconnectRedis(logger),
      createHttpServer: () => http.createServer(),
    });

    const startPromise = lifecycle.start();
    await redisStarted;

    const exitCode = await lifecycle.shutdown('SIGINT');
    const startedServer = await startPromise;

    assert.equal(exitCode, 0);
    assert.equal(startedServer, null);
    assert.equal(
      getOutput().includes('continuing without Redis'),
      false,
      `Unexpected degraded-startup warning emitted during shutdown abort: ${getOutput()}`
    );
  });

  test('runtime recovery retries after established drop, resets progression on recovery, and stops on disposal', async () => {
    const { logger, getOutput } = createMemoryLogger('info');
    let capturedRetryStrategy: RedisOptions['retryStrategy'];
    const fake = new FakeRedisClient();

    await connectRedis({
      url: 'redis://127.0.0.1:6379',
      logger,
      retryBaseDelayMs: 250,
      maxRetryDelayMs: 30_000,
      retryJitterRatio: 0.2,
      retryRandomFn: () => 0.5,
      clientFactory: (_url, opts) => {
        capturedRetryStrategy = opts.retryStrategy;
        return fake;
      },
    });

    assert.ok(capturedRetryStrategy, 'retryStrategy must be configured');

    // Simulate runtime connection drop on established client
    fake.status = 'reconnecting';
    const d1 = capturedRetryStrategy(1);
    const d2 = capturedRetryStrategy(2);
    const d3 = capturedRetryStrategy(3);
    const d15 = capturedRetryStrategy(15);
    assert.equal(d1, 250);
    assert.equal(d2, 500);
    assert.equal(d3, 1_000);
    assert.equal(d15, 30_000);

    fake.emit('reconnecting', d1);
    assert.equal(isRedisReady(), false);

    // Simulate successful reconnection
    fake.status = 'ready';
    fake.emit('ready');
    assert.equal(isRedisReady(), true);

    // After recovery, attempt counter restarts at 1 (base delay)
    assert.equal(capturedRetryStrategy(1), 250);

    // Explicit disposal immediately stops all future retries
    await disconnectRedis(logger);
    assert.equal(capturedRetryStrategy(1), null);
    assert.match(getOutput(), /Redis client reconnected and ready/);
  });

  test('shutdown while Redis client is reconnecting skips quit(), disconnects safely, and prevents unhandled errors', async () => {
    const { logger, getOutput } = createMemoryLogger('info');
    let capturedRetryStrategy: RedisOptions['retryStrategy'];
    const fake = new FakeRedisClient();

    await connectRedis({
      url: 'redis://127.0.0.1:6379',
      logger,
      clientFactory: (_url, opts) => {
        capturedRetryStrategy = opts.retryStrategy;
        return fake;
      },
    });

    // Transition client into reconnecting state before shutdown
    fake.status = 'reconnecting';
    fake.throwOnDisconnect = true;

    await assert.doesNotReject(() => disconnectRedis(logger));

    assert.equal(fake.quitCalls, 0);
    assert.deepEqual(fake.disconnectCalls, [false]);
    assert.equal(getRedisClient(), null);
    assert.equal(capturedRetryStrategy?.(1), null);

    // Late socket error after teardown must be absorbed cleanly without throwing
    assert.doesNotThrow(() => {
      fake.emit('error', new Error('late disconnect socket error'));
    });
    assert.match(getOutput(), /Disconnected non-ready Redis client/);
  });

  test('connects once, prevents duplicate connections, logs reconnection events, and disconnects idempotently', async () => {
    const { logger, getOutput } = createMemoryLogger('info');
    let factoryCalls = 0;
    let capturedOptions: RedisOptions | undefined;
    const fake = new FakeRedisClient();

    const firstHealth = await connectRedis({
      url: 'redis://default:SecretRedisPass@127.0.0.1:6379',
      logger,
      clientFactory: (_url, opts) => {
        factoryCalls += 1;
        capturedOptions = opts;
        return fake;
      },
    });

    assert.equal(firstHealth.ok, true);
    assert.equal(firstHealth.state, 'connected');
    assert.equal(firstHealth.responsive, true);
    assert.equal(factoryCalls, 1);
    assert.equal(capturedOptions?.lazyConnect, true);
    assert.equal(capturedOptions?.enableOfflineQueue, false);
    assert.equal(capturedOptions?.maxRetriesPerRequest, 1);
    assert.equal(isRedisReady(), true);

    // Second connectRedis() reuses active ready client without creating a duplicate socket
    const secondHealth = await connectRedis({
      url: 'redis://default:SecretRedisPass@127.0.0.1:6379',
      logger,
      clientFactory: () => {
        factoryCalls += 1;
        return new FakeRedisClient();
      },
    });
    assert.equal(secondHealth.ok, true);
    assert.equal(factoryCalls, 1);

    // Emit reconnection and error events with secrets to verify safe handling and redaction
    fake.emit('reconnecting', 250);
    fake.emit(
      'error',
      new Error('Connection lost to rediss://user:SecretRedisPass@cache.example.net:6380')
    );

    await disconnectRedis(logger);
    assert.equal(fake.quitCalls, 1);
    assert.equal(getRedisClient(), null);
    assert.equal(isRedisReady(), false);

    // Idempotent second disconnect is a clean no-op
    await disconnectRedis(logger);
    assert.equal(fake.quitCalls, 1);

    const logs = getOutput();
    assert.match(logs, /Redis client reconnecting/);
    assert.match(logs, /\[REDACTED_REDIS_URI\]/);
    assert.equal(logs.includes('SecretRedisPass'), false);
  });

  test('detects Redis PING command timeout and returns degraded health status', async () => {
    const fake = new FakeRedisClient();
    fake.status = 'ready';
    fake.pingImpl = () =>
      new Promise<string>(() => {
        // Intentionally never resolves to simulate a stalled Redis server
      });

    const health = await checkRedisHealth(fake, 40);
    assert.equal(health.ok, false);
    assert.equal(health.state, 'degraded');
    assert.equal(health.responsive, false);
    assert.match(health.reason ?? '', /timed out/i);
  });

  test('handles initial connection failure safely without leaking credentials or leaving background reconnects', async () => {
    const { logger, getOutput } = createMemoryLogger('error');
    const fake = new FakeRedisClient();
    let capturedRetryStrategy: RedisOptions['retryStrategy'];
    fake.connectImpl = async () => {
      // Initial connection failure must not schedule runtime reconnects
      assert.equal(capturedRetryStrategy?.(1), null);
      throw new Error(
        'ECONNREFUSED redis://ops:UltraSecret99@127.0.0.1:6399 AUTH UltraSecret99'
      );
    };

    await assert.rejects(
      () =>
        connectRedis({
          url: 'redis://ops:UltraSecret99@127.0.0.1:6399',
          logger,
          clientFactory: (_url, opts) => {
            capturedRetryStrategy = opts.retryStrategy;
            return fake;
          },
        }),
      /Redis connection failed/
    );

    assert.equal(getRedisClient(), null);
    assert.deepEqual(fake.disconnectCalls, [false]);
    assert.equal(capturedRetryStrategy?.(1), null);

    const logs = getOutput();
    assert.equal(logs.includes('UltraSecret99'), false);
    assert.equal(logs.includes('ops:'), false);
    assert.match(logs, /\[REDACTED_REDIS_URI\]/);
  });

  test('forces non-reconnecting disconnect without unhandled errors if quit() fails during shutdown', async () => {
    const { logger, getOutput } = createMemoryLogger('warn');
    const fake = new FakeRedisClient();
    fake.quitImpl = async () => {
      throw new Error('Socket closed on redis://admin:QuitSecret@127.0.0.1:6379');
    };

    await connectRedis({
      url: 'redis://127.0.0.1:6379',
      logger,
      clientFactory: () => fake,
    });

    await disconnectRedis(logger, 100);
    assert.deepEqual(fake.disconnectCalls, [false]);
    assert.equal(getRedisClient(), null);

    const logs = getOutput();
    assert.equal(logs.includes('QuitSecret'), false);
    assert.match(logs, /forcing non-reconnecting disconnect/i);
  });

  test('enforces strict production vs non-production Redis startup and fallback policy', async () => {
    assert.equal(canUseInMemoryFallback({ isProduction: true }), false);
    assert.equal(canUseInMemoryFallback({ isProduction: false }), true);

    const failingFactory = () => {
      const fake = new FakeRedisClient();
      fake.connectImpl = async () => {
        throw new Error('ECONNREFUSED 127.0.0.1:6399');
      };
      return fake;
    };

    // Production MUST fail fast (never silently downgrade)
    await assert.rejects(
      () =>
        connectRedisFromEnv(
          { redisUrl: 'redis://127.0.0.1:6399', isProduction: true },
          undefined,
          { clientFactory: failingFactory }
        ),
      /Redis connection failed/
    );

    // Development/Test may explicitly degrade with warning (readiness still reports unavailable)
    const { logger, getOutput } = createMemoryLogger('warn');
    const devStatus = await connectRedisFromEnv(
      { redisUrl: 'redis://127.0.0.1:6399', isProduction: false },
      logger,
      { clientFactory: failingFactory }
    );
    assert.equal(devStatus.ok, false);
    assert.equal(devStatus.state, 'disconnected');
    assert.match(getOutput(), /continuing without Redis/i);
  });

  test('sanitizeRedisErrorMessage redacts all URI variants, password fields, and AUTH credentials', () => {
    const cases: Array<{ input: string; secret: string; expectedPattern: RegExp }> = [
      {
        input: 'Failed connecting to redis://user:PassOne@127.0.0.1:6379/0',
        secret: 'PassOne',
        expectedPattern: /\[REDACTED_REDIS_URI\]/,
      },
      {
        input: 'ECONNREFUSED redis://:secret@127.0.0.1:6379',
        secret: 'secret',
        expectedPattern: /\[REDACTED_REDIS_URI\]/,
      },
      {
        input: 'TLS error on rediss://default:TlsUserPass@cache.example.net:6380/0',
        secret: 'TlsUserPass',
        expectedPattern: /\[REDACTED_REDIS_URI\]/,
      },
      {
        input: 'TLS error on rediss://:TlsAnonPass@cache.example.net:6380',
        secret: 'TlsAnonPass',
        expectedPattern: /\[REDACTED_REDIS_URI\]/,
      },
      {
        input: 'Invalid config password=KvEqualSecret, host=127.0.0.1',
        secret: 'KvEqualSecret',
        expectedPattern: /password=\[REDACTED\]/,
      },
      {
        input: 'Options { "password": "JsonColonSecret", port: 6379 }',
        secret: 'JsonColonSecret',
        expectedPattern: /"password":\[REDACTED\]/,
      },
      {
        input: 'Redis handshake error password: SpaceColonSecret',
        secret: 'SpaceColonSecret',
        expectedPattern: /password:\[REDACTED\]/,
      },
      {
        input: 'Failed AUTH myPass123 on rediss://default:SecretToken@redis.example.net:6380/0',
        secret: 'myPass123',
        expectedPattern: /AUTH \[REDACTED\] on \[REDACTED_REDIS_URI\]/,
      },
      {
        input: 'Command failed: AUTH default AclSecret99',
        secret: 'AclSecret99',
        expectedPattern: /AUTH \[REDACTED\]/,
      },
    ];

    for (const c of cases) {
      const sanitized = sanitizeRedisErrorMessage(c.input);
      assert.equal(
        sanitized.includes(c.secret),
        false,
        `Secret "${c.secret}" leaked in: ${sanitized}`
      );
      assert.match(sanitized, c.expectedPattern);
    }
  });
});

describe('Server lifecycle integration with MongoDB and Redis (unit)', () => {
  afterEach(async () => {
    await disconnectRedis();
  });

  test('starts MongoDB -> Redis -> HTTP and shuts down HTTP -> Redis -> MongoDB even if Redis cleanup fails', async () => {
    const events: string[] = [];
    const { logger, getOutput } = createMemoryLogger('error');
    let redisDisconnectCount = 0;
    let dbDisconnectCount = 0;

    const lifecycle = createServerLifecycle({
      env: { port: 0, nodeEnv: 'test' },
      host: '127.0.0.1',
      logger,
      async connectDb() {
        events.push('db:connect');
      },
      async disconnectDb() {
        dbDisconnectCount += 1;
        events.push('db:disconnect');
      },
      async connectRedis() {
        events.push('redis:connect');
      },
      async disconnectRedis() {
        redisDisconnectCount += 1;
        events.push('redis:disconnect');
        throw new Error('Redis error on redis://admin:SecretPass@127.0.0.1:6379');
      },
      createHttpServer() {
        events.push('http:create');
        const srv = http.createServer();
        const origClose = srv.close.bind(srv);
        srv.close = ((cb?: (err?: Error) => void) => {
          events.push('http:close');
          return origClose(cb);
        }) as typeof srv.close;
        return srv;
      },
    });

    await lifecycle.start();
    assert.deepEqual(events, ['db:connect', 'redis:connect', 'http:create']);

    // Concurrent shutdowns remain idempotent and still disconnect MongoDB after Redis throws
    const [code1, code2] = await Promise.all([
      lifecycle.shutdown('SIGINT'),
      lifecycle.shutdown('SIGTERM'),
    ]);

    assert.equal(code1, 1);
    assert.equal(code2, 1);
    assert.equal(redisDisconnectCount, 1);
    assert.equal(dbDisconnectCount, 1);
    assert.deepEqual(events, [
      'db:connect',
      'redis:connect',
      'http:create',
      'http:close',
      'redis:disconnect',
      'db:disconnect',
    ]);
    assert.equal(getOutput().includes('SecretPass'), false);
  });

  test('signals prompt Redis disposal when shutdown arrives during in-flight Redis startup and never starts HTTP', async () => {
    const { logger } = createMemoryLogger('silent');
    const fakeStalledRedis = new FakeRedisClient();
    fakeStalledRedis.connectImpl = () =>
      new Promise<void>(() => {
        // Stalled TCP handshake that would otherwise wait 5_000ms
      });

    let httpCreated = false;
    let dbDisconnected = false;
    let notifyRedisConnecting!: () => void;
    const redisConnectingStarted = new Promise<void>((resolve) => {
      notifyRedisConnecting = resolve;
    });

    const lifecycle = createServerLifecycle({
      env: { port: 0, nodeEnv: 'production' },
      host: '127.0.0.1',
      logger,
      async connectDb() {},
      async disconnectDb() {
        dbDisconnected = true;
      },
      async connectRedis() {
        const pending = connectRedis({
          url: 'redis://127.0.0.1:6379',
          connectTimeoutMs: 5_000,
          logger,
          clientFactory: () => fakeStalledRedis,
        });
        notifyRedisConnecting();
        await pending;
      },
      disconnectRedis: () => disconnectRedis(logger),
      createHttpServer() {
        httpCreated = true;
        return http.createServer();
      },
    });

    const startPromise = lifecycle.start();
    await redisConnectingStarted;

    const shutdownStartedAt = Date.now();
    const exitCode = await lifecycle.shutdown('SIGTERM');
    const elapsedMs = Date.now() - shutdownStartedAt;
    const startedServer = await startPromise;

    assert.ok(elapsedMs < 1_000, `Expected prompt shutdown, took ${elapsedMs}ms`);
    assert.equal(exitCode, 0);
    assert.equal(startedServer, null);
    assert.equal(httpCreated, false);
    assert.equal(dbDisconnected, true);
    assert.deepEqual(fakeStalledRedis.disconnectCalls, [false]);
    assert.equal(getRedisClient(), null);
  });

  test('disconnects MongoDB if Redis startup fails, and disconnects both if HTTP listen fails', async () => {
    const { logger } = createMemoryLogger('silent');
    let dbDisconnected = false;

    const failRedisLifecycle = createServerLifecycle({
      env: { port: 0, nodeEnv: 'production' },
      host: '127.0.0.1',
      logger,
      async connectDb() {},
      async disconnectDb() {
        dbDisconnected = true;
      },
      async connectRedis() {
        throw new Error('Redis unreachable in production');
      },
      async disconnectRedis() {},
      createHttpServer: () => http.createServer(),
    });

    await assert.rejects(
      () => failRedisLifecycle.start(),
      /Redis unreachable in production/
    );
    assert.equal(dbDisconnected, true);

    const blocker = http.createServer();
    await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve));
    const occupiedPort = (blocker.address() as AddressInfo).port;

    let redisCleaned = false;
    let dbCleaned = false;

    try {
      const failListenLifecycle = createServerLifecycle({
        env: { port: occupiedPort, nodeEnv: 'test' },
        host: '127.0.0.1',
        logger,
        async connectDb() {},
        async disconnectDb() {
          dbCleaned = true;
        },
        async connectRedis() {},
        async disconnectRedis() {
          redisCleaned = true;
        },
        createHttpServer: () => http.createServer(),
      });

      await assert.rejects(() => failListenLifecycle.start());
      assert.equal(redisCleaned, true);
      assert.equal(dbCleaned, true);
    } finally {
      await new Promise<void>((resolve) => blocker.close(() => resolve()));
    }
  });
});

describe('Health & readiness endpoints (/api/health, /live, /ready)', () => {
  const testEnv = parseEnv({ NODE_ENV: 'test', LOG_LEVEL: 'silent' });
  const healthyDb: DatabaseHealthStatus = {
    ok: true,
    state: 'connected',
    isReplicaSet: true,
    isWritablePrimary: true,
    replicaSetName: 'rs0',
    latencyMs: 1.2,
  };
  const healthyRedis: RedisHealthStatus = {
    ok: true,
    state: 'connected',
    responsive: true,
    latencyMs: 0.5,
  };

  afterEach(async () => {
    await disconnectRedis();
  });

  test('returns 200 on /api/v1/health/ready when both MongoDB and Redis are healthy, and preserves legacy /api/health', async () => {
    const app = createApp({
      env: testEnv,
      healthChecks: {
        checkDatabase: async () => healthyDb,
        checkRedis: async () => healthyRedis,
      },
    });

    await withServer(app, async (baseUrl) => {
      const legacy = await fetch(`${baseUrl}/api/health`);
      assert.equal(legacy.status, 200);
      const legacyBody = (await legacy.json()) as Record<string, unknown>;
      assert.deepEqual(Object.keys(legacyBody).sort(), [
        'service',
        'status',
        'timestamp',
      ]);
      assert.equal(legacyBody.status, 'ok');
      assert.equal(legacyBody.service, 'api');

      const ready = await fetch(`${baseUrl}/api/v1/health/ready`);
      assert.equal(ready.status, 200);
      const readyBody = (await ready.json()) as {
        success: boolean;
        data: {
          status: string;
          service: string;
          checks: { mongodb: string; redis: string };
        };
        meta: { requestId: string };
      };
      assert.equal(readyBody.success, true);
      assert.equal(readyBody.data.status, 'ok');
      assert.deepEqual(readyBody.data.checks, { mongodb: 'up', redis: 'up' });
      assert.ok(readyBody.meta.requestId);
    });
  });

  test('transitions /api/v1/health/ready 200 -> 503 -> 200 across Redis outage and recovery while /live remains 200', async () => {
    const fake = new FakeRedisClient();
    await connectRedis({
      url: 'redis://127.0.0.1:6379',
      clientFactory: () => fake,
    });

    const app = createApp({
      env: testEnv,
      healthChecks: {
        checkDatabase: async () => healthyDb,
        checkRedis: () => checkRedisHealth(),
      },
    });

    await withServer(app, async (baseUrl) => {
      // 1. Healthy initially
      assert.equal((await fetch(`${baseUrl}/api/v1/health/live`)).status, 200);
      assert.equal((await fetch(`${baseUrl}/api/v1/health/ready`)).status, 200);

      // 2. Redis drops and enters reconnecting state -> /ready returns 503, /live stays 200
      fake.status = 'reconnecting';
      fake.emit('reconnecting', 250);
      assert.equal((await fetch(`${baseUrl}/api/v1/health/live`)).status, 200);
      const degradedReady = await fetch(`${baseUrl}/api/v1/health/ready`);
      assert.equal(degradedReady.status, 503);
      const degradedBody = (await degradedReady.json()) as {
        error: { details?: Array<{ field?: string; issue: string }> };
      };
      assert.deepEqual(degradedBody.error.details, [
        { field: 'redis', issue: 'unavailable' },
      ]);

      // 3. Redis recovers without restarting the API -> /ready automatically returns 200 again
      fake.status = 'ready';
      fake.emit('ready');
      assert.equal((await fetch(`${baseUrl}/api/v1/health/live`)).status, 200);
      const recoveredReady = await fetch(`${baseUrl}/api/v1/health/ready`);
      assert.equal(recoveredReady.status, 200);
      const recoveredBody = (await recoveredReady.json()) as {
        success: boolean;
        data: { checks: { mongodb: string; redis: string } };
      };
      assert.equal(recoveredBody.success, true);
      assert.deepEqual(recoveredBody.data.checks, { mongodb: 'up', redis: 'up' });
    });
  });

  test('returns sanitized 503 on /ready when MongoDB is unavailable while /live remains 200', async () => {
    const app = createApp({
      env: testEnv,
      healthChecks: {
        checkDatabase: async () => ({
          ok: false,
          state: 'disconnected',
          isReplicaSet: false,
          isWritablePrimary: false,
          replicaSetName: null,
          reason: 'Internal secret detail mongodb://admin:pw@host/db',
        }),
        checkRedis: async () => healthyRedis,
      },
    });

    await withServer(app, async (baseUrl) => {
      const live = await fetch(`${baseUrl}/api/v1/health/live`);
      assert.equal(live.status, 200);

      const ready = await fetch(`${baseUrl}/api/v1/health/ready`);
      assert.equal(ready.status, 503);
      const rawText = await ready.text();
      assert.equal(rawText.includes('mongodb://'), false);
      assert.equal(rawText.includes('admin:pw'), false);

      const body = JSON.parse(rawText) as {
        success: boolean;
        error: { code: string; details?: Array<{ field?: string; issue: string }> };
      };
      assert.equal(body.success, false);
      assert.equal(body.error.code, API_ERROR_CODES.SERVICE_UNAVAILABLE);
      assert.deepEqual(body.error.details, [
        { field: 'mongodb', issue: 'unavailable' },
      ]);
    });
  });

  test('returns sanitized 503 on /ready when Redis is unavailable or times out while /live remains 200', async () => {
    const fakeStalledRedis = new FakeRedisClient();
    fakeStalledRedis.status = 'ready';
    fakeStalledRedis.pingImpl = () =>
      new Promise<string>(() => {
        // Never resolves -> triggers bounded ping timeout
      });

    const app = createApp({
      env: testEnv,
      healthChecks: {
        checkDatabase: async () => healthyDb,
        checkRedis: () => checkRedisHealth(fakeStalledRedis, 30),
      },
    });

    await withServer(app, async (baseUrl) => {
      const live = await fetch(`${baseUrl}/api/v1/health/live`);
      assert.equal(live.status, 200);

      const ready = await fetch(`${baseUrl}/api/v1/health/ready`);
      assert.equal(ready.status, 503);
      const body = (await ready.json()) as {
        success: boolean;
        error: { code: string; details?: Array<{ field?: string; issue: string }> };
      };
      assert.equal(body.success, false);
      assert.equal(body.error.code, API_ERROR_CODES.SERVICE_UNAVAILABLE);
      assert.deepEqual(body.error.details, [
        { field: 'redis', issue: 'unavailable' },
      ]);
    });
  });

  test('reports both dependencies when MongoDB and Redis fail simultaneously and sanitizes custom error reasons before logging', async () => {
    const { logger, getOutput } = createMemoryLogger('warn');

    const app = createApp({
      env: testEnv,
      logger,
      healthChecks: {
        checkDatabase: async () => ({
          ok: false,
          state: 'disconnected',
          isReplicaSet: false,
          isWritablePrimary: false,
          replicaSetName: null,
          reason: 'Mongo unreachable at mongodb+srv://dbAdmin:SuperDbSecret@cluster.internal/app',
        }),
        checkRedis: async () => ({
          ok: false,
          state: 'degraded',
          responsive: false,
          reason: 'Failed AUTH default SuperRedisSecret on redis://:UriSecretPass@127.0.0.1:6379 password=InlinePwd',
        }),
      },
    });

    await withServer(app, async (baseUrl) => {
      const live = await fetch(`${baseUrl}/api/v1/health/live`);
      assert.equal(live.status, 200);

      const ready = await fetch(`${baseUrl}/api/v1/health/ready`);
      assert.equal(ready.status, 503);
      const rawResponse = await ready.text();

      for (const secret of [
        'SuperDbSecret',
        'SuperRedisSecret',
        'UriSecretPass',
        'InlinePwd',
      ]) {
        assert.equal(rawResponse.includes(secret), false);
      }

      const body = JSON.parse(rawResponse) as {
        success: boolean;
        error: { code: string; details?: Array<{ field?: string; issue: string }> };
      };
      assert.equal(body.success, false);
      assert.equal(body.error.code, API_ERROR_CODES.SERVICE_UNAVAILABLE);
      assert.deepEqual(body.error.details, [
        { field: 'mongodb', issue: 'unavailable' },
        { field: 'redis', issue: 'unavailable' },
      ]);

      // Verify internal warning logs defensively sanitized custom health-check reasons
      const logs = getOutput();
      assert.match(logs, /Readiness check failed/);
      assert.match(logs, /\[REDACTED_MONGODB_URI\]/);
      assert.match(logs, /\[REDACTED_REDIS_URI\]/);
      assert.match(logs, /AUTH \[REDACTED\]/);
      assert.match(logs, /password=\[REDACTED\]/);
      for (const secret of [
        'SuperDbSecret',
        'SuperRedisSecret',
        'UriSecretPass',
        'InlinePwd',
      ]) {
        assert.equal(
          logs.includes(secret),
          false,
          `Secret "${secret}" leaked into internal logs: ${logs}`
        );
      }
    });
  });
});

describe('Local Docker Redis integration (read-only PING verification)', () => {
  const env = parseEnv({ NODE_ENV: 'test' });

  afterEach(async () => {
    await disconnectRedis();
  });

  test('connects to local Docker Redis, verifies live PING PONG without mutating data, and disconnects cleanly', async () => {
    const health = await connectRedis({
      url: env.redisUrl,
      connectTimeoutMs: 5_000,
      commandTimeoutMs: 3_000,
      pingTimeoutMs: 2_000,
    });

    assert.equal(health.ok, true);
    assert.equal(health.state, 'connected');
    assert.equal(health.responsive, true);
    assert.equal(typeof health.latencyMs, 'number');
    assert.equal(isRedisReady(), true);

    const livePing = await checkRedisHealth();
    assert.equal(livePing.ok, true);
    assert.equal(livePing.responsive, true);

    await disconnectRedis();
    assert.equal(isRedisReady(), false);
    assert.equal(getRedisClient(), null);
  });

  test('real ioredis fails fast on an unused local port within bounded time without background reconnects', async () => {
    const unusedPort = await allocateUnusedLocalPort();
    const { logger, getOutput } = createMemoryLogger('warn');

    const startedAt = Date.now();
    await assert.rejects(
      () =>
        connectRedis({
          url: `redis://127.0.0.1:${unusedPort}`,
          logger,
          connectTimeoutMs: 1_000,
          commandTimeoutMs: 1_000,
          pingTimeoutMs: 1_000,
        }),
      /Redis connection failed/
    );
    const elapsedMs = Date.now() - startedAt;

    assert.ok(
      elapsedMs < 2_500,
      `Expected bounded initial failure on unused port, took ${elapsedMs}ms`
    );
    assert.equal(getRedisClient(), null);
    assert.equal(isRedisReady(), false);

    // Wait briefly to confirm no background reconnect loop or late unhandled error occurs
    await new Promise((resolve) => setTimeout(resolve, 150));
    const logs = getOutput();
    assert.equal(
      logs.includes('Redis client reconnecting'),
      false,
      `Unexpected background reconnect after initial failure: ${logs}`
    );
  });
});
