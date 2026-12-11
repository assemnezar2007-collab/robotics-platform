import type { CorsOptions } from 'cors';
import { API_ERROR_CODES } from '@robotics-platform/shared';
import type { AppEnv } from './env.js';
import { ApplicationError } from '../errors/application-error.js';

export function createCorsOptions(env: AppEnv): CorsOptions {
  const allowedOrigins = new Set(env.corsOrigins);

  return {
    origin(origin, callback) {
      // Allow requests without an Origin header (e.g., server-to-server probes, curl)
      if (!origin) {
        callback(null, true);
        return;
      }

      if (allowedOrigins.has(origin)) {
        callback(null, true);
        return;
      }

      callback(
        new ApplicationError(
          'Origin is not allowed by CORS policy',
          403,
          API_ERROR_CODES.CORS_NOT_ALLOWED
        )
      );
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Request-Id',
      'Idempotency-Key',
      'Accept-Language',
    ],
    exposedHeaders: ['X-Request-Id'],
    optionsSuccessStatus: 204,
  };
}
