import { afterEach, describe, expect, it, vi } from 'vitest';
import { API_ERROR_CODES } from '@robotics-platform/shared';
import {
  AuthSessionError,
  HttpApiError,
  MalformedResponseError,
  NetworkError,
  RequestAbortedError,
  RequestTimeoutError,
  ValidationApiError,
  createApiClient,
  getApiBaseUrl,
  resolveApiUrl,
} from '../api';

function jsonResponse(
  body: unknown,
  init: { status?: number; headers?: Record<string, string> } = {},
): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: {
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });
}

describe('API URL resolution and validation', () => {
  it('supports default unset/blank proxy mode and explicit HTTP(S) base URLs without double /api prefixes', () => {
    expect(getApiBaseUrl(undefined)).toBe('');
    expect(getApiBaseUrl('   ')).toBe('');
    expect(resolveApiUrl('/api/v1/health', undefined)).toBe('/api/v1/health');
    expect(resolveApiUrl('api/v1/health', '   ')).toBe('/api/v1/health');

    expect(getApiBaseUrl('https://api.example.com/')).toBe('https://api.example.com');
    expect(getApiBaseUrl('http://127.0.0.1:4000/')).toBe('http://127.0.0.1:4000');
    expect(resolveApiUrl('/api/v1/auth/login', 'https://api.example.com')).toBe(
      'https://api.example.com/api/v1/auth/login',
    );

    // Prevents accidental double `/api/api/...` prefix when explicit base URL already ends with `/api`
    expect(resolveApiUrl('/api/v1/auth/login', 'https://api.example.com/api')).toBe(
      'https://api.example.com/api/v1/auth/login',
    );
    expect(resolveApiUrl('/api/v1/auth/login', 'https://api.example.com/api/')).toBe(
      'https://api.example.com/api/v1/auth/login',
    );
    expect(resolveApiUrl('/api', 'https://api.example.com/api')).toBe(
      'https://api.example.com/api',
    );
  });

  it('rejects malformed URLs, unsafe protocols, credentials, query/hash, and ASCII control characters anywhere in URL or path', () => {
    expect(() => getApiBaseUrl('not-a-url')).toThrow(/valid absolute/i);
    expect(() => getApiBaseUrl('javascript:alert(1)')).toThrow(/unsupported protocol/i);
    expect(() => getApiBaseUrl('ftp://files.example.com')).toThrow(/unsupported protocol/i);
    expect(() => getApiBaseUrl('data:text/plain,abc')).toThrow(/unsupported protocol/i);
    expect(() => getApiBaseUrl('//evil.example')).toThrow(/protocol-relative/i);
    expect(() => getApiBaseUrl('https://user:pass@api.example.com')).toThrow(/credentials/i);
    expect(() => getApiBaseUrl('https://api.example.com?x=1')).toThrow(/query strings/i);
    expect(() => getApiBaseUrl('https://api.example.com#frag')).toThrow(/query strings/i);

    // ASCII control characters [\u0000-\u001F\u007F] in base URL (including interior)
    expect(() => getApiBaseUrl('https://api.example.com\n')).toThrow(/control characters/i);
    expect(() => getApiBaseUrl('https://api.example.com/\r/v1')).toThrow(/control characters/i);
    expect(() => getApiBaseUrl('https://api.example.com/\t/v1')).toThrow(/control characters/i);
    expect(() => getApiBaseUrl('https://api.example.com/\u0000')).toThrow(/control characters/i);
    expect(() => getApiBaseUrl('https://api.example.com/\u007F')).toThrow(/control characters/i);

    // Unsafe paths and interior ASCII control characters (prevents WHATWG URL parser tab/newline bypass)
    expect(() => resolveApiUrl('//evil.example/api', '')).toThrow(/relative path/i);
    expect(() => resolveApiUrl('https://evil.example/api', '')).toThrow(/relative path/i);
    expect(() => resolveApiUrl('javascript:alert(1)', '')).toThrow(/relative path/i);
    expect(() => resolveApiUrl('/\\evil.example/api', '')).toThrow(/relative path/i);
    expect(() => resolveApiUrl('/\n/evil.example/api', '')).toThrow(/control characters/i);
    expect(() => resolveApiUrl('/\r/evil.example/api', '')).toThrow(/control characters/i);
    expect(() => resolveApiUrl('/\t/evil.example/api', '')).toThrow(/control characters/i);
    expect(() => resolveApiUrl('/api/v1/\u0000test', '')).toThrow(/control characters/i);
    expect(() => resolveApiUrl('/api/v1/\u007Ftest', '')).toThrow(/control characters/i);
    expect(() => resolveApiUrl('   ', '')).toThrow(/non-empty/i);
  });
});

describe('Typed API client', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('parses canonical success envelopes, attaches query params, headers, and credentials cleanly', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        success: true,
        data: { status: 'ok', count: 3 },
        meta: { requestId: 'req-123' },
      }),
    );

    const client = createApiClient({
      baseUrl: '',
      fetchImpl: fetchMock,
      getAccessToken: () => 'mem-access-token',
    });

    const result = await client.request<{ status: string; count: number }>(
      '/api/v1/items',
      {
        method: 'GET',
        query: { page: 2, active: true, omitted: undefined, empty: null },
        credentials: 'include',
      },
    );

    expect(result).toEqual({
      data: { status: 'ok', count: 3 },
      meta: { requestId: 'req-123' },
      status: 200,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0]!;
    expect(calledUrl).toBe('/api/v1/items?page=2&active=true');
    expect(calledInit?.credentials).toBe('include');
    const headers = new Headers(calledInit?.headers);
    expect(headers.get('Accept')).toBe('application/json');
    expect(headers.get('Authorization')).toBe('Bearer mem-access-token');
  });

  it('normalizes backend error envelopes into ValidationApiError, AuthSessionError, and HttpApiError', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            error: {
              code: API_ERROR_CODES.VALIDATION_ERROR,
              message: 'Validation failed',
              details: [{ field: 'email', issue: 'Invalid email address' }],
            },
            meta: { requestId: 'req-val-1' },
          },
          { status: 400 },
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            error: {
              code: API_ERROR_CODES.FORBIDDEN,
              message: 'Insufficient permissions',
            },
            meta: { requestId: 'req-forb-2' },
          },
          { status: 403 },
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            error: {
              code: API_ERROR_CODES.TOKEN_EXPIRED,
              message: 'Access token has expired',
            },
            meta: { requestId: 'req-exp-3' },
          },
          { status: 401 },
        ),
      );

    const client = createApiClient({ fetchImpl: fetchMock });

    await expect(client.post('/api/v1/auth/register', {}, { auth: false })).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof ValidationApiError &&
        err.status === 400 &&
        err.code === API_ERROR_CODES.VALIDATION_ERROR &&
        err.requestId === 'req-val-1' &&
        err.details?.[0]?.field === 'email',
    );

    await expect(client.get('/api/v1/admin/audit-logs')).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof HttpApiError &&
        err.status === 403 &&
        err.code === API_ERROR_CODES.FORBIDDEN &&
        err.requestId === 'req-forb-2',
    );

    await expect(client.get('/api/v1/auth/me')).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof AuthSessionError &&
        err.status === 401 &&
        err.code === API_ERROR_CODES.TOKEN_EXPIRED &&
        err.reason === 'TOKEN_EXPIRED' &&
        err.requestId === 'req-exp-3',
    );
  });

  it('handles malformed JSON, non-envelope success bodies, empty 200 vs 204, and non-JSON HTTP errors safely', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('{bad json', { status: 200 }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }, { status: 200 }))
      .mockResolvedValueOnce(new Response('', { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 204, headers: { 'x-request-id': 'req-204' } }))
      .mockResolvedValueOnce(new Response('<html>502 Bad Gateway</html>', { status: 502 }));

    const client = createApiClient({ fetchImpl: fetchMock });

    await expect(client.get('/api/v1/a')).rejects.toBeInstanceOf(MalformedResponseError);
    await expect(client.get('/api/v1/b')).rejects.toBeInstanceOf(MalformedResponseError);
    await expect(client.get('/api/v1/c')).rejects.toBeInstanceOf(MalformedResponseError);

    const res204 = await client.request<void>('/api/v1/d', { method: 'DELETE' });
    expect(res204.status).toBe(204);
    expect(res204.meta.requestId).toBe('req-204');

    await expect(client.get('/api/v1/e')).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof HttpApiError &&
        err.status === 502 &&
        err.code === 'HTTP_502' &&
        !err.message.includes('<html>'),
    );
  });

  it('normalizes network failures, AbortSignal cancellations, and timeouts without leaking tokens', async () => {
    const secretToken = 'super-secret-jwt-value';

    const failingFetch = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
    const client = createApiClient({
      fetchImpl: failingFetch,
      getAccessToken: () => secretToken,
    });

    await expect(client.get('/api/v1/auth/me')).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof NetworkError && !err.message.includes(secretToken),
    );

    // Already-aborted signal rejects immediately without calling fetch
    const abortedController = new AbortController();
    abortedController.abort('user-cancelled');
    const neverCalledFetch = vi.fn<typeof fetch>();
    const abortClient = createApiClient({ fetchImpl: neverCalledFetch });
    await expect(
      abortClient.get('/api/v1/auth/me', { signal: abortedController.signal }),
    ).rejects.toBeInstanceOf(RequestAbortedError);
    expect(neverCalledFetch).not.toHaveBeenCalled();

    // Timeout triggers RequestTimeoutError
    vi.useFakeTimers();
    const hangingFetch = vi.fn<typeof fetch>((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });

    const timeoutClient = createApiClient({
      fetchImpl: hangingFetch,
      defaultTimeoutMs: 500,
    });

    const pending = timeoutClient.get('/api/v1/slow');
    const assertion = expect(pending).rejects.toBeInstanceOf(RequestTimeoutError);
    await vi.advanceTimersByTimeAsync(600);
    await assertion;
  });

  it('retries safe GET at most once after coordinated refresh, blocks default mutation retries, and invalidates on refresh failure', async () => {
    let currentToken = 'expired-token';
    const refreshMock = vi.fn().mockResolvedValue({
      ok: true,
      accessToken: 'fresh-token',
    });
    const invalidatedMock = vi.fn();

    const fetchMock = vi
      .fn<typeof fetch>()
      // 1. Safe GET -> 401 -> refresh -> retry -> 200
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            error: { code: API_ERROR_CODES.TOKEN_EXPIRED, message: 'Expired' },
            meta: { requestId: 'r1' },
          },
          { status: 401 },
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: { ok: true },
          meta: { requestId: 'r2' },
        }),
      )
      // 2. Non-idempotent POST -> 401 -> NOT automatically retried
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            error: { code: API_ERROR_CODES.TOKEN_EXPIRED, message: 'Expired' },
            meta: { requestId: 'r3' },
          },
          { status: 401 },
        ),
      );

    const client = createApiClient({
      fetchImpl: fetchMock,
      getAccessToken: () => currentToken,
      refreshAccessToken: async () => {
        const res = await refreshMock();
        if (res.ok && res.accessToken) {
          currentToken = res.accessToken;
        }
        return res;
      },
      onSessionInvalidated: invalidatedMock,
    });

    const getData = await client.get<{ ok: boolean }>('/api/v1/auth/me');
    expect(getData).toEqual({ ok: true });
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(new Headers(fetchMock.mock.calls[1]![1]?.headers).get('Authorization')).toBe(
      'Bearer fresh-token',
    );

    // Default POST mutation does NOT retry automatically on 401
    await expect(client.post('/api/v1/users/me/addresses', { label: 'Home' })).rejects.toBeInstanceOf(
      AuthSessionError,
    );
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(invalidatedMock).not.toHaveBeenCalled();

    // Refresh failure invalidates session and never loops
    const failingRefreshClient = createApiClient({
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
        jsonResponse(
          {
            success: false,
            error: { code: API_ERROR_CODES.UNAUTHORIZED, message: 'Unauthorized' },
            meta: { requestId: 'r4' },
          },
          { status: 401 },
        ),
      ),
      getAccessToken: () => 'stale-token',
      refreshAccessToken: async () => ({ ok: false, reason: 'REFRESH_FAILED' }),
      onSessionInvalidated: invalidatedMock,
    });

    await expect(failingRefreshClient.get('/api/v1/auth/me')).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof AuthSessionError && err.reason === 'REFRESH_FAILED',
    );
    expect(invalidatedMock).toHaveBeenCalledWith('REFRESH_FAILED', undefined);
  });

  it('allows opt-in retryOnAuthExpired mutations ONLY on TOKEN_EXPIRED (never UNAUTHORIZED) and enforces resolved-pathname exclusions with /api baseUrl', async () => {
    const refreshMock = vi.fn().mockResolvedValue({
      ok: true,
      accessToken: 'refreshed-jwt',
    });

    const fetchMock = vi
      .fn<typeof fetch>()
      // 1. Opt-in mutation gets TOKEN_EXPIRED -> refreshes & retries once -> 200
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            error: { code: API_ERROR_CODES.TOKEN_EXPIRED, message: 'Expired' },
            meta: { requestId: 'm1' },
          },
          { status: 401 },
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: { updated: true },
          meta: { requestId: 'm2' },
        }),
      )
      // 2. Opt-in mutation gets generic UNAUTHORIZED -> MUST NOT retry
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            error: { code: API_ERROR_CODES.UNAUTHORIZED, message: 'Invalid session' },
            meta: { requestId: 'm3' },
          },
          { status: 401 },
        ),
      )
      // 3. Direct call to /v1/auth/login?next=/account with baseUrl ending in /api -> MUST be excluded from refresh
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            error: { code: API_ERROR_CODES.TOKEN_EXPIRED, message: 'Excluded' },
            meta: { requestId: 'm4' },
          },
          { status: 401 },
        ),
      );

    const client = createApiClient({
      baseUrl: 'https://api.example.com/api',
      fetchImpl: fetchMock,
      getAccessToken: () => 'old-jwt',
      refreshAccessToken: refreshMock,
    });

    const retried = await client.patch<{ updated: boolean }>(
      '/api/v1/users/me',
      { firstName: 'Ada' },
      { retryOnAuthExpired: true },
    );
    expect(retried).toEqual({ updated: true });
    expect(refreshMock).toHaveBeenCalledTimes(1);

    await expect(
      client.patch('/api/v1/users/me', { firstName: 'Ada' }, { retryOnAuthExpired: true }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof AuthSessionError && err.code === API_ERROR_CODES.UNAUTHORIZED,
    );
    expect(refreshMock).toHaveBeenCalledTimes(1);

    // L-1: baseUrl ends with /api and caller passes /v1/auth/login with query string -> still excluded
    await expect(
      client.post('/v1/auth/login?from=home', { email: 'a@b.com', password: 'x' }, { retryOnAuthExpired: true }),
    ).rejects.toBeInstanceOf(AuthSessionError);
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });
});
