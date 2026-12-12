import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Writable } from 'node:stream';
import test, { after, afterEach, before, describe } from 'node:test';
import mongoose, { type ClientSession, type Connection } from 'mongoose';
import {
  checkDatabaseHealth,
  connectDatabase,
  disconnectDatabase,
  evaluateHelloReply,
  sanitizeMongoErrorMessage,
} from '../src/config/database.js';
import { parseEnv } from '../src/config/env.js';
import { createLogger } from '../src/logger/logger.js';
import { createServerLifecycle } from '../src/server-lifecycle.js';
import { withTransaction } from '../src/utils/transaction.js';

function buildIsolatedTestMongoUri(baseUri: string, testDbName: string): string {
  const parsed = new URL(baseUri);
  parsed.pathname = `/${testDbName}`;
  return parsed.toString();
}

function createMemoryLogger(level: 'error' | 'warn' | 'info' | 'silent' = 'error') {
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

describe('Database health evaluation, timeout & credential sanitization (unit)', () => {
  test('checkDatabaseHealth reports disconnected when connection is inactive', async () => {
    const fakeDisconnected = { readyState: 0 } as unknown as Connection;
    const health = await checkDatabaseHealth(fakeDisconnected);
    assert.equal(health.ok, false);
    assert.equal(health.state, 'disconnected');
    assert.equal(health.isReplicaSet, false);
    assert.equal(health.isWritablePrimary, false);
    assert.equal(health.replicaSetName, null);
  });

  test('checkDatabaseHealth passes bounded maxTimeMS to the hello command and sanitizes timeouts', async () => {
    let capturedCommand: Record<string, unknown> | undefined;

    const fakeHealthyConn = {
      readyState: 1,
      db: {
        admin() {
          return {
            async command(cmd: Record<string, unknown>) {
              capturedCommand = cmd;
              return { ok: 1, setName: 'rs0', isWritablePrimary: true };
            },
          };
        },
      },
    } as unknown as Connection;

    const health = await checkDatabaseHealth(fakeHealthyConn);
    assert.equal(health.ok, true);
    assert.deepEqual(capturedCommand, { hello: 1, maxTimeMS: 3000 });

    const fakeTimeoutConn = {
      readyState: 1,
      db: {
        admin() {
          return {
            async command() {
              throw new Error(
                'operation exceeded time limit on mongodb://admin:TopSecret@127.0.0.1:27017/db'
              );
            },
          };
        },
      },
    } as unknown as Connection;

    const degraded = await checkDatabaseHealth(fakeTimeoutConn, 2500);
    assert.equal(degraded.ok, false);
    assert.equal(degraded.state, 'degraded');
    assert.equal(degraded.reason?.includes('TopSecret'), false);
    assert.equal(degraded.reason?.includes('admin:'), false);
    assert.match(degraded.reason ?? '', /\[REDACTED_MONGODB_URI\]/);
  });

  test('evaluateHelloReply rejects standalone MongoDB without a replica set', () => {
    const health = evaluateHelloReply({ ok: 1, isWritablePrimary: true }, 1.2);
    assert.equal(health.ok, false);
    assert.equal(health.state, 'degraded');
    assert.equal(health.isReplicaSet, false);
    assert.match(health.reason ?? '', /standalone/i);
  });

  test('evaluateHelloReply rejects non-primary replica set member', () => {
    const health = evaluateHelloReply(
      { ok: 1, setName: 'rs0', isWritablePrimary: false },
      1.5
    );
    assert.equal(health.ok, false);
    assert.equal(health.state, 'degraded');
    assert.equal(health.isReplicaSet, true);
    assert.equal(health.isWritablePrimary, false);
    assert.equal(health.replicaSetName, 'rs0');
  });

  test('evaluateHelloReply accepts writable replica set PRIMARY', () => {
    const health = evaluateHelloReply(
      { ok: 1, setName: 'rs0', isWritablePrimary: true },
      0.8
    );
    assert.equal(health.ok, true);
    assert.equal(health.state, 'connected');
    assert.equal(health.isReplicaSet, true);
    assert.equal(health.isWritablePrimary, true);
    assert.equal(health.replicaSetName, 'rs0');
  });

  test('sanitizeMongoErrorMessage redacts representative MongoDB URI formats and credentials', () => {
    const cases = [
      'Failed connecting to mongodb+srv://admin:TopSecret123!@cluster.example.net/db?retryWrites=true',
      'Auth error on "mongodb://app_user:p%40ssw0rd@10.0.0.5:27017/robotics_platform?authSource=admin"',
      "Timeout for 'mongodb://127.0.0.1:27017/robotics_platform?replicaSet=rs0'",
      'Primary unreachable at MONGODB://root:secret@mongo-1:27017,mongo-2:27017/prod',
    ];

    for (const raw of cases) {
      const sanitized = sanitizeMongoErrorMessage(raw);
      assert.equal(sanitized.includes('TopSecret123!'), false);
      assert.equal(sanitized.includes('p%40ssw0rd'), false);
      assert.equal(sanitized.includes('secret'), false);
      assert.equal(/mongodb(?:\+srv)?:\/\//i.test(sanitized), false);
      assert.match(sanitized, /\[REDACTED_MONGODB_URI\]/);
    }
  });
});

describe('withTransaction error handling, retries & cleanup (unit)', () => {
  test('rejects inactive connections before starting a session', async () => {
    const inactiveConn = { readyState: 0 } as unknown as Connection;
    await assert.rejects(
      () => withTransaction(async () => 'ok', { connection: inactiveConn }),
      /database connection is not active/i
    );
  });

  test('forwards transactionOptions, handles official driver retries, and returns final result', async () => {
    let endedSessions = 0;
    let attempts = 0;
    let forwardedOptions: unknown;

    const fakeSession = {
      async withTransaction(fn: () => Promise<void>, options?: unknown) {
        forwardedOptions = options;
        // Simulate official MongoDB driver retrying once after a TransientTransactionError
        for (let i = 0; i < 2; i += 1) {
          try {
            await fn();
            return;
          } catch (err) {
            if (i === 1) throw err;
          }
        }
      },
      async endSession() {
        endedSessions += 1;
      },
    } as unknown as ClientSession;

    const fakeConn = {
      readyState: 1,
      async startSession() {
        return fakeSession;
      },
    } as unknown as Connection;

    const txOptions = {
      readPreference: 'primary' as const,
      readConcern: { level: 'majority' as const },
      writeConcern: { w: 'majority' as const },
    };

    const result = await withTransaction(
      async () => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error('Simulated TransientTransactionError');
        }
        return { attempt: attempts, ok: true };
      },
      { connection: fakeConn, transactionOptions: txOptions }
    );

    assert.equal(attempts, 2);
    assert.deepEqual(result, { attempt: 2, ok: true });
    assert.deepEqual(forwardedOptions, txOptions);
    assert.equal(endedSessions, 1);
  });

  test('preserves original transaction error when endSession() also fails', async () => {
    let endSessionCalled = false;
    const primaryError = new Error('Primary domain failure');

    const fakeSession = {
      async withTransaction(fn: () => Promise<void>) {
        await fn();
      },
      async endSession() {
        endSessionCalled = true;
        throw new Error('Secondary session cleanup failure');
      },
    } as unknown as ClientSession;

    const fakeConn = {
      readyState: 1,
      async startSession() {
        return fakeSession;
      },
    } as unknown as Connection;

    await assert.rejects(
      () =>
        withTransaction(
          async () => {
            throw primaryError;
          },
          { connection: fakeConn }
        ),
      (err: unknown) => err === primaryError
    );
    assert.equal(endSessionCalled, true);
  });

  test('surfaces cleanup error rather than silently succeeding if endSession() fails after commit', async () => {
    const fakeSession = {
      async withTransaction(fn: () => Promise<void>) {
        await fn();
      },
      async endSession() {
        throw new Error('Session pool closed unexpectedly');
      },
    } as unknown as ClientSession;

    const fakeConn = {
      readyState: 1,
      async startSession() {
        return fakeSession;
      },
    } as unknown as Connection;

    await assert.rejects(
      () => withTransaction(async () => 'committed-value', { connection: fakeConn }),
      /MongoDB transaction committed, but session cleanup failed: Session pool closed unexpectedly/
    );
  });
});

describe('Server startup & graceful shutdown lifecycle (unit)', () => {
  test('connects MongoDB before listening, closes HTTP before disconnecting DB, and is idempotent', async () => {
    const events: string[] = [];
    const { logger } = createMemoryLogger('silent');
    let httpCloseCount = 0;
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
      createHttpServer() {
        events.push('http:create');
        const srv = http.createServer((_req, res) => {
          res.writeHead(200);
          res.end('ok');
        });
        const originalClose = srv.close.bind(srv);
        srv.close = ((cb?: (err?: Error) => void) => {
          httpCloseCount += 1;
          events.push('http:close:start');
          return originalClose((err) => {
            events.push('http:close:done');
            cb?.(err);
          });
        }) as typeof srv.close;
        return srv;
      },
    });

    const srv = await lifecycle.start();
    assert.ok(srv?.listening);
    assert.deepEqual(events, ['db:connect', 'http:create']);

    // Invoke shutdown concurrently twice to verify idempotency
    const [code1, code2] = await Promise.all([
      lifecycle.shutdown('SIGINT'),
      lifecycle.shutdown('SIGTERM'),
    ]);

    assert.equal(code1, 0);
    assert.equal(code2, 0);
    assert.equal(httpCloseCount, 1);
    assert.equal(dbDisconnectCount, 1);
    assert.deepEqual(events, [
      'db:connect',
      'http:create',
      'http:close:start',
      'http:close:done',
      'db:disconnect',
    ]);
  });

  test('disconnects MongoDB cleanly when HTTP listen fails with EADDRINUSE', async () => {
    const blocker = http.createServer();
    await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', resolve));
    const occupiedPort = (blocker.address() as AddressInfo).port;

    let dbDisconnected = false;
    const { logger } = createMemoryLogger('silent');

    try {
      const lifecycle = createServerLifecycle({
        env: { port: occupiedPort, nodeEnv: 'test' },
        host: '127.0.0.1',
        logger,
        async connectDb() {
          // MongoDB connected successfully before listen
        },
        async disconnectDb() {
          dbDisconnected = true;
        },
        createHttpServer: () => http.createServer(),
      });

      await assert.rejects(
        () => lifecycle.start(),
        (err: unknown) =>
          err instanceof Error &&
          (err as NodeJS.ErrnoException).code === 'EADDRINUSE'
      );
      assert.equal(dbDisconnected, true);
    } finally {
      await new Promise<void>((resolve) => blocker.close(() => resolve()));
    }
  });

  test('does not start listening and disconnects MongoDB if shutdown arrives during startup', async () => {
    let releaseConnect!: () => void;
    const connectGate = new Promise<void>((resolve) => {
      releaseConnect = resolve;
    });

    let createHttpServerCalled = false;
    let disconnectCount = 0;
    const { logger } = createMemoryLogger('silent');

    const lifecycle = createServerLifecycle({
      env: { port: 0, nodeEnv: 'test' },
      host: '127.0.0.1',
      logger,
      async connectDb() {
        await connectGate;
      },
      async disconnectDb() {
        disconnectCount += 1;
      },
      createHttpServer() {
        createHttpServerCalled = true;
        return http.createServer();
      },
    });

    const startPromise = lifecycle.start();
    const shutdownPromise = lifecycle.shutdown('SIGTERM');

    releaseConnect();

    const [startedServer, exitCode] = await Promise.all([
      startPromise,
      shutdownPromise,
    ]);

    assert.equal(startedServer, null);
    assert.equal(createHttpServerCalled, false);
    assert.equal(disconnectCount, 1);
    assert.equal(exitCode, 0);
  });

  test('sanitizes MongoDB disconnect error logs during shutdown', async () => {
    const { logger, getOutput } = createMemoryLogger('error');

    const lifecycle = createServerLifecycle({
      env: { port: 0, nodeEnv: 'test' },
      host: '127.0.0.1',
      logger,
      async connectDb() {},
      async disconnectDb() {
        throw new Error(
          'Disconnect failed on mongodb+srv://ops:VerySecret99@prod.example.net/db'
        );
      },
      createHttpServer: () => http.createServer(),
    });

    await lifecycle.start();
    const exitCode = await lifecycle.shutdown('SIGTERM');
    assert.equal(exitCode, 1);

    const output = getOutput();
    assert.equal(output.includes('VerySecret99'), false);
    assert.equal(output.includes('ops:'), false);
    assert.match(output, /\[REDACTED_MONGODB_URI\]/);
  });
});

describe('MongoDB connection failure & disconnect idempotency (integration)', () => {
  afterEach(async () => {
    await disconnectDatabase();
  });

  test('handles unreachable MongoDB connection failure without leaking credentials in logs', async () => {
    const { logger, getOutput } = createMemoryLogger('error');

    await assert.rejects(
      () =>
        connectDatabase({
          uri: 'mongodb://secretUser:SuperSecretPass99@127.0.0.1:27999/unreachable_test?directConnection=true',
          logger,
          serverSelectionTimeoutMS: 500,
          connectTimeoutMS: 500,
        }),
      /MongoDB connection failed/
    );

    const joinedLogs = getOutput();
    assert.equal(joinedLogs.includes('SuperSecretPass99'), false);
    assert.equal(joinedLogs.includes('secretUser'), false);
    assert.equal(mongoose.connection.readyState, 0);
  });

  test('disconnectDatabase is idempotent when already disconnected', async () => {
    await disconnectDatabase();
    assert.equal(mongoose.connection.readyState, 0);

    await disconnectDatabase();
    assert.equal(mongoose.connection.readyState, 0);
  });
});

describe('MongoDB Replica Set readiness & transactions (isolated integration)', () => {
  const env = parseEnv({ NODE_ENV: 'test' });
  const tempDbName = `_test_stage_b_${Date.now()}_${randomUUID().slice(0, 8)}`;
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

  test('verifies local Docker MongoDB Replica Set writable PRIMARY readiness', async () => {
    assert.equal(mongoose.connection.name, tempDbName);
    const liveHealth = await checkDatabaseHealth();
    assert.equal(liveHealth.ok, true);
    assert.equal(liveHealth.state, 'connected');
    assert.equal(liveHealth.isReplicaSet, true);
    assert.equal(liveHealth.isWritablePrimary, true);
    assert.equal(liveHealth.replicaSetName, 'rs0');
    assert.equal(typeof liveHealth.latencyMs, 'number');
  });

  test('commits a multi-document transaction across two independent collections and cleans up session', async () => {
    const db = mongoose.connection.db;
    assert.ok(db, 'Expected active MongoDB db handle');

    const suffix = randomUUID().slice(0, 8);
    const colAName = `tx_commit_a_${suffix}`;
    const colBName = `tx_commit_b_${suffix}`;
    await Promise.all([db.createCollection(colAName), db.createCollection(colBName)]);

    const colA = db.collection(colAName);
    const colB = db.collection(colBName);
    let capturedSession: ClientSession | null = null;

    const txResult = await withTransaction(async (session) => {
      capturedSession = session;
      await colA.insertOne({ _id: 'order-1' as never, total: 5000 }, { session });
      await colB.insertOne(
        { _id: 'ledger-1' as never, orderId: 'order-1', delta: -1 },
        { session }
      );
      return { committed: true };
    });

    assert.deepEqual(txResult, { committed: true });
    assert.ok(capturedSession);
    assert.equal((capturedSession as ClientSession).hasEnded, true);
    assert.equal(await colA.countDocuments({ _id: 'order-1' as never }), 1);
    assert.equal(await colB.countDocuments({ _id: 'ledger-1' as never }), 1);
  });

  test('aborts and rolls back writes across two independent collections without swallowing error', async () => {
    const db = mongoose.connection.db;
    assert.ok(db, 'Expected active MongoDB db handle');

    const suffix = randomUUID().slice(0, 8);
    const colAName = `tx_rollback_a_${suffix}`;
    const colBName = `tx_rollback_b_${suffix}`;
    await Promise.all([db.createCollection(colAName), db.createCollection(colBName)]);

    const colA = db.collection(colAName);
    const colB = db.collection(colBName);
    let capturedSession: ClientSession | null = null;

    await assert.rejects(
      () =>
        withTransaction(async (session) => {
          capturedSession = session;
          await colA.insertOne({ _id: 'order-rb' as never, total: 9900 }, { session });
          await colB.insertOne(
            { _id: 'ledger-rb' as never, orderId: 'order-rb', delta: -1 },
            { session }
          );
          throw new Error('Simulated domain invariant failure');
        }),
      /Simulated domain invariant failure/
    );

    assert.ok(capturedSession);
    assert.equal((capturedSession as ClientSession).hasEnded, true);
    assert.equal(await colA.countDocuments({ _id: 'order-rb' as never }), 0);
    assert.equal(await colB.countDocuments({ _id: 'ledger-rb' as never }), 0);
  });
});
