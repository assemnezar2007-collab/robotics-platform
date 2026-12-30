import type {
  ApiErrorCode,
  ApiErrorDetail,
  ApiErrorPayload,
  ApiErrorResponse,
  ApiResponse,
  ApiResponseMeta,
  ApiSuccessResponse,
  PaginationMeta,
  PublicUserDto,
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
};

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export interface ApiRequestOptions<TBody = unknown> {
  method?: HttpMethod;
  body?: TBody;
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean | undefined | null>;
  credentials?: RequestCredentials;
  signal?: AbortSignal;
  timeoutMs?: number;
  /**
   * When true (default), attaches the current in-memory Bearer access token if available.
   * Set to false for public endpoints that should never receive an Authorization header.
   */
  auth?: boolean;
  /**
   * When true, skips automatic 401 refresh + retry handling even if the request is authenticated.
   */
  skipAuthRefresh?: boolean;
  /**
   * Non-idempotent mutations (POST, PATCH, PUT, DELETE) are NOT automatically retried on 401 by default.
   * Set to true ONLY when a caller explicitly deems a mutation safe to retry once on `TOKEN_EXPIRED`
   * (rejected in auth middleware prior to controller execution).
   */
  retryOnAuthExpired?: boolean;
}

export interface ApiResult<TData> {
  data: TData;
  meta: ApiResponseMeta;
  status: number;
}

/**
 * Exact backend response payload for `POST /api/v1/auth/register`.
 * Matches `RegisterResult` in `apps/api/src/modules/auth/auth.service.ts`.
 */
export interface RegisterResponseDto {
  user: PublicUserDto;
  emailDispatched: boolean;
  message: string;
}
