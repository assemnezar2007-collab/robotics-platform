import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import {
  API_ERROR_CODES,
  type ApiErrorDetail,
} from '@robotics-platform/shared';
import type { AppEnv } from '../config/env.js';
import type { AppLogger } from '../logger/logger.js';
import { ApplicationError } from '../errors/application-error.js';
import { buildErrorResponse } from '../types/api-response.js';
import { formatZodIssues } from './validate.middleware.js';

function isMalformedJsonError(err: unknown): err is SyntaxError & { status: number } {
  if (!(err instanceof SyntaxError) || !('body' in err) || !('status' in err)) {
    return false;
  }

  return (err as { status?: unknown }).status === 400;
}

export function createErrorHandler(
  env: Pick<AppEnv, 'isDevelopment'>,
  logger: AppLogger
): ErrorRequestHandler {
  return function errorHandlerMiddleware(err, req, res, _next): void {
    const requestId = req.requestId ?? 'unknown';

    let statusCode = 500;
    let code: string = API_ERROR_CODES.INTERNAL_SERVER_ERROR;
    let message = 'An unexpected error occurred';
    let details: ApiErrorDetail[] | undefined;
    let isOperational = false;

    if (err instanceof ApplicationError) {
      statusCode = err.statusCode;
      code = err.code;
      message = err.isOperational || env.isDevelopment ? err.message : message;
      details = err.details;
      isOperational = err.isOperational;
    } else if (err instanceof ZodError) {
      statusCode = 400;
      code = API_ERROR_CODES.VALIDATION_ERROR;
      message = 'Request validation failed';
      details = formatZodIssues(err);
      isOperational = true;
    } else if (isMalformedJsonError(err)) {
      statusCode = 400;
      code = API_ERROR_CODES.BAD_REQUEST;
      message = 'Invalid JSON payload';
      isOperational = true;
    }

    const logMeta = {
      requestId,
      method: req.method,
      path: req.originalUrl.split('?')[0] ?? req.path,
      statusCode,
      code,
      isOperational,
      ...(err instanceof Error
        ? {
            errorName: err.name,
            errorMessage: err.message,
            ...(statusCode >= 500 ? { stack: err.stack } : {}),
          }
        : {}),
    };

    if (statusCode >= 500 || !isOperational) {
      logger.error(logMeta, 'Unhandled application error');
    } else {
      logger.warn(logMeta, 'Operational request error');
    }

    const stack =
      env.isDevelopment && err instanceof Error ? err.stack : undefined;

    res.status(statusCode).json(
      buildErrorResponse({
        code,
        message,
        requestId,
        ...(details !== undefined ? { details } : {}),
        ...(stack !== undefined ? { stack } : {}),
      })
    );
  };
}
