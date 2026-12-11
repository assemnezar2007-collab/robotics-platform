import express, { type Express, type Request, type Response } from 'express';
import {
  SERVICE_HEALTH_STATUS,
  type HealthCheckResponse,
} from '@robotics-platform/shared';

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json());

  app.get('/api/health', (_req: Request, res: Response<HealthCheckResponse>) => {
    res.status(200).json({
      status: SERVICE_HEALTH_STATUS.OK,
      service: 'api',
      timestamp: new Date().toISOString(),
    });
  });

  return app;
}
