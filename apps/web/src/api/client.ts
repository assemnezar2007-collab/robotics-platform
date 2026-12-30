import {
  API_ERROR_CODES,
  type ApiErrorDetail,
  type ApiResponseMeta,
} from '@robotics-platform/shared';
import {
  ApiClientError,
  AuthSessionError,
  HttpApiError,
  MalformedResponseError,
  NetworkError,
  RequestAbortedError,
  RequestTimeoutError,
  ValidationApiError,
  type AuthSessionErrorReason,
  type RefreshFailureReason,
} from './errors';
import type { ApiRequestOptions, ApiResult, HttpMethod } from './types';
import { resolveApiUrl } from './url';

const DEFAULT_TIMEOUT_MS = 15_000;

const SAFE_RETRY_METHODS: ReadonlySet<HttpMethod> = new Set([
  'GET',
  'HEAD',
  'OPTIONS',
]);

/**
 * Endpoints that must NEVER trigger automatic 401 refresh-and-retry.
 * Prevents refresh loops, credential replays, and unintended mutation retries.
 */
export const EXCLUDED_AUTH_REFRESH_PATHS: ReadonlySet<string> = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/register',
  '/api/v1/auth/refresh',
  '/api/v1/auth/logout',
  '/api/v1/auth/logout-all',
  '/api/v1/auth/verify-email',
  '/api/v1/auth/resend-verification',
  '/api/v1/auth/forgot-password',
  '/api/v1/auth/reset-password',
  '/api/v1/users/me/password',
]);

export interface RefreshAttemptResult {
  ok: boolean;
  accessToken?: string;
  reason?: RefreshFailureReason;
  error?: unknown;
  /**
   * True when the refresh coordinator itself already handled session invalidation
   * atomically against the captured epoch, so the API client must not trigger a
   * duplicate invalidation callback.
   */
  alreadyHandledInvalidation?: boolean;
}

export interface ApiClientConfig {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  defaultTimeoutMs?: number;
  getAccessToken?: () => string | null;
  getSessionEpoch?: () => number;
  refreshAccessToken?: (expectedEpoch?: number) => Promise<RefreshAttemptResult>;
  onSessionInvalidated?: (
    reason: Extract<AuthSessionErrorReason, 'REFRESH_FAILED' | 'LOCK_UNAVAILABLE'>,
    originatingEpoch?: number,
  ) => void;
}

export interface ApiClient {
  request<TData, TBody = unknown>(
    path: string,
    options?: ApiRequestOptions<TBody>,
  ): Promise<ApiResult<TData>>;
  get<TData>(
    path: string,
    options?: Omit<ApiRequestOptions<never>, 'method' | 'body'>,
  ): Promise<TData>;
  post<TData, TBody = unknown>(
    path: string,
    body?: TBody,
    options?: Omit<ApiRequestOptions<TBody>, 'method' | 'body'>,
  ): Promise<TData>;
  patch<TData, TBody = unknown>(
    path: string,
    body?: TBody,
    options?: Omit<ApiRequestOptions<TBody>, 'method' | 'body'>,
  ): Promise<TData>;
  put<TData, TBody = unknown>(
    path: string,
    body?: TBody,
    options?: Omit<ApiRequestOptions<TBody>, 'method' | 'body'>,
  ): Promise<TData>;
  delete<TData>(
    path: string,
    options?: Omit<ApiRequestOptions<never>, 'method' | 'body'>,
  ): Promise<TData>;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Extracts and normalizes the pathname from the resolved request URL so
 * explicit base URLs ending in `/api` (or custom prefixes) cannot bypass
 * `EXCLUDED_AUTH_REFRESH_PATHS`, and query strings never affect matching.
 */
function isExcludedAuthRefreshUrl(resolvedUrl: string): boolean {
  let pathname: string;
  try {
    pathname = new URL(resolvedUrl, 'http://localhost').pathname
      .replace(/\/+$/, '')
      .toLowerCase();
  } catch {
    const withoutQuery = resolvedUrl.split(/[?#]/, 1)[0] ?? resolvedUrl;
    const trimmed = withoutQuery.trim();
    const leading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    pathname = leading.replace(/\/+$/, '').toLowerCase();
  }

  if (EXCLUDED_AUTH_REFRESH_PATHS.has(pathname)) {
    return true;
  }

  for (const excluded of EXCLUDED_AUTH_REFRESH_PATHS) {
    if (pathname.endsWith(excluded)) {
      const prefixLength = pathname.length - excluded.length;
      if (prefixLength === 0 || pathname[prefixLength - 1] === '/') {
        return true;
      }
    }
  }

  return false;
}

function appendQueryParams(
  url: string,
  query: ApiRequestOptions['query'],
): string {
  if (!query) {
    return url;
  }

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null) {
      params.append(key, String(value));
    }
  }

  const serialized = params.toString();
  if (!serialized) {
    return url;
  }

  return url.includes('?') ? `${url}&${serialized}` : `${url}?${serialized}`;
}

function extractErrorDetails(raw: unknown): ApiErrorDetail[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }

  const details: ApiErrorDetail[] = [];
  for (const entry of raw) {
    if (isPlainRecord(entry) && typeof entry.issue === 'string') {
      details.push({
        ...(typeof entry.field === 'string' ? { field: entry.field } : {}),
        issue: entry.issue,
      });
    }
  }

  return details.length > 0 ? details : undefined;
}

function extractRequestId(
  parsedBody: Record<string, unknown> | null,
  response: Response,
): string | undefined {
  const meta = parsedBody?.meta;
  if (isPlainRecord(meta) && typeof meta.requestId === 'string') {
    return meta.requestId;
  }
  return response.headers.get('x-request-id') ?? undefined;
}

function parseBackendError(
  status: number,
  parsedBody: Record<string, unknown> | null,
  response: Response,
): HttpApiError {
  const requestId = extractRequestId(parsedBody, response);
  const errorObj =
    parsedBody && parsedBody.success === false && isPlainRecord(parsedBody.error)
      ? parsedBody.error
      : null;

  const code =
    errorObj && typeof errorObj.code === 'string'
      ? errorObj.code
      : status === 401
        ? API_ERROR_CODES.UNAUTHORIZED
        : `HTTP_${status}`;

  const message =
    errorObj && typeof errorObj.message === 'string'
      ? errorObj.message
      : `Request failed with status ${status}.`;

  const details = errorObj ? extractErrorDetails(errorObj.details) : undefined;

  if (status === 401) {
    const reason: AuthSessionErrorReason =
      code === API_ERROR_CODES.TOKEN_EXPIRED ? 'TOKEN_EXPIRED' : 'UNAUTHORIZED';
    return new AuthSessionError({
      reason,
      status,
      code,
      message,
      details,
      requestId,
    });
  }

  if (code === API_ERROR_CODES.VALIDATION_ERROR || status === 422) {
    return new ValidationApiError({
      status,
      code,
      message,
      details,
      requestId,
    });
  }

  return new HttpApiError({
    status,
    code,
    message,
    details,
    requestId,
  });
}

function isApiSuccessEnvelope(
  body: Record<string, unknown>,
): body is { success: true; data: unknown; meta: ApiResponseMeta } {
  return (
    body.success === true &&
    'data' in body &&
    isPlainRecord(body.meta) &&
    typeof body.meta.requestId === 'string'
  );
}

function canAttemptAuthRetry(params: {
  method: HttpMethod;
  resolvedUrl: string;
  auth: boolean;
  skipAuthRefresh: boolean;
  retryOnAuthExpired: boolean;
  hasRetried: boolean;
  error: AuthSessionError;
  hasRefreshHandler: boolean;
}): boolean {
  if (
    !params.hasRefreshHandler ||
    !params.auth ||
    params.skipAuthRefresh ||
    params.hasRetried
  ) {
    return false;
  }

  if (isExcludedAuthRefreshUrl(params.resolvedUrl)) {
    return false;
  }

  if (SAFE_RETRY_METHODS.has(params.method)) {
    return true;
  }

  // Non-idempotent mutations are never retried automatically unless explicitly
  // opted in AND rejected strictly in JWT expiry verification before execution.
  return (
    params.retryOnAuthExpired &&
    params.error.code === API_ERROR_CODES.TOKEN_EXPIRED
  );
}

async function executeFetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  externalSignal: AbortSignal | undefined,
  timeoutMs: number | undefined,
): Promise<Response> {
  if (externalSignal?.aborted) {
    throw new RequestAbortedError(
      'Request was cancelled before dispatch.',
      externalSignal.reason,
    );
  }

  const controller = new AbortController();
  let timedOut = false;
  let timerId: ReturnType<typeof setTimeout> | undefined;

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  if (timeoutMs !== undefined && Number.isFinite(timeoutMs) && timeoutMs > 0) {
    timerId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }

  try {
    return await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (error) {
    if (timedOut && timeoutMs !== undefined) {
      throw new RequestTimeoutError(timeoutMs, error);
    }
    if (externalSignal?.aborted || controller.signal.aborted) {
      throw new RequestAbortedError('Request was cancelled.', error);
    }
    throw new NetworkError(
      'Unable to reach the server. Please check your network connection.',
      error,
    );
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export function createApiClient(config: ApiClientConfig = {}): ApiClient {
  const resolveFetch = (): typeof fetch => {
    const impl = config.fetchImpl ?? globalThis.fetch;
    if (typeof impl !== 'function') {
      throw new NetworkError('Fetch API is not available in this runtime.');
    }
    return impl.bind(globalThis);
  };

  const performRequest = async <TData, TBody = unknown>(
    path: string,
    options: ApiRequestOptions<TBody> = {},
    hasRetried = false,
    tokenOverride?: string,
  ): Promise<ApiResult<TData>> => {
    const method: HttpMethod = options.method ?? 'GET';
    const auth = options.auth ?? true;
    const skipAuthRefresh = options.skipAuthRefresh ?? false;
    const retryOnAuthExpired = options.retryOnAuthExpired ?? false;
    const timeoutMs = options.timeoutMs ?? config.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    const requestEpoch = config.getSessionEpoch?.();

    const resolvedUrl = appendQueryParams(
      resolveApiUrl(path, config.baseUrl),
      options.query,
    );

    const headers = new Headers();
    headers.set('Accept', 'application/json');

    if (options.headers) {
      for (const [key, value] of Object.entries(options.headers)) {
        headers.set(key, value);
      }
    }

    const token = auth ? (tokenOverride ?? config.getAccessToken?.() ?? null) : null;
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    let serializedBody: BodyInit | undefined;
    if (options.body !== undefined) {
      if (typeof FormData !== 'undefined' && options.body instanceof FormData) {
        serializedBody = options.body;
      } else {
        if (!headers.has('Content-Type')) {
          headers.set('Content-Type', 'application/json');
        }
        serializedBody = JSON.stringify(options.body);
      }
    }

    const response = await executeFetchWithTimeout(
      resolveFetch(),
      resolvedUrl,
      {
        method,
        headers,
        credentials: options.credentials ?? 'same-origin',
        ...(serializedBody !== undefined ? { body: serializedBody } : {}),
      },
      options.signal,
      timeoutMs,
    );

    let rawText = '';
    try {
      rawText = await response.text();
    } catch (error) {
      throw new NetworkError('Failed to read server response body.', error);
    }

    const trimmedText = rawText.trim();
    let parsedJson: unknown = null;
    let jsonParseError: unknown = null;

    if (trimmedText.length > 0) {
      try {
        parsedJson = JSON.parse(trimmedText);
      } catch (error) {
        jsonParseError = error;
      }
    }

    const parsedRecord = isPlainRecord(parsedJson) ? parsedJson : null;

    if (!response.ok) {
      const normalizedError = parseBackendError(
        response.status,
        parsedRecord,
        response,
      );

      if (
        normalizedError instanceof AuthSessionError &&
        canAttemptAuthRetry({
          method,
          resolvedUrl,
          auth,
          skipAuthRefresh,
          retryOnAuthExpired,
          hasRetried,
          error: normalizedError,
          hasRefreshHandler: typeof config.refreshAccessToken === 'function',
        })
      ) {
        // If session epoch already changed (logout or new login occurred while
        // this request was in flight), treat as superseded without refreshing or
        // invalidating the newer session.
        if (
          requestEpoch !== undefined &&
          config.getSessionEpoch?.() !== requestEpoch
        ) {
          throw new AuthSessionError({
            reason: 'SESSION_INVALIDATED',
            status: 401,
            code: normalizedError.code,
            message: normalizedError.message,
            requestId: normalizedError.requestId,
          });
        }

        const refreshOutcome = await config.refreshAccessToken!(requestEpoch);
        if (refreshOutcome.ok && refreshOutcome.accessToken) {
          // Guard against logout or new login completing right as refresh succeeded.
          if (
            requestEpoch !== undefined &&
            config.getSessionEpoch?.() !== requestEpoch
          ) {
            throw new AuthSessionError({
              reason: 'SESSION_INVALIDATED',
              status: 401,
              code: normalizedError.code,
              message: normalizedError.message,
              requestId: normalizedError.requestId,
            });
          }

          return performRequest<TData, TBody>(
            path,
            options,
            true,
            refreshOutcome.accessToken,
          );
        }

        const failureReason: RefreshFailureReason =
          refreshOutcome.reason ?? 'REFRESH_FAILED';

        // Superseded session: never trigger invalidation against a newer session or logout.
        if (failureReason === 'SESSION_INVALIDATED') {
          throw new AuthSessionError({
            reason: 'SESSION_INVALIDATED',
            status: 401,
            code: normalizedError.code,
            message: normalizedError.message,
            requestId: normalizedError.requestId,
            cause: refreshOutcome.error,
          });
        }

        // Transient transport/server or Web Lock failure: preserve original error
        // without globally invalidating a potentially valid session.
        if (failureReason === 'TRANSIENT_ERROR') {
          if (refreshOutcome.error instanceof ApiClientError) {
            throw refreshOutcome.error;
          }
          throw new NetworkError(
            'Unable to refresh session due to a temporary connection or server issue.',
            refreshOutcome.error,
          );
        }

        if (failureReason === 'LOCK_FAILED') {
          if (refreshOutcome.error instanceof AuthSessionError) {
            throw refreshOutcome.error;
          }
          throw new AuthSessionError({
            reason: 'LOCK_FAILED',
            status: 401,
            code: normalizedError.code,
            message:
              'Unable to acquire cross-tab session refresh lock. Please try again.',
            requestId: normalizedError.requestId,
            cause: refreshOutcome.error,
          });
        }

        // Confirmed backend session rejection or missing Web Locks API (fail closed).
        // Only invoke onSessionInvalidated if not already atomically handled by
        // the refresh coordinator AND epoch still matches the originating request.
        const epochStillCurrent =
          requestEpoch === undefined || config.getSessionEpoch?.() === requestEpoch;

        if (!refreshOutcome.alreadyHandledInvalidation && epochStillCurrent) {
          config.onSessionInvalidated?.(failureReason, requestEpoch);
        }

        if (refreshOutcome.error instanceof AuthSessionError) {
          throw refreshOutcome.error;
        }

        throw new AuthSessionError({
          reason: failureReason,
          status: 401,
          code: normalizedError.code,
          message: normalizedError.message,
          requestId: normalizedError.requestId,
          cause: refreshOutcome.error,
        });
      }

      throw normalizedError;
    }

    // Success status handling
    if (trimmedText.length === 0) {
      if (response.status === 204) {
        return {
          data: undefined as TData,
          meta: {
            requestId: response.headers.get('x-request-id') ?? '',
          },
          status: response.status,
        };
      }
      throw new MalformedResponseError(
        response.status,
        'Server returned an empty response body.',
        response.headers.get('x-request-id') ?? undefined,
      );
    }

    if (jsonParseError !== null || parsedRecord === null) {
      throw new MalformedResponseError(
        response.status,
        'Server returned invalid JSON.',
        response.headers.get('x-request-id') ?? undefined,
        jsonParseError ?? undefined,
      );
    }

    if (!isApiSuccessEnvelope(parsedRecord)) {
      throw new MalformedResponseError(
        response.status,
        'Server response did not match the expected API success envelope.',
        extractRequestId(parsedRecord, response),
      );
    }

    return {
      data: parsedRecord.data as TData,
      meta: parsedRecord.meta,
      status: response.status,
    };
  };

  return {
    request: <TData, TBody = unknown>(
      path: string,
      options?: ApiRequestOptions<TBody>,
    ) => performRequest<TData, TBody>(path, options, false),

    get: async <TData>(
      path: string,
      options?: Omit<ApiRequestOptions<never>, 'method' | 'body'>,
    ) => {
      const result = await performRequest<TData, never>(
        path,
        { ...options, method: 'GET' },
        false,
      );
      return result.data;
    },

    post: async <TData, TBody = unknown>(
      path: string,
      body?: TBody,
      options?: Omit<ApiRequestOptions<TBody>, 'method' | 'body'>,
    ) => {
      const result = await performRequest<TData, TBody>(
        path,
        { ...options, method: 'POST', body },
        false,
      );
      return result.data;
    },

    patch: async <TData, TBody = unknown>(
      path: string,
      body?: TBody,
      options?: Omit<ApiRequestOptions<TBody>, 'method' | 'body'>,
    ) => {
      const result = await performRequest<TData, TBody>(
        path,
        { ...options, method: 'PATCH', body },
        false,
      );
      return result.data;
    },

    put: async <TData, TBody = unknown>(
      path: string,
      body?: TBody,
      options?: Omit<ApiRequestOptions<TBody>, 'method' | 'body'>,
    ) => {
      const result = await performRequest<TData, TBody>(
        path,
        { ...options, method: 'PUT', body },
        false,
      );
      return result.data;
    },

    delete: async <TData>(
      path: string,
      options?: Omit<ApiRequestOptions<never>, 'method' | 'body'>,
    ) => {
      const result = await performRequest<TData, never>(
        path,
        { ...options, method: 'DELETE' },
        false,
      );
      return result.data;
    },
  };
}
