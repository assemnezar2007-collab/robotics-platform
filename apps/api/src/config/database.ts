import mongoose, { type ConnectOptions, type Connection } from 'mongoose';
import type { AppEnv } from './env.js';
import type { AppLogger } from '../logger/logger.js';

const DEFAULT_SERVER_SELECTION_TIMEOUT_MS = 5_000;
const DEFAULT_CONNECT_TIMEOUT_MS = 5_000;
const DEFAULT_SOCKET_TIMEOUT_MS = 45_000;
const DEFAULT_HEALTH_CHECK_TIMEOUT_MS = 3_000;
const DEFAULT_MAX_POOL_SIZE = 10;

export type DatabaseHealthState = 'connected' | 'disconnected' | 'degraded';

export interface DatabaseHealthStatus {
  ok: boolean;
  state: DatabaseHealthState;
  isReplicaSet: boolean;
  isWritablePrimary: boolean;
  replicaSetName: string | null;
  latencyMs?: number;
  reason?: string;
}

export interface ConnectDatabaseOptions {
  uri: string;
  logger?: AppLogger;
  isProduction?: boolean;
  serverSelectionTimeoutMS?: number;
  connectTimeoutMS?: number;
  socketTimeoutMS?: number;
  maxPoolSize?: number;
  requireReplicaSetPrimary?: boolean;
}

interface MongoHelloReply {
  ok?: number;
  isWritablePrimary?: boolean;
  setName?: string;
}

export function sanitizeMongoErrorMessage(message: string): string {
  return message.replace(
    /mongodb(?:\+srv)?:\/\/[^\s'"]+/gi,
    '[REDACTED_MONGODB_URI]'
  );
}

export function evaluateHelloReply(
  hello: MongoHelloReply,
  latencyMs?: number
): DatabaseHealthStatus {
  const isOk = hello.ok === 1;
  const replicaSetName =
    typeof hello.setName === 'string' && hello.setName.trim().length > 0
      ? hello.setName.trim()
      : null;
  const isReplicaSet = replicaSetName !== null;
  const isWritablePrimary = hello.isWritablePrimary === true;

  if (!isOk) {
    return {
      ok: false,
      state: 'degraded',
      isReplicaSet,
      isWritablePrimary,
      replicaSetName,
      ...(latencyMs !== undefined ? { latencyMs } : {}),
      reason: 'MongoDB hello command did not return ok=1',
    };
  }

  if (!isReplicaSet) {
    return {
      ok: false,
      state: 'degraded',
      isReplicaSet: false,
      isWritablePrimary,
      replicaSetName: null,
      ...(latencyMs !== undefined ? { latencyMs } : {}),
      reason:
        'MongoDB is running in standalone mode; a Replica Set is required for ACID transactions',
    };
  }

  if (!isWritablePrimary) {
    return {
      ok: false,
      state: 'degraded',
      isReplicaSet: true,
      isWritablePrimary: false,
      replicaSetName,
      ...(latencyMs !== undefined ? { latencyMs } : {}),
      reason: `MongoDB Replica Set "${replicaSetName}" does not currently have a writable PRIMARY`,
    };
  }

  return {
    ok: true,
    state: 'connected',
    isReplicaSet: true,
    isWritablePrimary: true,
    replicaSetName,
    ...(latencyMs !== undefined ? { latencyMs } : {}),
  };
}

export async function checkDatabaseHealth(
  connection: Connection = mongoose.connection,
  maxTimeMS = DEFAULT_HEALTH_CHECK_TIMEOUT_MS
): Promise<DatabaseHealthStatus> {
  if (connection.readyState !== 1 || !connection.db) {
    return {
      ok: false,
      state: 'disconnected',
      isReplicaSet: false,
      isWritablePrimary: false,
      replicaSetName: null,
      reason: 'MongoDB connection is not active',
    };
  }

  const startNs = process.hrtime.bigint();
  try {
    const hello = (await connection.db
      .admin()
      .command({ hello: 1, maxTimeMS })) as MongoHelloReply;
    const latencyMs = Number(
      (Number(process.hrtime.bigint() - startNs) / 1_000_000).toFixed(2)
    );
    return evaluateHelloReply(hello, latencyMs);
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      state: 'degraded',
      isReplicaSet: false,
      isWritablePrimary: false,
      replicaSetName: null,
      reason: sanitizeMongoErrorMessage(rawMsg),
    };
  }
}

export async function connectDatabase(
  options: ConnectDatabaseOptions
): Promise<DatabaseHealthStatus> {
  const {
    uri,
    logger,
    isProduction = false,
    serverSelectionTimeoutMS = DEFAULT_SERVER_SELECTION_TIMEOUT_MS,
    connectTimeoutMS = DEFAULT_CONNECT_TIMEOUT_MS,
    socketTimeoutMS = DEFAULT_SOCKET_TIMEOUT_MS,
    maxPoolSize = DEFAULT_MAX_POOL_SIZE,
    requireReplicaSetPrimary = true,
  } = options;

  mongoose.set('strictQuery', true);

  const connectOptions: ConnectOptions = {
    serverSelectionTimeoutMS,
    connectTimeoutMS,
    socketTimeoutMS,
    maxPoolSize,
    autoIndex: !isProduction,
  };

  try {
    await mongoose.connect(uri, connectOptions);
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : String(error);
    const safeMessage = sanitizeMongoErrorMessage(rawMsg);
    logger?.error(
      {
        errorName: error instanceof Error ? error.name : 'Error',
        errorMessage: safeMessage,
      },
      'Failed to connect to MongoDB'
    );
    throw new Error(`MongoDB connection failed: ${safeMessage}`);
  }

  const health = await checkDatabaseHealth(mongoose.connection);

  if (requireReplicaSetPrimary && !health.ok) {
    await mongoose.disconnect();
    const reason =
      health.reason ?? 'MongoDB Replica Set writable PRIMARY check failed';
    logger?.error(
      {
        isReplicaSet: health.isReplicaSet,
        isWritablePrimary: health.isWritablePrimary,
        replicaSetName: health.replicaSetName,
        reason,
      },
      'MongoDB connection rejected because Replica Set PRIMARY is not ready'
    );
    throw new Error(`MongoDB Replica Set readiness failed: ${reason}`);
  }

  logger?.info(
    {
      dbName: mongoose.connection.name,
      replicaSetName: health.replicaSetName,
      isWritablePrimary: health.isWritablePrimary,
      latencyMs: health.latencyMs,
    },
    'Connected to MongoDB Replica Set PRIMARY'
  );

  return health;
}

export async function connectDatabaseFromEnv(
  env: Pick<AppEnv, 'mongodbUri' | 'isProduction'>,
  logger?: AppLogger
): Promise<DatabaseHealthStatus> {
  return connectDatabase({
    uri: env.mongodbUri,
    isProduction: env.isProduction,
    ...(logger !== undefined ? { logger } : {}),
  });
}

export async function disconnectDatabase(logger?: AppLogger): Promise<void> {
  if (mongoose.connection.readyState === 0) {
    return;
  }

  await mongoose.disconnect();
  logger?.info('Disconnected from MongoDB');
}
