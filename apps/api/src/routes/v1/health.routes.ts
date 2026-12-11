import { Router, type Request, type Response } from 'express';
import {
  SERVICE_HEALTH_STATUS,
  type ApiSuccessResponse,
  type HealthCheckResponse,
} from '@robotics-platform/shared';
import { sendSuccess } from '../../types/api-response.js';

export function createHealthRouter(): Router {
  const router = Router();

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

  return router;
}
