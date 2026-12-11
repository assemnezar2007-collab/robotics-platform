import type { NextFunction, Request, Response } from 'express';
import type { AppLogger } from '../logger/logger.js';

export function createRequestLoggerMiddleware(logger: AppLogger) {
  return function requestLoggerMiddleware(
    req: Request,
    res: Response,
    next: NextFunction
  ): void {
    const startNs = process.hrtime.bigint();

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      const safePath = req.originalUrl.split('?')[0] ?? req.path;
      const logContext = {
        requestId: req.requestId,
        method: req.method,
        path: safePath,
        statusCode: res.statusCode,
        durationMs: Number(durationMs.toFixed(2)),
        ip: req.ip,
      };

      if (res.statusCode >= 500) {
        logger.error(logContext, 'HTTP request failed');
      } else if (res.statusCode >= 400) {
        logger.warn(logContext, 'HTTP request client error');
      } else {
        logger.info(logContext, 'HTTP request completed');
      }
    });

    next();
  };
}
