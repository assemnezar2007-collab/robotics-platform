import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Connection } from 'mongoose';
import { createCorsOptions } from './config/cors.js';
import { loadEnv, type AppEnv } from './config/env.js';
import { createLogger, type AppLogger } from './logger/logger.js';
import { createAuthenticateMiddleware } from './middleware/auth.middleware.js';
import { createErrorHandler } from './middleware/error-handler.middleware.js';
import { notFoundMiddleware } from './middleware/not-found.middleware.js';
import {
  createAuthOperationRateLimiters,
  createGeneralApiRateLimiter,
  createRateLimiter,
  type AuthOperationRateLimitDeps,
  type CreateRateLimiterOptions,
} from './middleware/rate-limit.middleware.js';
import { requestIdMiddleware } from './middleware/request-id.middleware.js';
import { createRequestLoggerMiddleware } from './middleware/request-logger.middleware.js';
import { AuditService } from './modules/audit/audit.service.js';
import { AuthController } from './modules/auth/auth.controller.js';
import { AuthService } from './modules/auth/auth.service.js';
import { RolesService } from './modules/roles/roles.service.js';
import { UsersController } from './modules/users/users.controller.js';
import {
  UsersService,
  type UsersServiceTestHooks,
} from './modules/users/users.service.js';
import type { IEmailProvider } from './providers/email/email.interface.js';
import { SmtpEmailProvider } from './providers/email/smtp.provider.js';
import { createApiRouter } from './routes/index.js';
import type { HealthRouterOptions } from './routes/v1/health.routes.js';

export type AppRateLimitOptions = Partial<
  Omit<CreateRateLimiterOptions, 'env' | 'logger'>
>;

export type AppAuthRateLimitOptions = Partial<
  Omit<AuthOperationRateLimitDeps, 'env' | 'logger'>
> & {
  namespace?: string;
};

export interface CreateAppOptions {
  env?: AppEnv;
  logger?: AppLogger;
  connection?: Connection;
  emailProvider?: IEmailProvider;
  healthChecks?: Omit<HealthRouterOptions, 'logger'>;
  rateLimit?: AppRateLimitOptions;
  authRateLimit?: AppAuthRateLimitOptions;
  usersTestHooks?: UsersServiceTestHooks;
  registerRoutes?: (app: Express) => void;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const env = options.env ?? loadEnv();
  const logger = options.logger ?? createLogger(env);

  const app = express();

  app.disable('x-powered-by');

  // Must be configured BEFORE rate-limiting middleware so `req.ip` reflects
  // the approved single reverse-proxy hop only when TRUST_PROXY=true.
  if (env.trustProxy) {
    app.set('trust proxy', 1);
  }

  app.use(requestIdMiddleware);
  app.use(helmet());
  app.use(cors(createCorsOptions(env)));
  app.use(createRequestLoggerMiddleware(logger));

  // General API rate limiter mounted on /api before body parsing and routers.
  // Health endpoints (/api/health, /api/v1/health/live, /api/v1/health/ready)
  // are explicitly skipped inside the limiter.
  const generalApiLimiter =
    options.rateLimit?.namespace !== undefined ||
    options.rateLimit?.windowMs !== undefined ||
    options.rateLimit?.limit !== undefined ||
    options.rateLimit?.keyGenerator !== undefined ||
    options.rateLimit?.message !== undefined ||
    options.rateLimit?.skipHealthChecks !== undefined ||
    options.rateLimit?.maxMemoryFallbackEntries !== undefined
      ? createRateLimiter({
          namespace: options.rateLimit.namespace ?? 'api:general',
          windowMs: options.rateLimit.windowMs ?? 15 * 60 * 1_000,
          limit: options.rateLimit.limit ?? 100,
          env,
          logger,
          ...(options.rateLimit.onRedisUnavailable !== undefined
            ? { onRedisUnavailable: options.rateLimit.onRedisUnavailable }
            : {}),
          ...(options.rateLimit.getRedisClient !== undefined
            ? { getRedisClient: options.rateLimit.getRedisClient }
            : {}),
          ...(options.rateLimit.keyGenerator !== undefined
            ? { keyGenerator: options.rateLimit.keyGenerator }
            : {}),
          ...(options.rateLimit.message !== undefined
            ? { message: options.rateLimit.message }
            : {}),
          ...(options.rateLimit.skipHealthChecks !== undefined
            ? { skipHealthChecks: options.rateLimit.skipHealthChecks }
            : {}),
          ...(options.rateLimit.maxMemoryFallbackEntries !== undefined
            ? {
                maxMemoryFallbackEntries:
                  options.rateLimit.maxMemoryFallbackEntries,
              }
            : {}),
        })
      : createGeneralApiRateLimiter({
          env,
          logger,
          ...(options.rateLimit?.onRedisUnavailable !== undefined
            ? { onRedisUnavailable: options.rateLimit.onRedisUnavailable }
            : {}),
          ...(options.rateLimit?.getRedisClient !== undefined
            ? { getRedisClient: options.rateLimit.getRedisClient }
            : {}),
        });

  const authRateLimitOpts = options.authRateLimit;
  const sharedRedisOverride =
    authRateLimitOpts?.getRedisClient ?? options.rateLimit?.getRedisClient;
  const sharedFailurePolicy =
    authRateLimitOpts?.onRedisUnavailable ??
    options.rateLimit?.onRedisUnavailable;
  const authNamespacePrefix =
    authRateLimitOpts?.namespacePrefix ?? authRateLimitOpts?.namespace;

  const authRateLimiters = createAuthOperationRateLimiters({
    env,
    logger,
    ...(authNamespacePrefix !== undefined
      ? { namespacePrefix: authNamespacePrefix }
      : {}),
    ...(authRateLimitOpts?.windowMs !== undefined
      ? { windowMs: authRateLimitOpts.windowMs }
      : {}),
    ...(authRateLimitOpts?.limit !== undefined
      ? { limit: authRateLimitOpts.limit }
      : {}),
    ...(authRateLimitOpts?.accountLimit !== undefined
      ? { accountLimit: authRateLimitOpts.accountLimit }
      : {}),
    ...(authRateLimitOpts?.maxMemoryFallbackEntries !== undefined
      ? {
          maxMemoryFallbackEntries:
            authRateLimitOpts.maxMemoryFallbackEntries,
        }
      : {}),
    ...(sharedFailurePolicy !== undefined
      ? { onRedisUnavailable: sharedFailurePolicy }
      : {}),
    ...(sharedRedisOverride !== undefined
      ? { getRedisClient: sharedRedisOverride }
      : {}),
  });

  app.use('/api', generalApiLimiter);
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  // IAM services & routers (wired with optional test DI for isolated DB/email)
  const emailProvider =
    options.emailProvider ?? new SmtpEmailProvider(env, logger);
  const auditService = new AuditService({
    logger,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });
  const authenticate = createAuthenticateMiddleware({
    env,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });

  const authService = new AuthService({
    env,
    emailProvider,
    auditService,
    logger,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });
  const authController = new AuthController(authService, env);

  const usersService = new UsersService({
    auditService,
    isTest: env.isTest,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
    ...(env.isTest && options.usersTestHooks !== undefined
      ? { testHooks: options.usersTestHooks }
      : {}),
  });
  const usersController = new UsersController(usersService, env);

  const rolesService = new RolesService({
    auditService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });

  app.use(
    '/api',
    createApiRouter({
      v1: {
        health: {
          logger,
          ...options.healthChecks,
        },
        auth: {
          controller: authController,
          authenticate,
          rateLimiters: authRateLimiters,
        },
        users: {
          controller: usersController,
          authenticate,
          sensitiveRateLimiter: authRateLimiters.changePassword,
        },
        roles: {
          rolesService,
          authenticate,
        },
        audit: {
          auditService,
          authenticate,
        },
      },
    })
  );

  // Optional hook for mounting isolated infrastructure/middleware test routes
  if (options.registerRoutes) {
    options.registerRoutes(app);
  }

  app.use(notFoundMiddleware);
  app.use(createErrorHandler(env, logger));

  return app;
}
