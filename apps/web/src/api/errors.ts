import {
  API_ERROR_CODES,
  type ApiErrorDetail,
} from '@robotics-platform/shared';

export type FrontendErrorKind =
  | 'NETWORK_ERROR'
  | 'TIMEOUT_ERROR'
  | 'ABORTED_ERROR'
  | 'HTTP_ERROR'
  | 'AUTH_SESSION_ERROR'
  | 'VALIDATION_ERROR'
  | 'MALFORMED_RESPONSE_ERROR';

export type AuthSessionErrorReason =
  | 'UNAUTHORIZED'
  | 'TOKEN_EXPIRED'
  | 'REFRESH_FAILED'
  | 'LOCK_UNAVAILABLE'
  | 'LOCK_FAILED'
  | 'SESSION_INVALIDATED';

export type RefreshFailureReason =
  | 'REFRESH_FAILED'
  | 'LOCK_UNAVAILABLE'
  | 'LOCK_FAILED'
  | 'TRANSIENT_ERROR'
  | 'SESSION_INVALIDATED';

export interface ApiErrorInit {
  message: string;
  kind: FrontendErrorKind;
  code: string;
  status?: number;
  details?: readonly ApiErrorDetail[];
  requestId?: string;
  cause?: unknown;
}

/**
 * Base typed error normalized by the frontend API client.
 * Never embeds Authorization headers, access tokens, or cookie values.
 */
export class ApiClientError extends Error {
  public readonly kind: FrontendErrorKind;
  public readonly code: string;
  public readonly status: number | undefined;
  public readonly details: readonly ApiErrorDetail[] | undefined;
  public readonly requestId: string | undefined;

  constructor(init: ApiErrorInit) {
    super(init.message, init.cause !== undefined ? { cause: init.cause } : undefined);
    this.name = 'ApiClientError';
    this.kind = init.kind;
    this.code = init.code;
    this.status = init.status;
    this.details = init.details;
    this.requestId = init.requestId;
  }
}

export class NetworkError extends ApiClientError {
  constructor(message = 'Unable to reach the server. Please check your network connection.', cause?: unknown) {
    super({
      message,
      kind: 'NETWORK_ERROR',
      code: 'NETWORK_ERROR',
      cause,
    });
    this.name = 'NetworkError';
  }
}

export class RequestTimeoutError extends ApiClientError {
  public readonly timeoutMs: number;

  constructor(timeoutMs: number, cause?: unknown) {
    super({
      message: `Request timed out after ${timeoutMs}ms.`,
      kind: 'TIMEOUT_ERROR',
      code: 'REQUEST_TIMEOUT',
      cause,
    });
    this.name = 'RequestTimeoutError';
    this.timeoutMs = timeoutMs;
  }
}

export class RequestAbortedError extends ApiClientError {
  constructor(message = 'Request was cancelled.', cause?: unknown) {
    super({
      message,
      kind: 'ABORTED_ERROR',
      code: 'REQUEST_ABORTED',
      cause,
    });
    this.name = 'RequestAbortedError';
  }
}

export class MalformedResponseError extends ApiClientError {
  constructor(status: number, message = 'Server returned a malformed response.', requestId?: string, cause?: unknown) {
    super({
      message,
      kind: 'MALFORMED_RESPONSE_ERROR',
      code: 'MALFORMED_RESPONSE',
      status,
      requestId,
      cause,
    });
    this.name = 'MalformedResponseError';
  }
}

export class HttpApiError extends ApiClientError {
  public override readonly status: number;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    details?: readonly ApiErrorDetail[];
    requestId?: string;
    kind?: FrontendErrorKind;
    cause?: unknown;
  }) {
    super({
      message: params.message,
      kind: params.kind ?? 'HTTP_ERROR',
      code: params.code,
      status: params.status,
      details: params.details,
      requestId: params.requestId,
      cause: params.cause,
    });
    this.name = 'HttpApiError';
    this.status = params.status;
  }
}

export class ValidationApiError extends HttpApiError {
  constructor(params: {
    status: number;
    message: string;
    code?: string;
    details?: readonly ApiErrorDetail[];
    requestId?: string;
  }) {
    super({
      status: params.status,
      code: params.code ?? API_ERROR_CODES.VALIDATION_ERROR,
      message: params.message,
      details: params.details,
      requestId: params.requestId,
      kind: 'VALIDATION_ERROR',
    });
    this.name = 'ValidationApiError';
  }
}

export class AuthSessionError extends HttpApiError {
  public readonly reason: AuthSessionErrorReason;

  constructor(params: {
    reason: AuthSessionErrorReason;
    message: string;
    status?: number;
    code?: string;
    details?: readonly ApiErrorDetail[];
    requestId?: string;
    cause?: unknown;
  }) {
    super({
      status: params.status ?? 401,
      code: params.code ?? API_ERROR_CODES.UNAUTHORIZED,
      message: params.message,
      details: params.details,
      requestId: params.requestId,
      kind: 'AUTH_SESSION_ERROR',
      cause: params.cause,
    });
    this.name = 'AuthSessionError';
    this.reason = params.reason;
  }
}

export function isApiClientError(error: unknown): error is ApiClientError {
  return error instanceof ApiClientError;
}

export function isAuthSessionError(error: unknown): error is AuthSessionError {
  return error instanceof AuthSessionError;
}

export function isValidationApiError(error: unknown): error is ValidationApiError {
  return error instanceof ValidationApiError;
}

export function isNetworkError(error: unknown): error is NetworkError {
  return error instanceof NetworkError;
}

export function isRequestAbortedError(error: unknown): error is RequestAbortedError {
  return error instanceof RequestAbortedError;
}
