import type { Response } from 'express';
import type {
  ApiErrorDetail,
  ApiErrorResponse,
  ApiResponseMeta,
  ApiSuccessResponse,
  PaginationMeta,
} from '@robotics-platform/shared';

export type {
  ApiErrorCode,
  ApiErrorDetail,
  ApiErrorPayload,
  ApiErrorResponse,
  ApiResponse,
  ApiResponseMeta,
  ApiSuccessResponse,
  PaginationMeta,
} from '@robotics-platform/shared';

export function buildSuccessResponse<T>(
  data: T,
  requestId: string,
  pagination?: PaginationMeta
): ApiSuccessResponse<T> {
  const meta: ApiResponseMeta = { requestId };
  if (pagination !== undefined) {
    meta.pagination = pagination;
  }

  return {
    success: true,
    data,
    meta,
  };
}

export function buildErrorResponse(params: {
  code: string;
  message: string;
  requestId: string;
  details?: ApiErrorDetail[];
  stack?: string;
}): ApiErrorResponse {
  const error: ApiErrorResponse['error'] = {
    code: params.code,
    message: params.message,
  };

  if (params.details !== undefined && params.details.length > 0) {
    error.details = params.details;
  }

  if (params.stack !== undefined) {
    error.stack = params.stack;
  }

  return {
    success: false,
    error,
    meta: {
      requestId: params.requestId,
    },
  };
}

export function sendSuccess<T>(
  res: Response<ApiSuccessResponse<T>>,
  data: T,
  statusCode = 200,
  pagination?: PaginationMeta
): Response<ApiSuccessResponse<T>> {
  const requestId = res.req.requestId ?? 'unknown';
  return res.status(statusCode).json(buildSuccessResponse(data, requestId, pagination));
}
