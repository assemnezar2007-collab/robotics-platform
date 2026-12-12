import { Redis, type RedisOptions } from 'ioredis';
import type { AppEnv } from './env.js';
import type { AppLogger } from '../logger/logger.js';

const DEFAULT_CONNECT_TIMEOUT_MS = 5_000;
const DEFAULT_COMMAND_TIMEOUT_MS = 3_000;
const DEFAULT_PING_TIMEOUT_MS = 2_000;
const DEFAULT_QUIT_TIMEOUT_MS = 3_000;
const DEFAULT_RETRY_BASE_DELAY_MS = 250;
const DEFAULT_MAX_RETRY_DELAY_MS = 30_000;
const DEFAULT_RETRY_JITTER_RATIO = 0.2;
const REDIS_ABORTED_MESSAGE = 'Redis connection aborted due to disconnect';

export type RedisHealthState = 'connected' | 'disconnected' | 'degraded';

export interface RedisHealthStatus {
  ok: boolean;
  state: RedisHealthState;
  responsive: boolean;
  latencyMs?: number;
  reason?: string;
}

export type RedisEventListener = (...args: unknown[]) => void;

export interface RedisClientLike {
  readonly status: string;
  connect(): Promise<void>;
  ping(): Promise<string>;
  quit(): Promise<string>;
  disconnect(reconnect?: boolean): void;
  call?(
    command: string,
    ...args: Array<string | number | Buffer>
  ): Promise<unknown>;
  on(event: string, listener: RedisEventListener): this;
  off?(event: string, listener: RedisEventListener): this;
  removeListener?(event: string, listener: RedisEventListener): this;
  removeAllListeners?(event?: string): this;
}

export type RedisClientFactory = (
  url: string,
  options: RedisOptions
) => RedisClientLike;

export interface RedisRetryStrategyOptions {
  baseDelayMs?: number;
  maxDelayMs?: number;
  jitterRatio?: number;
  randomFn?: () => number;
  isDisposed?: () => boolean;
}

export interface ConnectRedisOptions {
  url: string;
  logger?: AppLogger;
  connectTimeoutMs?: number;
  commandTimeoutMs?: number;
  pingTimeoutMs?: number;
  retryBaseDelayMs?: number;
  maxRetryDelayMs?: number;
  retryJitterRatio?: number;
  retryRandomFn?: () => number;
  clientFactory?: RedisClientFactory;
}

class RedisConnectionAbortedError extends Error {
  public readonly isDisconnectAbort = true;

  constructor(message = REDIS_ABORTED_MESSAGE) {
    super(message);
    this.name = 'RedisConnectionAbortedError';
  }
}

export function isRedisConnectionAbortedError(error: unknown): boolean {
  return (
    error instanceof RedisConnectionAbortedError ||
    (error instanceof Error &&
      'isDisconnectAbort' in error &&
      (error as { isDisconnectAbort?: unknown }).isDisconnectAbort === true)
  );
}

interface AttachedListenerRecord {
  event: string;
  listener: RedisEventListener;
}

interface ManagedRedisClient {
  client: RedisClientLike;
  abortController: AbortController;
  established: boolean;
  disposed: boolean;
  tornDown: boolean;
  reconnectAttempts: number;
  attachedListeners: AttachedListenerRecord[];
  errorGuardAttached: boolean;
}

let connectionEpoch = 0;
let activeClientEntry: ManagedRedisClient | null = null;
let pendingClientEntry: ManagedRedisClient | null = null;
let connectInFlight: Promise<RedisHealthStatus> | null = null;
let disconnectInFlight: Promise<void> | null = null;

export function sanitizeRedisErrorMessage(message: string): string {
  return message
    .replace(/rediss?:\/\/[^\s'"]+/gi, '[REDACTED_REDIS_URI]')
    .replace(
      /(["']?password["']?)\s*([=:])\s*(?:"[^"]*"|'[^']*'|[^\s,;}\]]+)/gi,
      '$1$2[REDACTED]'
    )
    .replace(
      /\bAUTH\s+(?:"[^"]*"|'[^']*'|[^\s'"]+)(?:\s+(?!(?:on|at|for|to|from|failed|error|with)\b)(?:"[^"]*"|'[^']*'|[^\s'"]+))?/gi,
      'AUTH [REDACTED]'
    );
}

/**
 * Runtime reconnect strategy using capped exponential backoff with bounded jitter.
 * Never permanently stops runtime recovery due to a fixed attempt count; returns
 * `null` only when the managed client has been explicitly disposed or shutdown began.
 */
export function createRedisRetryStrategy(
  options: RedisRetryStrategyOptions = {}
): (times: number) => number | null {
  const baseDelayMs = Math.max(1, options.baseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? DEFAULT_MAX_RETRY_DELAY_MS);
  const jitterRatio = Math.min(1, Math.max(0, options.jitterRatio ?? DEFAULT_RETRY_JITTER_RATIO));
  const randomFn = options.randomFn ?? Math.random;
  const isDisposed = options.isDisposed ?? (() => false);

  return (times: number): number | null => {
    if (isDisposed()) {
      return null;
    }

    const attempt = Math.max(1, Math.floor(times));
    const exponent = Math.min(attempt - 1, 30);
    const exponentialDelay = Math.min(baseDelayMs * 2 ** exponent, maxDelayMs);

    if (jitterRatio === 0) {
      return Math.max(1, Math.min(maxDelayMs, Math.round(exponentialDelay)));
    }

    const clampedRandom = Math.min(1, Math.max(0, randomFn()));
    const jitterFactor = 1 + (clampedRandom * 2 - 1) * jitterRatio;
    const jitteredDelay = Math.round(exponentialDelay * jitterFactor);

    return Math.max(1, Math.min(maxDelayMs, jitteredDelay));
  };
}

export function canUseInMemoryFallback(
  env: Pick<AppEnv, 'isProduction'>
): boolean {
  return !env.isProduction;
}

export function getRedisClient(): RedisClientLike | null {
  if (activeClientEntry === null || activeClientEntry.disposed) {
    return null;
  }
  return activeClientEntry.client;
}

export function isRedisReady(): boolean {
  const client = getRedisClient();
  return client !== null && client.status === 'ready';
}

function withTimeoutAndAbort<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
  signal?: AbortSignal
): Promise<T> {
  // Prevent unhandled rejections if timeout or abort settles before `promise`.
  promise.catch(() => {});

  return new Promise<T>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new RedisConnectionAbortedError());
      return;
    }

    const cleanup = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = (): void => {
      cleanup();
      reject(new RedisConnectionAbortedError());
    };

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(timeoutMessage));
    }, timeoutMs);
    timer.unref();

    signal?.addEventListener('abort', onAbort, { once: true });

    promise.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (err) => {
        cleanup();
        reject(err);
      }
    );
  });
}

function removeSpecificListener(
  client: RedisClientLike,
  event: string,
  listener: RedisEventListener
): void {
  try {
    if (typeof client.off === 'function') {
      client.off(event, listener);
      return;
    }
    if (typeof client.removeListener === 'function') {
      client.removeListener(event, listener);
    }
  } catch {
    // Ignore listener cleanup errors on mocks or already-closed clients.
  }
}

/**
 * Detaches ONLY the exact application-owned event listeners registered by
 * `attachClientEventHandlers()`, preserving all ioredis internal lifecycle
 * listeners (such as internal `ready`/`close` handlers used by `connect()`).
 *
 * Installs a single no-op `'error'` guard BEFORE removing the application
 * error handler so late socket teardown errors can never throw unhandled
 * EventEmitter `'error'` exceptions.
 */
function detachAppListenersAndKeepErrorGuard(entry: ManagedRedisClient): void {
  if (!entry.errorGuardAttached) {
    entry.errorGuardAttached = true;
    try {
      entry.client.on('error', () => {
        // Absorb late socket teardown errors after explicit disposal.
      });
    } catch {
      // Ignore if client cannot accept listeners.
    }
  }

  const listenersToRemove = entry.attachedListeners.splice(0);
  for (const { event, listener } of listenersToRemove) {
    removeSpecificListener(entry.client, event, listener);
  }
}

function safeForceDisconnect(client: RedisClientLike): void {
  try {
    client.disconnect(false);
  } catch {
    // Ignore teardown errors so disposal never throws unhandled errors.
  }
}

function disposeManagedClient(entry: ManagedRedisClient): void {
  entry.disposed = true;
  if (entry.tornDown) {
    return;
  }
  entry.tornDown = true;
  detachAppListenersAndKeepErrorGuard(entry);
  safeForceDisconnect(entry.client);
}

function attachClientEventHandlers(
  entry: ManagedRedisClient,
  logger?: AppLogger
): void {
  let wasReconnecting = false;

  const register = (event: string, listener: RedisEventListener): void => {
    entry.client.on(event, listener);
    entry.attachedListeners.push({ event, listener });
  };

  register('error', (error: unknown) => {
    if (entry.disposed) {
      return;
    }
    const rawMsg = error instanceof Error ? error.message : String(error);
    logger?.warn(
      {
        errorName: error instanceof Error ? error.name : 'Error',
        errorMessage: sanitizeRedisErrorMessage(rawMsg),
      },
      'Redis client error'
    );
  });

  register('reconnecting', (delayMs: unknown) => {
    if (entry.disposed) {
      return;
    }
    wasReconnecting = true;
    logger?.warn(
      {
        delayMs: typeof delayMs === 'number' ? delayMs : undefined,
        attempt: entry.reconnectAttempts > 0 ? entry.reconnectAttempts : undefined,
      },
      'Redis client reconnecting'
    );
  });

  register('ready', () => {
    if (entry.disposed) {
      return;
    }
    entry.reconnectAttempts = 0;
    if (wasReconnecting) {
      wasReconnecting = false;
      logger?.info('Redis client reconnected and ready');
      return;
    }
    logger?.info('Redis client ready');
  });

  register('end', () => {
    if (entry.disposed) {
      return;
    }
    logger?.info('Redis connection closed');
  });
}

export async function checkRedisHealth(
  client: RedisClientLike | null = getRedisClient(),
  pingTimeoutMs = DEFAULT_PING_TIMEOUT_MS,
  signal?: AbortSignal
): Promise<RedisHealthStatus> {
  if (!client || client.status !== 'ready') {
    return {
      ok: false,
      state: 'disconnected',
      responsive: false,
      reason: 'Redis client is not connected and ready',
    };
  }

  const startNs = process.hrtime.bigint();
  try {
    const reply = await withTimeoutAndAbort(
      client.ping(),
      pingTimeoutMs,
      `Redis PING timed out after ${pingTimeoutMs}ms`,
      signal
    );
    const latencyMs = Number(
      (Number(process.hrtime.bigint() - startNs) / 1_000_000).toFixed(2)
    );

    if (reply !== 'PONG') {
      return {
        ok: false,
        state: 'degraded',
        responsive: false,
        latencyMs,
        reason: `Unexpected Redis PING response: "${String(reply)}"`,
      };
    }

    return {
      ok: true,
      state: 'connected',
      responsive: true,
      latencyMs,
    };
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      state: 'degraded',
      responsive: false,
      reason: sanitizeRedisErrorMessage(rawMsg),
    };
  }
}

export async function connectRedis(
  options: ConnectRedisOptions
): Promise<RedisHealthStatus> {
  if (connectInFlight !== null) {
    return connectInFlight;
  }

  if (
    activeClientEntry !== null &&
    !activeClientEntry.disposed &&
    activeClientEntry.client.status === 'ready'
  ) {
    return checkRedisHealth(activeClientEntry.client, options.pingTimeoutMs);
  }

  const {
    url,
    logger,
    connectTimeoutMs = DEFAULT_CONNECT_TIMEOUT_MS,
    commandTimeoutMs = DEFAULT_COMMAND_TIMEOUT_MS,
    pingTimeoutMs = DEFAULT_PING_TIMEOUT_MS,
    retryBaseDelayMs = DEFAULT_RETRY_BASE_DELAY_MS,
    maxRetryDelayMs = DEFAULT_MAX_RETRY_DELAY_MS,
    retryJitterRatio = DEFAULT_RETRY_JITTER_RATIO,
    retryRandomFn,
    clientFactory = (redisUrl, redisOptions) =>
      new Redis(redisUrl, redisOptions) as unknown as RedisClientLike,
  } = options;

  const myEpoch = ++connectionEpoch;

  const currentPromise: Promise<RedisHealthStatus> = (async () => {
    // Tear down any stale non-ready client before creating a fresh one.
    if (activeClientEntry !== null) {
      const stale = activeClientEntry;
      activeClientEntry = null;
      disposeManagedClient(stale);
    }

    const abortController = new AbortController();
    let entry: ManagedRedisClient | null = null;

    const runtimeRetryStrategy = createRedisRetryStrategy({
      baseDelayMs: retryBaseDelayMs,
      maxDelayMs: maxRetryDelayMs,
      jitterRatio: retryJitterRatio,
      ...(retryRandomFn !== undefined ? { randomFn: retryRandomFn } : {}),
      isDisposed: () => entry === null || entry.disposed,
    });

    const redisOptions: RedisOptions = {
      lazyConnect: true,
      connectTimeout: connectTimeoutMs,
      commandTimeout: commandTimeoutMs,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: (times: number): number | null => {
        // Distinguish initial startup failure from runtime recovery:
        // fail fast during initial connect and stop immediately once disposed.
        if (entry === null || entry.disposed || !entry.established) {
          return null;
        }
        entry.reconnectAttempts = times;
        return runtimeRetryStrategy(times);
      },
    };

    const client = clientFactory(url, redisOptions);
    entry = {
      client,
      abortController,
      established: false,
      disposed: false,
      tornDown: false,
      reconnectAttempts: 0,
      attachedListeners: [],
      errorGuardAttached: false,
    };

    // Track the pending client BEFORE awaiting connect/PING so disconnectRedis()
    // can immediately invalidate and dispose of it if shutdown arrives mid-connect.
    pendingClientEntry = entry;
    attachClientEventHandlers(entry, logger);

    try {
      await withTimeoutAndAbort(
        client.connect(),
        connectTimeoutMs,
        `Redis connection timed out after ${connectTimeoutMs}ms`,
        abortController.signal
      );

      if (myEpoch !== connectionEpoch || entry.disposed) {
        throw new RedisConnectionAbortedError();
      }

      const health = await checkRedisHealth(
        client,
        pingTimeoutMs,
        abortController.signal
      );

      if (myEpoch !== connectionEpoch || entry.disposed) {
        throw new RedisConnectionAbortedError();
      }

      if (!health.ok) {
        throw new Error(health.reason ?? 'Redis PING health check failed');
      }

      entry.established = true;
      if (pendingClientEntry === entry) {
        pendingClientEntry = null;
      }
      activeClientEntry = entry;

      logger?.info(
        { latencyMs: health.latencyMs },
        'Connected to Redis and verified PING'
      );
      return health;
    } catch (error) {
      if (pendingClientEntry === entry) {
        pendingClientEntry = null;
      }
      if (activeClientEntry === entry) {
        activeClientEntry = null;
      }
      disposeManagedClient(entry);

      const rawMsg = error instanceof Error ? error.message : String(error);
      const safeMessage = sanitizeRedisErrorMessage(rawMsg);

      if (
        myEpoch !== connectionEpoch ||
        abortController.signal.aborted ||
        isRedisConnectionAbortedError(error)
      ) {
        logger?.info(
          { reason: safeMessage },
          'Aborted in-flight Redis connection due to disconnect'
        );
        throw new RedisConnectionAbortedError();
      }

      logger?.error(
        {
          errorName: error instanceof Error ? error.name : 'Error',
          errorMessage: safeMessage,
        },
        'Failed to connect to Redis'
      );
      throw new Error(`Redis connection failed: ${safeMessage}`);
    }
  })();

  connectInFlight = currentPromise;

  try {
    return await currentPromise;
  } finally {
    if (connectInFlight === currentPromise) {
      connectInFlight = null;
    }
  }
}

export async function connectRedisFromEnv(
  env: Pick<AppEnv, 'redisUrl' | 'isProduction'>,
  logger?: AppLogger,
  overrides: Partial<Omit<ConnectRedisOptions, 'url' | 'logger'>> = {}
): Promise<RedisHealthStatus> {
  try {
    return await connectRedis({
      url: env.redisUrl,
      ...(logger !== undefined ? { logger } : {}),
      ...overrides,
    });
  } catch (error) {
    if (isRedisConnectionAbortedError(error)) {
      // Intentional abort triggered by disposal/shutdown — do not log a
      // misleading "continuing without Redis" degraded-startup warning.
      throw error;
    }

    if (env.isProduction) {
      // Production must never silently downgrade or ignore Redis unavailability.
      throw error;
    }

    const rawMsg = error instanceof Error ? error.message : String(error);
    const safeMessage = sanitizeRedisErrorMessage(rawMsg);
    logger?.warn(
      { reason: safeMessage },
      'Redis unavailable in non-production environment; continuing without Redis (readiness checks will report unavailable)'
    );
    return {
      ok: false,
      state: 'disconnected',
      responsive: false,
      reason: safeMessage,
    };
  }
}

export async function disconnectRedis(
  logger?: AppLogger,
  quitTimeoutMs = DEFAULT_QUIT_TIMEOUT_MS
): Promise<void> {
  // Share the in-flight teardown when no new pending/active connection has
  // started since that teardown began.
  if (
    disconnectInFlight !== null &&
    pendingClientEntry === null &&
    activeClientEntry === null &&
    connectInFlight === null
  ) {
    return disconnectInFlight;
  }

  // Advance epoch immediately so any in-flight connectRedis() cannot become active.
  connectionEpoch += 1;

  const priorDisconnect = disconnectInFlight;

  const pending = pendingClientEntry;
  pendingClientEntry = null;

  const active = activeClientEntry;
  activeClientEntry = null;

  const inFlight = connectInFlight;
  if (inFlight !== null) {
    connectInFlight = null;
  }

  const currentDisconnect: Promise<void> = (async () => {
    if (pending !== null) {
      pending.disposed = true;
      pending.abortController.abort();
      disposeManagedClient(pending);
    }

    if (inFlight !== null) {
      await inFlight.catch(() => {
        // In-flight rejection is expected after abort/disposal.
      });
    }

    if (active !== null) {
      // Mark disposed immediately so runtime retryStrategy returns null on any drop.
      active.disposed = true;
      const previousStatus = active.client.status;

      if (previousStatus === 'end') {
        active.tornDown = true;
        detachAppListenersAndKeepErrorGuard(active);
      } else if (previousStatus !== 'ready') {
        // Avoid issuing QUIT against a client that is not ready (e.g. reconnecting/connecting).
        disposeManagedClient(active);
        logger?.info(
          { status: previousStatus },
          'Disconnected non-ready Redis client'
        );
      } else {
        try {
          await withTimeoutAndAbort(
            active.client.quit(),
            quitTimeoutMs,
            `Redis quit timed out after ${quitTimeoutMs}ms`
          );
          active.tornDown = true;
          detachAppListenersAndKeepErrorGuard(active);
          logger?.info('Disconnected from Redis cleanly');
        } catch (error) {
          const rawMsg = error instanceof Error ? error.message : String(error);
          logger?.warn(
            { errorMessage: sanitizeRedisErrorMessage(rawMsg) },
            'Graceful Redis quit failed; forcing non-reconnecting disconnect'
          );
          disposeManagedClient(active);
        }
      }
    }

    if (priorDisconnect !== null) {
      await priorDisconnect;
    }
  })();

  disconnectInFlight = currentDisconnect;

  try {
    await currentDisconnect;
  } finally {
    if (disconnectInFlight === currentDisconnect) {
      disconnectInFlight = null;
    }
  }
}
