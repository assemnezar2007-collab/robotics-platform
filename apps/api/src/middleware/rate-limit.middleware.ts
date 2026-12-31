import { createHash } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import {
  ipKeyGenerator,
  rateLimit,
  type ClientRateLimitInfo,
  type IncrementResponse,
  type Options as RateLimitOptions,
  type Store,
} from 'express-rate-limit';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import { validateAuthContext } from '../authorization/auth-context.js';
import type { AppEnv } from '../config/env.js';
import {
  getRedisClient,
  sanitizeRedisErrorMessage,
  type RedisClientLike,
} from '../config/redis.js';
import { RateLimitError, ServiceUnavailableError } from '../errors/index.js';
import type { AppLogger } from '../logger/logger.js';

export type RateLimitRedisFailurePolicy = 'fail-closed' | 'memory-fallback';

const DEFAULT_MAX_MEMORY_FALLBACK_ENTRIES = 10_000;
const HEALTH_PATHS = new Set<string>([
  '/api/health',
  '/api/v1/health/live',
  '/api/v1/health/ready',
]);

class RedisRateLimitUnavailableError extends Error {
  constructor(message = 'Shared Redis client is unavailable') {
    super(message);
    this.name = 'RedisRateLimitUnavailableError';
  }
}

interface MemoryRateLimitEntry {
  totalHits: number;
  resetAtMs: number;
}

/**
 * Strictly bounded in-memory rate-limit store for explicit non-production
 * fallback ONLY. Never used in production.
 */
class BoundedMemoryFallbackStore {
  private readonly entries = new Map<string, MemoryRateLimitEntry>();
  private windowMs = 60_000;

  constructor(private readonly maxEntries = DEFAULT_MAX_MEMORY_FALLBACK_ENTRIES) {}

  init(windowMs: number): void {
    this.windowMs = windowMs;
  }

  private pruneExpired(nowMs: number): void {
    for (const [key, entry] of this.entries) {
      if (entry.resetAtMs <= nowMs) {
        this.entries.delete(key);
      }
    }
  }

  increment(key: string): IncrementResponse {
    const nowMs = Date.now();
    const existing = this.entries.get(key);

    if (existing && existing.resetAtMs > nowMs) {
      existing.totalHits += 1;
      return {
        totalHits: existing.totalHits,
        resetTime: new Date(existing.resetAtMs),
      };
    }

    if (this.entries.size >= this.maxEntries) {
      this.pruneExpired(nowMs);
    }

    if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }

    const resetAtMs = nowMs + this.windowMs;
    this.entries.set(key, { totalHits: 1, resetAtMs });
    return {
      totalHits: 1,
      resetTime: new Date(resetAtMs),
    };
  }

  decrement(key: string): void {
    const existing = this.entries.get(key);
    if (!existing) {
      return;
    }
    existing.totalHits = Math.max(0, existing.totalHits - 1);
    if (existing.totalHits === 0) {
      this.entries.delete(key);
    }
  }

  resetKey(key: string): void {
    this.entries.delete(key);
  }

  get(key: string): ClientRateLimitInfo | undefined {
    const nowMs = Date.now();
    const existing = this.entries.get(key);
    if (!existing || existing.resetAtMs <= nowMs) {
      this.entries.delete(key);
      return undefined;
    }
    return {
      totalHits: existing.totalHits,
      resetTime: new Date(existing.resetAtMs),
    };
  }
}

export interface ResilientRateLimitStoreOptions {
  prefix: string;
  isProduction: boolean;
  onRedisUnavailable?: RateLimitRedisFailurePolicy;
  getClient?: () => RedisClientLike | null;
  logger?: AppLogger;
  maxMemoryFallbackEntries?: number;
}

/**
 * `express-rate-limit` Store backed by `rate-limit-redis` and the shared
 * singleton `ioredis` client from `config/redis.ts` (never opens a second Redis client).
 *
 * Failure policy:
 *  - Production ALWAYS fails closed with HTTP 503 (`ServiceUnavailableError`)
 *    when Redis is unavailable — never silently degrades to in-memory limits.
 *  - Non-production may explicitly use a strictly bounded in-memory fallback
 *    or fail-closed mode, and automatically resumes Redis when Redis recovers.
 */
export class ResilientRedisRateLimitStore implements Store {
  public readonly prefix: string;
  public readonly localKeys = false;

  private readonly effectiveFailurePolicy: RateLimitRedisFailurePolicy;
  private readonly getClient: () => RedisClientLike | null;
  private readonly logger: AppLogger | undefined;
  private readonly redisStore: RedisStore;
  private readonly memoryFallback: BoundedMemoryFallbackStore | null;
  private degradedWarningLogged = false;

  constructor(options: ResilientRateLimitStoreOptions) {
    this.prefix = options.prefix;
    this.getClient = options.getClient ?? getRedisClient;
    this.logger = options.logger;

    // Production MUST never downgrade to in-memory rate limiting, regardless of caller options.
    this.effectiveFailurePolicy = options.isProduction
      ? 'fail-closed'
      : (options.onRedisUnavailable ?? 'memory-fallback');

    this.memoryFallback =
      this.effectiveFailurePolicy === 'memory-fallback'
        ? new BoundedMemoryFallbackStore(options.maxMemoryFallbackEntries)
        : null;

    this.redisStore = new RedisStore({
      prefix: this.prefix,
      sendCommand: async (...args: string[]): Promise<RedisReply> => {
        const client = this.getClient();
        if (
          !client ||
          client.status !== 'ready' ||
          typeof client.call !== 'function'
        ) {
          throw new RedisRateLimitUnavailableError();
        }
        const [command, ...commandArgs] = args;
        if (!command) {
          throw new Error('Empty Redis rate-limit command');
        }
        return (await client.call(command, ...commandArgs)) as RedisReply;
      },
    });
  }

  init(options: RateLimitOptions): void {
    this.memoryFallback?.init(options.windowMs);
    // Absorb startup-time SCRIPT LOAD rejection if Redis is not yet connected;
    // rate-limit-redis automatically reloads scripts on NOSCRIPT once Redis is ready.
    void this.redisStore.init(options).catch(() => {});
  }

  private handleRedisFailure(error: unknown, key: string): IncrementResponse {
    const rawMsg = error instanceof Error ? error.message : String(error);
    const safeReason = sanitizeRedisErrorMessage(rawMsg);

    if (this.effectiveFailurePolicy === 'fail-closed' || !this.memoryFallback) {
      this.logger?.error(
        {
          namespace: this.prefix,
          reason: safeReason,
        },
        'Distributed rate limiter unavailable; failing closed'
      );
      throw new ServiceUnavailableError(
        'Rate limiting service is temporarily unavailable'
      );
    }

    if (!this.degradedWarningLogged) {
      this.degradedWarningLogged = true;
      this.logger?.warn(
        {
          namespace: this.prefix,
          reason: safeReason,
        },
        'Redis unavailable for non-production rate limiter; using bounded in-memory fallback'
      );
    }

    return this.memoryFallback.increment(key);
  }

  async increment(key: string): Promise<IncrementResponse> {
    const client = this.getClient();
    if (
      !client ||
      client.status !== 'ready' ||
      typeof client.call !== 'function'
    ) {
      return this.handleRedisFailure(new RedisRateLimitUnavailableError(), key);
    }

    try {
      const response = await this.redisStore.increment(key);
      if (this.degradedWarningLogged) {
        this.degradedWarningLogged = false;
        this.logger?.info(
          { namespace: this.prefix },
          'Redis recovered; distributed rate limiting restored'
        );
      }
      return response;
    } catch (error) {
      return this.handleRedisFailure(error, key);
    }
  }

  async get(key: string): Promise<ClientRateLimitInfo | undefined> {
    const client = this.getClient();
    if (
      !client ||
      client.status !== 'ready' ||
      typeof client.call !== 'function'
    ) {
      return this.memoryFallback?.get(key);
    }
    try {
      return await this.redisStore.get(key);
    } catch {
      return this.memoryFallback?.get(key);
    }
  }

  async decrement(key: string): Promise<void> {
    const client = this.getClient();
    if (
      !client ||
      client.status !== 'ready' ||
      typeof client.call !== 'function'
    ) {
      this.memoryFallback?.decrement(key);
      return;
    }
    try {
      await this.redisStore.decrement(key);
    } catch {
      this.memoryFallback?.decrement(key);
    }
  }

  async resetKey(key: string): Promise<void> {
    this.memoryFallback?.resetKey(key);
    const client = this.getClient();
    if (
      !client ||
      client.status !== 'ready' ||
      typeof client.call !== 'function'
    ) {
      return;
    }
    try {
      await this.redisStore.resetKey(key);
    } catch {
      // Ignore reset errors during outages.
    }
  }
}

function sanitizeNamespace(namespace: string): string {
  const cleaned = namespace.trim().replace(/[^a-zA-Z0-9:_-]/g, '_');
  if (cleaned.length === 0) {
    throw new RangeError('Rate limiter namespace must not be empty');
  }
  return cleaned;
}

/**
 * Extracts a safe, normalized client IP strictly from Express's trust-proxy-aware
 * `req.ip` (falling back to `req.socket.remoteAddress`). Never reads untrusted
 * `X-Forwarded-For` headers directly.
 */
export function extractNormalizedClientIp(req: Request): string {
  const rawIp = req.ip || req.socket?.remoteAddress || 'unknown';
  if (rawIp === 'unknown') {
    return 'unknown';
  }
  const normalizedV4 = rawIp.startsWith('::ffff:') ? rawIp.slice(7) : rawIp;
  return ipKeyGenerator(normalizedV4, 56);
}

/**
 * Builds an isolated rate-limit key:
 *  - Authenticated requests (`req.auth` verified): `user:<userId>`
 *  - Anonymous requests: `ip:<normalizedIp>`
 */
export function buildRateLimitKey(req: Request): string {
  const validAuth = validateAuthContext(req.auth);
  if (validAuth !== null) {
    return `user:${validAuth.userId}`;
  }
  return `ip:${extractNormalizedClientIp(req)}`;
}

const BASIC_EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Produces a privacy-preserving SHA-256 digest key for a normalized email address.
 * Returns `null` for missing or malformed email values so secondary per-account
 * limiters never create unbounded keys for invalid input (primary IP limits still apply).
 */
export function hashEmailRateLimitKey(rawEmail: unknown): string | null {
  if (typeof rawEmail !== 'string') {
    return null;
  }
  const normalized = rawEmail.trim().toLowerCase();
  if (
    normalized.length < 3 ||
    normalized.length > 254 ||
    !BASIC_EMAIL_SHAPE.test(normalized)
  ) {
    return null;
  }
  const digest = createHash('sha256')
    .update(normalized)
    .digest('hex')
    .slice(0, 32);
  return `acct:${digest}`;
}

export interface CreateRateLimiterOptions {
  namespace: string;
  windowMs: number;
  limit: number;
  env: Pick<AppEnv, 'isProduction'>;
  logger?: AppLogger;
  onRedisUnavailable?: RateLimitRedisFailurePolicy;
  getRedisClient?: () => RedisClientLike | null;
  keyGenerator?: (req: Request) => string;
  skip?: (req: Request) => boolean;
  message?: string;
  skipHealthChecks?: boolean;
  maxMemoryFallbackEntries?: number;
}

export function createRateLimiter(
  options: CreateRateLimiterOptions
): RequestHandler {
  const safeNamespace = sanitizeNamespace(options.namespace);
  const prefix = `rl:${safeNamespace}:`;

  const store = new ResilientRedisRateLimitStore({
    prefix,
    isProduction: options.env.isProduction,
    ...(options.onRedisUnavailable !== undefined
      ? { onRedisUnavailable: options.onRedisUnavailable }
      : {}),
    ...(options.getRedisClient !== undefined
      ? { getClient: options.getRedisClient }
      : {}),
    ...(options.logger !== undefined ? { logger: options.logger } : {}),
    ...(options.maxMemoryFallbackEntries !== undefined
      ? { maxMemoryFallbackEntries: options.maxMemoryFallbackEntries }
      : {}),
  });

  const skipHealthChecks = options.skipHealthChecks ?? true;
  const errorMessage =
    options.message ?? 'Too many requests. Please try again later.';

  return rateLimit({
    windowMs: options.windowMs,
    limit: options.limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    passOnStoreError: false,
    store,
    keyGenerator: (req) =>
      options.keyGenerator ? options.keyGenerator(req) : buildRateLimitKey(req),
    skip: (req) => {
      if (options.skip?.(req)) {
        return true;
      }
      if (!skipHealthChecks) {
        return false;
      }
      const path = (req.originalUrl.split('?')[0] ?? req.path).trim();
      return HEALTH_PATHS.has(path);
    },
    validate: {
      // Express's `req.ip` already enforces `app.get('trust proxy')` strictly;
      // disable noisy console warnings when clients send spoofed X-Forwarded-For headers.
      xForwardedForHeader: false,
      keyGeneratorIpFallback: false,
    },
    handler: (req, res, next) => {
      const resetTime = (req as Request & { rateLimit?: { resetTime?: Date } })
        .rateLimit?.resetTime;
      const retryAfterSeconds =
        resetTime instanceof Date
          ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1_000))
          : Math.max(1, Math.ceil(options.windowMs / 1_000));

      res.setHeader('Retry-After', String(retryAfterSeconds));
      next(new RateLimitError(errorMessage));
    },
  });
}

export interface PresetRateLimiterDeps {
  env: Pick<AppEnv, 'isProduction'>;
  logger?: AppLogger;
  onRedisUnavailable?: RateLimitRedisFailurePolicy;
  getRedisClient?: () => RedisClientLike | null;
}

/**
 * Reusable preset for general API traffic (100 requests per 15 minutes).
 */
export function createGeneralApiRateLimiter(
  deps: PresetRateLimiterDeps
): RequestHandler {
  return createRateLimiter({
    namespace: 'api:general',
    windowMs: 15 * 60 * 1_000,
    limit: 100,
    skip: (req) => {
      const path = (req.originalUrl.split('?')[0] ?? req.path).trim();
      return (
        path.startsWith('/api/v1/webhooks/') ||
        path.startsWith('/api/v1/storage/local/download/')
      );
    },
    ...deps,
  });
}

/**
 * Reusable preset for sensitive authentication endpoints (10 requests per 15 minutes).
 */
export function createAuthRateLimiter(
  deps: PresetRateLimiterDeps
): RequestHandler {
  return createRateLimiter({
    namespace: 'auth:sensitive',
    windowMs: 15 * 60 * 1_000,
    limit: 10,
    message: 'Too many authentication attempts. Please try again later.',
    ...deps,
  });
}

export interface AuthOperationRateLimiters {
  login: readonly RequestHandler[];
  register: readonly RequestHandler[];
  refresh: readonly RequestHandler[];
  verifyEmail: readonly RequestHandler[];
  resendVerification: readonly RequestHandler[];
  forgotPassword: readonly RequestHandler[];
  resetPassword: readonly RequestHandler[];
  changePassword: RequestHandler;
}

export interface AuthOperationRateLimitDeps extends PresetRateLimiterDeps {
  namespacePrefix?: string;
  windowMs?: number;
  limit?: number;
  accountLimit?: number;
  maxMemoryFallbackEntries?: number;
}

function createEmailAccountRateLimiter(
  namespace: string,
  windowMs: number,
  limit: number,
  message: string,
  deps: PresetRateLimiterDeps & { maxMemoryFallbackEntries?: number }
): RequestHandler {
  return createRateLimiter({
    namespace,
    windowMs,
    limit,
    message,
    skipHealthChecks: false,
    skip: (req) => {
      const body = req.body as Record<string, unknown> | undefined;
      return hashEmailRateLimitKey(body?.email) === null;
    },
    keyGenerator: (req) => {
      const body = req.body as Record<string, unknown> | undefined;
      return hashEmailRateLimitKey(body?.email) ?? buildRateLimitKey(req);
    },
    ...deps,
  });
}

/**
 * Operation-isolated rate limiters for sensitive authentication endpoints.
 *
 * Each operation uses its own Redis namespace so traffic on one endpoint
 * (e.g., failed `/login` attempts) cannot starve `/refresh` or `/verify-email`.
 * Login, forgot-password, and resend-verification enforce BOTH a primary IP
 * limiter (runs first, covering malformed requests) AND a secondary
 * per-account limiter keyed by a SHA-256 digest of the normalized email.
 */
export function createAuthOperationRateLimiters(
  deps: AuthOperationRateLimitDeps
): AuthOperationRateLimiters {
  const prefix = deps.namespacePrefix ? `${deps.namespacePrefix}:` : '';
  const defaultWindowMs = deps.windowMs ?? 15 * 60 * 1_000;
  const shared: PresetRateLimiterDeps & { maxMemoryFallbackEntries?: number } = {
    env: deps.env,
    ...(deps.logger !== undefined ? { logger: deps.logger } : {}),
    ...(deps.onRedisUnavailable !== undefined
      ? { onRedisUnavailable: deps.onRedisUnavailable }
      : {}),
    ...(deps.getRedisClient !== undefined
      ? { getRedisClient: deps.getRedisClient }
      : {}),
    ...(deps.maxMemoryFallbackEntries !== undefined
      ? { maxMemoryFallbackEntries: deps.maxMemoryFallbackEntries }
      : {}),
  };

  const makeIpLimiter = (
    op: string,
    defaultLimit: number,
    message = 'Too many authentication attempts. Please try again later.'
  ): RequestHandler =>
    createRateLimiter({
      namespace: `${prefix}auth:${op}`,
      windowMs: defaultWindowMs,
      limit: deps.limit ?? defaultLimit,
      message,
      skipHealthChecks: false,
      ...shared,
    });

  const makeAccountLimiter = (
    op: string,
    defaultLimit: number,
    message = 'Too many authentication attempts for this account. Please try again later.'
  ): RequestHandler =>
    createEmailAccountRateLimiter(
      `${prefix}auth:${op}:acct`,
      defaultWindowMs,
      deps.accountLimit ?? deps.limit ?? defaultLimit,
      message,
      shared
    );

  return {
    login: [
      makeIpLimiter('login', 10),
      makeAccountLimiter('login', 10),
    ],
    register: [
      makeIpLimiter(
        'register',
        10,
        'Too many registration attempts. Please try again later.'
      ),
    ],
    refresh: [
      makeIpLimiter(
        'refresh',
        30,
        'Too many session refresh attempts. Please try again later.'
      ),
    ],
    verifyEmail: [
      makeIpLimiter(
        'verify-email',
        15,
        'Too many email verification attempts. Please try again later.'
      ),
    ],
    resendVerification: [
      makeIpLimiter(
        'resend-verification',
        5,
        'Too many verification email requests. Please try again later.'
      ),
      makeAccountLimiter(
        'resend-verification',
        5,
        'Too many verification email requests. Please try again later.'
      ),
    ],
    forgotPassword: [
      makeIpLimiter(
        'forgot-password',
        5,
        'Too many password reset requests. Please try again later.'
      ),
      makeAccountLimiter(
        'forgot-password',
        5,
        'Too many password reset requests. Please try again later.'
      ),
    ],
    resetPassword: [
      makeIpLimiter(
        'reset-password',
        10,
        'Too many password reset attempts. Please try again later.'
      ),
    ],
    changePassword: makeIpLimiter(
      'change-password',
      10,
      'Too many password change attempts. Please try again later.'
    ),
  };
}
