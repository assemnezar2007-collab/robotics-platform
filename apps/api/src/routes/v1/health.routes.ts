import { Router, type Request, type Response } from 'express';
import {
  API_ERROR_CODES,
  SERVICE_HEALTH_STATUS,
  type ApiErrorDetail,
  type ApiErrorResponse,
  type ApiSuccessResponse,
  type HealthCheckResponse,
  type ReadinessCheckResponse,
} from '@robotics-platform/shared';
import {
  checkDatabaseHealth,
  sanitizeMongoErrorMessage,
  type DatabaseHealthStatus,
} from '../../config/database.js';
import {
  checkRedisHealth,
  sanitizeRedisErrorMessage,
  type RedisHealthStatus,
} from '../../config/redis.js';
import type { AppLogger } from '../../logger/logger.js';
import {
  buildErrorResponse,
  sendSuccess,
} from '../../types/api-response.js';

export interface HealthRouterOptions {
  logger?: AppLogger;
  checkDatabase?: () => Promise<DatabaseHealthStatus>;
  checkRedis?: () => Promise<RedisHealthStatus>;
}

function sanitizeHealthReason(reason: string | undefined): string | undefined {
  if (reason === undefined) {
    return undefined;
  }
  return sanitizeRedisErrorMessage(sanitizeMongoErrorMessage(reason));
}

export function createHealthRouter(options: HealthRouterOptions = {}): Router {
  const router = Router();
  const checkDb = options.checkDatabase ?? (() => checkDatabaseHealth());
  const checkRedis = options.checkRedis ?? (() => checkRedisHealth());
  const { logger } = options;

  // Process liveness only — must never depend on MongoDB or Redis.
  router.get(
    '/live',
    (_req: Request, res: Response<ApiSuccessResponse<HealthCheckResponse>>) => {
      sendSuccess(res, {
        status: SERVICE_HEALTH_STATUS.OK,
        service: 'api',
        timestamp: new Date().toISOString(),
      });
    }
  );

  // Dependency readiness — requires MongoDB Replica Set PRIMARY AND responsive Redis PING.
  router.get(
    '/ready',
    async (
      req: Request,
      res: Response<ApiSuccessResponse<ReadinessCheckResponse> | ApiErrorResponse>
    ) => {
      const [dbHealth, redisHealth] = await Promise.all([
        checkDb().catch(
          (): DatabaseHealthStatus => ({
            ok: false,
            state: 'degraded',
            isReplicaSet: false,
            isWritablePrimary: false,
            replicaSetName: null,
            reason: 'Database health check threw an unexpected error',
          })
        ),
        checkRedis().catch(
          (): RedisHealthStatus => ({
            ok: false,
            state: 'degraded',
            responsive: false,
            reason: 'Redis health check threw an unexpected error',
          })
        ),
      ]);

      if (dbHealth.ok && redisHealth.ok) {
        sendSuccess(res, {
          status: SERVICE_HEALTH_STATUS.OK,
          service: 'api',
          timestamp: new Date().toISOString(),
          checks: {
            mongodb: 'up',
            redis: 'up',
          },
        });
        return;
      }

      const requestId = req.requestId ?? 'unknown';
      logger?.warn(
        {
          requestId,
          mongodb: {
            ok: dbHealth.ok,
            state: dbHealth.state,
            isReplicaSet: dbHealth.isReplicaSet,
            isWritablePrimary: dbHealth.isWritablePrimary,
            reason: sanitizeHealthReason(dbHealth.reason),
          },
          redis: {
            ok: redisHealth.ok,
            state: redisHealth.state,
            responsive: redisHealth.responsive,
            reason: sanitizeHealthReason(redisHealth.reason),
          },
        },
        'Readiness check failed'
      );

      // Public response strictly omits connection strings, credentials, and raw driver errors.
      const details: ApiErrorDetail[] = [];
      if (!dbHealth.ok) {
        details.push({ field: 'mongodb', issue: 'unavailable' });
      }
      if (!redisHealth.ok) {
        details.push({ field: 'redis', issue: 'unavailable' });
      }

      res.status(503).json(
        buildErrorResponse({
          code: API_ERROR_CODES.SERVICE_UNAVAILABLE,
          message: 'Service is not ready',
          requestId,
          details,
        })
      );
    }
  );

  return router;
}
