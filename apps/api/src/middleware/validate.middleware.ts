import type { NextFunction, Request, Response } from 'express';
import type { ZodError, ZodType } from 'zod';
import type { ApiErrorDetail } from '@robotics-platform/shared';
import { ValidationError } from '../errors/validation-error.js';

export interface RequestValidationSchemas {
  body?: ZodType;
  params?: ZodType;
  query?: ZodType;
}

type RequestSegment = keyof RequestValidationSchemas;

export function formatZodIssues(
  error: ZodError,
  prefix?: RequestSegment
): ApiErrorDetail[] {
  return error.issues.map((issue) => {
    const pathParts = issue.path.map(String);
    if (prefix) {
      pathParts.unshift(prefix);
    }

    const detail: ApiErrorDetail = {
      issue: issue.message,
    };

    if (pathParts.length > 0) {
      detail.field = pathParts.join('.');
    }

    return detail;
  });
}

export function validateRequest(schemas: RequestValidationSchemas) {
  return function validationMiddleware(
    req: Request,
    _res: Response,
    next: NextFunction
  ): void {
    const details: ApiErrorDetail[] = [];
    const validated: NonNullable<Request['validated']> = {
      ...req.validated,
    };

    if (schemas.body) {
      const parsed = schemas.body.safeParse(req.body);
      if (!parsed.success) {
        details.push(...formatZodIssues(parsed.error, 'body'));
      } else {
        validated.body = parsed.data;
        req.body = parsed.data;
      }
    }

    if (schemas.params) {
      const parsed = schemas.params.safeParse(req.params);
      if (!parsed.success) {
        details.push(...formatZodIssues(parsed.error, 'params'));
      } else {
        validated.params = parsed.data;
        if (parsed.data && typeof parsed.data === 'object') {
          Object.assign(req.params, parsed.data);
        }
      }
    }

    if (schemas.query) {
      const parsed = schemas.query.safeParse(req.query);
      if (!parsed.success) {
        details.push(...formatZodIssues(parsed.error, 'query'));
      } else {
        // Express 5 exposes req.query as a read-only getter, so store parsed query on req.validated.query
        validated.query = parsed.data;
      }
    }

    if (details.length > 0) {
      next(new ValidationError(details));
      return;
    }

    req.validated = validated;
    next();
  };
}
