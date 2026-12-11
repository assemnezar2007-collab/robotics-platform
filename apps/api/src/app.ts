import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { createCorsOptions } from './config/cors.js';
import { loadEnv, type AppEnv } from './config/env.js';
import { createLogger, type AppLogger } from './logger/logger.js';
import { createErrorHandler } from './middleware/error-handler.middleware.js';
import { notFoundMiddleware } from './middleware/not-found.middleware.js';
import { requestIdMiddleware } from './middleware/request-id.middleware.js';
import { createRequestLoggerMiddleware } from './middleware/request-logger.middleware.js';
import { createApiRouter } from './routes/index.js';

export interface CreateAppOptions {
  env?: AppEnv;
  logger?: AppLogger;
  registerRoutes?: (app: Express) => void;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const env = options.env ?? loadEnv();
  const logger = options.logger ?? createLogger(env);

  const app = express();

  app.disable('x-powered-by');

  if (env.trustProxy) {
    app.set('trust proxy', 1);
  }

  app.use(requestIdMiddleware);
  app.use(helmet());
  app.use(cors(createCorsOptions(env)));
  app.use(createRequestLoggerMiddleware(logger));
  app.use(express.json({ limit: '100kb' }));

  app.use('/api', createApiRouter());

  // Optional hook for mounting isolated infrastructure/middleware test routes
  if (options.registerRoutes) {
    options.registerRoutes(app);
  }

  app.use(notFoundMiddleware);
  app.use(createErrorHandler(env, logger));

  return app;
}
