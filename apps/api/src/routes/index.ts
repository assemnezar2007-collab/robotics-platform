import { Router, type Request, type Response } from 'express';
import {
  SERVICE_HEALTH_STATUS,
  type HealthCheckResponse,
} from '@robotics-platform/shared';
import { createV1Router, type V1RouterOptions } from './v1/index.js';

export interface ApiRouterOptions {
  v1?: V1RouterOptions;
}

export function createApiRouter(options: ApiRouterOptions = {}): Router {
  const router = Router();

  // Preserved top-level health endpoint for backward compatibility
  router.get('/health', (_req: Request, res: Response<HealthCheckResponse>) => {
    res.status(200).json({
      status: SERVICE_HEALTH_STATUS.OK,
      service: 'api',
      timestamp: new Date().toISOString(),
    });
  });

  // Versioned API surface (/api/v1/...)
  router.use('/v1', createV1Router(options.v1));

  return router;
}
