import type { Server } from 'node:http';
import { sanitizeMongoErrorMessage } from './config/database.js';
import type { AppEnv } from './config/env.js';
import { sanitizeRedisErrorMessage } from './config/redis.js';
import type { AppLogger } from './logger/logger.js';

const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000;

export interface ServerLifecycleDeps {
  env: Pick<AppEnv, 'port' | 'nodeEnv'>;
  logger: AppLogger;
  connectDb: () => Promise<unknown>;
  disconnectDb: () => Promise<void>;
  connectRedis?: () => Promise<unknown>;
  disconnectRedis?: () => Promise<void>;
  createHttpServer: () => Server;
  onStart?: () => void;
  onStop?: () => void;
  host?: string;
  shutdownTimeoutMs?: number;
}

export interface ServerLifecycle {
  start(): Promise<Server | null>;
  shutdown(signal: NodeJS.Signals): Promise<number>;
}

type RedisLifecycleState = 'idle' | 'connecting' | 'connected' | 'disconnected';

function listenServer(
  httpServer: Server,
  port: number,
  host?: string
): Promise<Server> {
  return new Promise<Server>((resolve, reject) => {
    const onError = (error: Error): void => {
      httpServer.off('listening', onListening);
      reject(error);
    };

    const onListening = (): void => {
      httpServer.off('error', onError);
      resolve(httpServer);
    };

    httpServer.once('error', onError);
    httpServer.once('listening', onListening);

    if (host !== undefined) {
      httpServer.listen(port, host);
    } else {
      httpServer.listen(port);
    }
  });
}

function closeHttpServer(
  httpServer: Server,
  shutdownTimeoutMs: number,
  logger: AppLogger
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        logger.warn(
          { shutdownTimeoutMs },
          'HTTP server close timed out; closing remaining idle/active connections'
        );
        httpServer.closeAllConnections?.();
      }
    }, shutdownTimeoutMs);
    timer.unref();

    httpServer.close((err) => {
      clearTimeout(timer);
      if (settled) {
        return;
      }
      settled = true;

      if (err) {
        logger.error(
          { errorName: err.name, errorMessage: err.message },
          'Error while closing HTTP server'
        );
        resolve(false);
        return;
      }

      resolve(true);
    });
  });
}

/**
 * Coordinates startup and graceful shutdown in deterministic order:
 *   Startup:  MongoDB -> Redis -> HTTP server listen
 *   Shutdown: HTTP server close -> Redis disconnect -> MongoDB disconnect
 *
 * When shutdown arrives while Redis is still connecting during startup,
 * Redis disposal is signaled promptly rather than waiting for the full
 * initial connection timeout, while preserving HTTP-before-Redis-before-MongoDB
 * ordering once the server is listening.
 *
 * Each shutdown step executes independently so a failure closing one resource
 * never prevents cleanup of the remaining resources.
 */
export function createServerLifecycle(
  deps: ServerLifecycleDeps
): ServerLifecycle {
  const {
    env,
    logger,
    connectDb,
    disconnectDb,
    connectRedis,
    disconnectRedis,
    createHttpServer,
    onStart,
    onStop,
    host,
    shutdownTimeoutMs = DEFAULT_SHUTDOWN_TIMEOUT_MS,
  } = deps;

  let server: Server | null = null;
  let dbConnected = false;
  let redisState: RedisLifecycleState = 'idle';
  let startupPromise: Promise<Server | null> | null = null;
  let shutdownPromise: Promise<number> | null = null;

  async function safeDisconnectRedis(
    context: string,
    allowWhileConnecting = false
  ): Promise<boolean> {
    if (!disconnectRedis) {
      return true;
    }

    const canDisconnect =
      redisState === 'connected' ||
      (allowWhileConnecting && redisState === 'connecting');
    if (!canDisconnect) {
      return true;
    }

    redisState = 'disconnected';
    try {
      await disconnectRedis();
      return true;
    } catch (error) {
      const rawMsg = error instanceof Error ? error.message : String(error);
      logger.error(
        {
          errorName: error instanceof Error ? error.name : 'Error',
          errorMessage: sanitizeRedisErrorMessage(rawMsg),
        },
        context
      );
      return false;
    }
  }

  async function safeDisconnectDb(context: string): Promise<boolean> {
    if (!dbConnected) {
      return true;
    }

    dbConnected = false;
    try {
      await disconnectDb();
      return true;
    } catch (error) {
      const rawMsg = error instanceof Error ? error.message : String(error);
      logger.error(
        {
          errorName: error instanceof Error ? error.name : 'Error',
          errorMessage: sanitizeMongoErrorMessage(rawMsg),
        },
        context
      );
      return false;
    }
  }

  async function start(): Promise<Server | null> {
    if (shutdownPromise !== null) {
      return null;
    }

    if (startupPromise !== null) {
      return startupPromise;
    }

    startupPromise = (async () => {
      try {
        await connectDb();
        dbConnected = true;

        if (shutdownPromise !== null) {
          return null;
        }

        if (connectRedis) {
          redisState = 'connecting';
          await connectRedis();
          if (redisState === 'connecting') {
            redisState = 'connected';
          }
        }

        if (shutdownPromise !== null) {
          return null;
        }

        const httpServer = createHttpServer();
        const listeningServer = await listenServer(httpServer, env.port, host);
        server = listeningServer;

        if (shutdownPromise !== null) {
          return null;
        }

        logger.info(
          { port: env.port, nodeEnv: env.nodeEnv },
          `API server listening on http://${host ?? 'localhost'}:${env.port}`
        );

        onStart?.();

        return listeningServer;
      } catch (error) {
        if (shutdownPromise !== null) {
          // Shutdown already requested; let shutdown() complete canonical cleanup
          // without triggering a separate startup-failure exit path.
          return null;
        }

        await safeDisconnectRedis(
          'Error while disconnecting from Redis after startup failure'
        );
        await safeDisconnectDb(
          'Error while disconnecting from MongoDB after startup failure'
        );
        throw error;
      }
    })();

    return startupPromise;
  }

  function shutdown(signal: NodeJS.Signals): Promise<number> {
    if (shutdownPromise !== null) {
      return shutdownPromise;
    }

    shutdownPromise = (async () => {
      logger.info({ signal }, 'Received shutdown signal; closing API server');

      let exitCode = 0;

      // If shutdown arrives while Redis is still connecting during startup,
      // signal Redis disposal promptly so startup settles without waiting for
      // the full initial connection timeout.
      let promptRedisClosePromise: Promise<boolean> | null = null;
      if (redisState === 'connecting' && disconnectRedis) {
        promptRedisClosePromise = safeDisconnectRedis(
          'Error while aborting in-flight Redis connection during shutdown',
          true
        );
      }

      if (startupPromise !== null) {
        try {
          await startupPromise;
        } catch {
          // Startup error is already handled by start() and its failure cleanup.
        }
      }

      // 1. Stop background workers & stop accepting new HTTP traffic first.
      onStop?.();
      if (server !== null) {
        const activeServer = server;
        server = null;
        const closedCleanly = await closeHttpServer(
          activeServer,
          shutdownTimeoutMs,
          logger
        );
        if (!closedCleanly) {
          exitCode = 1;
        }
      }

      // 2. Disconnect Redis independently of MongoDB cleanup.
      if (promptRedisClosePromise !== null) {
        const promptClosedCleanly = await promptRedisClosePromise;
        if (!promptClosedCleanly) {
          exitCode = 1;
        }
      }

      const redisClosedCleanly = await safeDisconnectRedis(
        'Error while disconnecting from Redis'
      );
      if (!redisClosedCleanly) {
        exitCode = 1;
      }

      // 3. Disconnect MongoDB last so DB remains available until HTTP & Redis close.
      const dbClosedCleanly = await safeDisconnectDb(
        'Error while disconnecting from MongoDB'
      );
      if (!dbClosedCleanly) {
        exitCode = 1;
      }

      logger.info({ exitCode }, 'API server shutdown complete');
      return exitCode;
    })();

    return shutdownPromise;
  }

  return {
    start,
    shutdown,
  };
}
