import { StrictMode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  API_ERROR_CODES,
  PERMISSIONS,
  type AuthSessionResponseDto,
  type AuthUserMeDto,
  type Permission,
} from '@robotics-platform/shared';
import {
  AuthSessionError,
  HttpApiError,
  MalformedResponseError,
  NetworkError,
  QUERY_KEYS,
  RequestAbortedError,
  RequestTimeoutError,
  ValidationApiError,
  clearAuthenticatedQueryCache,
  createAppQueryClient,
  shouldRetryApiQuery,
} from '../api';
import {
  AuthProvider,
  createAuthSessionController,
  useAuth,
  useHasPermission,
  type BroadcastChannelLike,
  type LockManagerLike,
} from '../auth';

function createSessionDto(overrides: {
  accessToken?: string;
  permissions?: Permission[];
  roles?: AuthSessionResponseDto['user']['roles'];
  preferredLanguage?: 'ar' | 'en';
} = {}): AuthSessionResponseDto {
  return {
    user: {
      id: '507f1f77bcf86cd799439011',
      email: 'member@robotics.example',
      firstName: 'Omar',
      lastName: 'Salem',
      roles: overrides.roles ?? ['student', 'customer'],
      preferredLanguage: overrides.preferredLanguage ?? 'en',
      status: 'active',
      isEmailVerified: true,
      lastLoginAt: '2026-12-14T00:00:00.000Z',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-14T00:00:00.000Z',
    },
    permissions: overrides.permissions ?? [
      PERMISSIONS.USERS_READ_OWN,
      PERMISSIONS.USERS_UPDATE_OWN,
    ],
    token: {
      accessToken: overrides.accessToken ?? 'mem-jwt-token-v1',
      tokenType: 'Bearer',
      expiresIn: 900,
    },
  };
}

function okResponse(data: unknown, status = 200): Response {
  return new Response(
    JSON.stringify({
      success: true,
      data,
      meta: { requestId: 'req-session-1' },
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function errResponse(code: string, message: string, status: number): Response {
  return new Response(
    JSON.stringify({
      success: false,
      error: { code, message },
      meta: { requestId: 'req-session-err' },
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function createMockLockManager(): LockManagerLike {
  return {
    async request<T>(
      _name: string,
      _options: { mode: 'exclusive' | 'shared' },
      callback: (lock: unknown) => Promise<T> | T,
    ): Promise<T> {
      return callback({});
    },
  };
}

function createSharedBroadcastBus() {
  const peers = new Set<{
    closed: boolean;
    listeners: Set<(event: MessageEvent) => void>;
  }>();
  const published: unknown[] = [];

  const createChannel = (_name: string): BroadcastChannelLike => {
    const peer = {
      closed: false,
      listeners: new Set<(event: MessageEvent) => void>(),
    };
    peers.add(peer);

    return {
      postMessage(message: unknown) {
        published.push(message);
        for (const other of peers) {
          if (other !== peer && !other.closed) {
            for (const listener of other.listeners) {
              listener({ data: message } as MessageEvent);
            }
          }
        }
      },
      addEventListener(_type, listener) {
        peer.listeners.add(listener);
      },
      removeEventListener(_type, listener) {
        peer.listeners.delete(listener);
      },
      close() {
        peer.closed = true;
        peer.listeners.clear();
        peers.delete(peer);
      },
    };
  };

  return { createChannel, published, peers };
}

function AuthStatusProbe() {
  const auth = useAuth();
  const canReadOwn = useHasPermission(PERMISSIONS.USERS_READ_OWN);
  const canReadAny = useHasPermission(PERMISSIONS.USERS_READ_ANY);

  return (
    <div>
      <span data-testid="auth-status">{auth.status}</span>
      <span data-testid="auth-email">{auth.user?.email ?? 'none'}</span>
      <span data-testid="perm-own">{String(canReadOwn)}</span>
      <span data-testid="perm-any">{String(canReadAny)}</span>
    </div>
  );
}

describe('AuthSessionController, AuthProvider, and TanStack Query integration', () => {
  it('transitions from idle to unauthenticated when initial refresh has no valid cookie', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        errResponse(API_ERROR_CODES.UNAUTHORIZED, 'No refresh cookie', 401),
      );

    const controller = createAuthSessionController({
      fetchImpl: fetchMock,
      lockManager: createMockLockManager(),
    });

    expect(controller.getState().status).toBe('idle');
    expect(controller.getState().isAuthenticated).toBe(false);

    const finalState = await controller.initializeSession();
    expect(finalState.status).toBe('unauthenticated');
    expect(finalState.user).toBeNull();
    expect(finalState.permissions).toEqual([]);
    expect(controller.getAccessToken()).toBeNull();
  });

  it('transitions to controlled session_expired when navigator.locks is unavailable during session initialization', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const controller = createAuthSessionController({
      fetchImpl: fetchMock,
      lockManager: null,
    });

    const finalState = await controller.initializeSession();
    expect(finalState.status).toBe('session_expired');
    expect(finalState.sessionExpiredReason).toBe('LOCK_UNAVAILABLE');
    expect(finalState.user).toBeNull();
    expect(controller.getAccessToken()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('initializes an authenticated session under React StrictMode with a single refresh and uses authoritative backend permissions only', async () => {
    const syncLanguage = vi.fn().mockResolvedValue('en');
    // User has `admin` role, but backend returns ONLY `users:read:own` permissions.
    // Frontend MUST respect backend `permissions` and NEVER derive admin permissions from role names!
    const session = createSessionDto({
      roles: ['admin'],
      permissions: [PERMISSIONS.USERS_READ_OWN],
      preferredLanguage: 'en',
    });

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(okResponse(session));
    const controller = createAuthSessionController({
      fetchImpl: fetchMock,
      lockManager: createMockLockManager(),
      syncLanguage,
    });

    render(
      <StrictMode>
        <AuthProvider controller={controller} autoInitialize>
          <AuthStatusProbe />
        </AuthProvider>
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('authenticated');
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('auth-email')).toHaveTextContent('member@robotics.example');
    expect(screen.getByTestId('perm-own')).toHaveTextContent('true');
    expect(screen.getByTestId('perm-any')).toHaveTextContent('false');
    expect(syncLanguage).toHaveBeenCalledWith('en');
  });

  it('stores access token strictly in memory on login, never in web storage, and does not create a session on registration', async () => {
    const session = createSessionDto({ accessToken: 'in-memory-only-jwt' });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        okResponse(
          {
            user: { ...session.user, status: 'pending_verification', isEmailVerified: false },
            emailDispatched: true,
            message: 'Verify your email',
          },
          201,
        ),
      )
      .mockResolvedValueOnce(okResponse(session));

    const controller = createAuthSessionController({
      fetchImpl: fetchMock,
      lockManager: createMockLockManager(),
      syncLanguage: vi.fn().mockResolvedValue('en'),
    });

    // Registration must NOT establish a session or store tokens
    const reg = await controller.register({
      email: 'member@robotics.example',
      password: 'Password1!',
      firstName: 'Omar',
      lastName: 'Salem',
      preferredLanguage: 'ar',
    });
    expect(reg.emailDispatched).toBe(true);
    expect(controller.getState().isAuthenticated).toBe(false);
    expect(controller.getAccessToken()).toBeNull();

    // Login stores access token in memory ONLY
    await controller.login({
      email: 'member@robotics.example',
      password: 'Password1!',
    });

    expect(controller.getState().isAuthenticated).toBe(true);
    expect(controller.getAccessToken()).toBe('in-memory-only-jwt');
    expect(JSON.stringify(window.localStorage)).not.toContain('in-memory-only-jwt');
    expect(JSON.stringify(window.sessionStorage)).not.toContain('in-memory-only-jwt');
  });

  it('clears local session, authenticated query cache, and broadcasts LOGOUT on success, 401, and network failure', async () => {
    const scenarios = [
      {
        label: '200 success',
        logoutResponse: () => Promise.resolve(okResponse({ message: 'Logged out' })),
      },
      {
        label: '401 expired JWT',
        logoutResponse: () =>
          Promise.resolve(
            errResponse(API_ERROR_CODES.TOKEN_EXPIRED, 'Token expired', 401),
          ),
      },
      {
        label: 'network outage',
        logoutResponse: () => Promise.reject(new TypeError('Offline')),
      },
    ];

    for (const scenario of scenarios) {
      const bus = createSharedBroadcastBus();
      const queryClient = createAppQueryClient();
      const session = createSessionDto({ accessToken: `tok-${scenario.label}` });

      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(okResponse(session))
        .mockImplementationOnce(() => scenario.logoutResponse());

      const controller = createAuthSessionController({
        fetchImpl: fetchMock,
        queryClient,
        lockManager: createMockLockManager(),
        createBroadcastChannel: bus.createChannel,
        syncLanguage: vi.fn().mockResolvedValue('en'),
      });
      const disconnect = controller.connect();

      await controller.login({
        email: 'member@robotics.example',
        password: 'Password1!',
      });

      // Populate authenticated queries plus an unrelated public query
      queryClient.setQueryData(QUERY_KEYS.auth.me(), { id: session.user.id });
      queryClient.setQueryData(QUERY_KEYS.account.addresses(), [{ id: 'addr-1' }]);
      queryClient.setQueryData(['catalog', 'public'], [{ id: 'kit-1' }]);

      await controller.logout();

      expect(controller.getState().status).toBe('unauthenticated');
      expect(controller.getState().user).toBeNull();
      expect(controller.getAccessToken()).toBeNull();
      expect(queryClient.getQueryData(QUERY_KEYS.auth.me())).toBeUndefined();
      expect(queryClient.getQueryData(QUERY_KEYS.account.addresses())).toBeUndefined();
      expect(queryClient.getQueryData(['catalog', 'public'])).toEqual([{ id: 'kit-1' }]);

      expect(bus.published).toHaveLength(1);
      expect((bus.published[0] as Record<string, unknown>).type).toBe('LOGOUT');
      expect(JSON.stringify(bus.published[0])).not.toContain(`tok-${scenario.label}`);

      disconnect();
    }
  });

  it('invalidates local session and sibling tabs on password change and cross-tab logout, and rejects delayed /me resurrection', async () => {
    const bus = createSharedBroadcastBus();
    const sessionA = createSessionDto({ accessToken: 'token-tab-a' });
    const sessionB = createSessionDto({ accessToken: 'token-tab-b' });

    let resolveDelayedMe!: (res: Response) => void;
    const fetchTabA = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(okResponse(sessionA))
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveDelayedMe = resolve;
          }),
      );

    const fetchTabB = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(okResponse(sessionB))
      .mockResolvedValueOnce(okResponse({ message: 'Password updated' }));

    const queryClientA = createAppQueryClient();
    const queryClientB = createAppQueryClient();

    const tabA = createAuthSessionController({
      fetchImpl: fetchTabA,
      queryClient: queryClientA,
      lockManager: createMockLockManager(),
      createBroadcastChannel: bus.createChannel,
      tabId: 'tab-a',
      syncLanguage: vi.fn().mockResolvedValue('en'),
    });
    const tabB = createAuthSessionController({
      fetchImpl: fetchTabB,
      queryClient: queryClientB,
      lockManager: createMockLockManager(),
      createBroadcastChannel: bus.createChannel,
      tabId: 'tab-b',
      syncLanguage: vi.fn().mockResolvedValue('en'),
    });

    const disconnectA = tabA.connect();
    const disconnectB = tabB.connect();

    await tabA.login({ email: 'member@robotics.example', password: 'Password1!' });
    await tabB.login({ email: 'member@robotics.example', password: 'Password1!' });
    queryClientA.setQueryData(QUERY_KEYS.account.profile(), { firstName: 'Omar' });

    // Start a slow `/auth/me` request in Tab A
    const pendingMe = tabA.refreshCurrentUser();
    await Promise.resolve();

    // Tab B changes password -> invalidates Tab B AND broadcasts PASSWORD_CHANGED to Tab A
    await tabB.changePassword({
      currentPassword: 'Password1!',
      newPassword: 'NewPassword2!',
    });

    expect(tabB.getState().status).toBe('unauthenticated');
    expect(tabB.getAccessToken()).toBeNull();
    expect(tabA.getState().status).toBe('unauthenticated');
    expect(tabA.getAccessToken()).toBeNull();
    expect(queryClientA.getQueryData(QUERY_KEYS.account.profile())).toBeUndefined();

    // Delayed `/auth/me` resolves in Tab A AFTER invalidation -> MUST be discarded!
    const delayedMePayload: AuthUserMeDto = {
      ...sessionA.user,
      permissions: sessionA.permissions,
      addresses: [],
    };
    resolveDelayedMe(okResponse(delayedMePayload));
    const delayedResult = await pendingMe;

    expect(delayedResult).toBeNull();
    expect(tabA.getState().status).toBe('unauthenticated');
    expect(tabA.getState().user).toBeNull();
    expect(tabA.getAccessToken()).toBeNull();

    // Explicit cross-tab LOGOUT from Tab B also invalidates a re-logged-in Tab A
    fetchTabA.mockResolvedValueOnce(okResponse(sessionA));
    fetchTabB
      .mockResolvedValueOnce(okResponse(sessionB))
      .mockResolvedValueOnce(okResponse({ message: 'Logged out' }));

    await tabA.login({ email: 'member@robotics.example', password: 'Password1!' });
    await tabB.login({ email: 'member@robotics.example', password: 'Password1!' });
    queryClientA.setQueryData(QUERY_KEYS.auth.me(), { id: sessionA.user.id });

    await tabB.logout();
    expect(tabA.getState().status).toBe('unauthenticated');
    expect(tabA.getAccessToken()).toBeNull();
    expect(queryClientA.getQueryData(QUERY_KEYS.auth.me())).toBeUndefined();

    disconnectA();
    disconnectB();
  });

  it('configures TanStack Query retry policy to never retry auth/validation/client/abort errors and bound transient retries', () => {
    expect(
      shouldRetryApiQuery(
        0,
        new AuthSessionError({ reason: 'UNAUTHORIZED', message: '401' }),
      ),
    ).toBe(false);
    expect(
      shouldRetryApiQuery(
        0,
        new ValidationApiError({ status: 400, message: 'Bad input' }),
      ),
    ).toBe(false);
    expect(
      shouldRetryApiQuery(
        0,
        new HttpApiError({ status: 403, code: 'FORBIDDEN', message: 'Denied' }),
      ),
    ).toBe(false);
    expect(
      shouldRetryApiQuery(
        0,
        new HttpApiError({ status: 404, code: 'RESOURCE_NOT_FOUND', message: 'Missing' }),
      ),
    ).toBe(false);
    expect(shouldRetryApiQuery(0, new RequestAbortedError())).toBe(false);

    // Transient network / 503 errors allow at most 1 retry
    expect(shouldRetryApiQuery(0, new NetworkError())).toBe(true);
    expect(shouldRetryApiQuery(1, new NetworkError())).toBe(false);
    expect(
      shouldRetryApiQuery(
        0,
        new HttpApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Unavailable' }),
      ),
    ).toBe(true);
    expect(
      shouldRetryApiQuery(
        1,
        new HttpApiError({ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'Unavailable' }),
      ),
    ).toBe(false);
  });

  it('H-1: prevents an older 401 refresh failure or refreshSession failure from destroying a newer login or overwriting explicit logout', async () => {
    // --- Scenario A: New login succeeds while an older 401 refresh fails ---
    const bus = createSharedBroadcastBus();
    const session1 = createSessionDto({ accessToken: 'session-1-expired' });
    const session2 = createSessionDto({
      accessToken: 'session-2-fresh',
      preferredLanguage: 'ar',
    });

    let resolveOldRefresh!: (res: Response) => void;
    let loginCalls = 0;
    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/login')) {
        loginCalls += 1;
        return Promise.resolve(okResponse(loginCalls === 1 ? session1 : session2));
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return Promise.resolve(
          errResponse(API_ERROR_CODES.TOKEN_EXPIRED, 'Token expired', 401),
        );
      }
      if (url.endsWith('/api/v1/auth/refresh')) {
        return new Promise<Response>((resolve) => {
          resolveOldRefresh = resolve;
        });
      }
      return Promise.resolve(okResponse({ message: 'ok' }));
    });

    const tabA = createAuthSessionController({
      fetchImpl: fetchMock,
      lockManager: createMockLockManager(),
      createBroadcastChannel: bus.createChannel,
      tabId: 'tab-a',
      syncLanguage: vi.fn().mockResolvedValue('ar'),
    });
    const tabB = createAuthSessionController({
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(okResponse(session2)),
      lockManager: createMockLockManager(),
      createBroadcastChannel: bus.createChannel,
      tabId: 'tab-b',
      syncLanguage: vi.fn().mockResolvedValue('ar'),
    });
    const disconnectA = tabA.connect();
    const disconnectB = tabB.connect();

    await tabA.login({ email: 'member@robotics.example', password: 'Password1!' });
    await tabB.login({ email: 'member@robotics.example', password: 'Password1!' });

    // Trigger 401 -> starts refresh for session 1
    const oldMePromise = tabA.apiClient.get('/api/v1/auth/me');
    await vi.waitFor(() => {
      expect(resolveOldRefresh).toBeTypeOf('function');
    });

    // User completes a brand-new login (session 2) while old refresh is still pending
    await tabA.login({ email: 'member@robotics.example', password: 'Password1!' });
    expect(tabA.getAccessToken()).toBe('session-2-fresh');

    // Old session-1 refresh fails with 401 -> MUST NOT wipe session 2 or broadcast logout to Tab B!
    resolveOldRefresh(errResponse(API_ERROR_CODES.UNAUTHORIZED, 'Old cookie invalid', 401));
    await expect(oldMePromise).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof AuthSessionError && err.reason === 'SESSION_INVALIDATED',
    );

    expect(tabA.getState().status).toBe('authenticated');
    expect(tabA.getAccessToken()).toBe('session-2-fresh');
    expect(tabB.getState().status).toBe('authenticated');
    expect(bus.published).toHaveLength(0);

    // --- Scenario B: Explicit logout during an in-flight 401 refresh stays `unauthenticated` ---
    let resolveLogoutRaceRefresh!: (res: Response) => void;
    const logoutRaceFetch = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/login')) {
        return Promise.resolve(okResponse(session1));
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return Promise.resolve(
          errResponse(API_ERROR_CODES.TOKEN_EXPIRED, 'Token expired', 401),
        );
      }
      if (url.endsWith('/api/v1/auth/refresh')) {
        return new Promise<Response>((resolve) => {
          resolveLogoutRaceRefresh = resolve;
        });
      }
      return Promise.resolve(okResponse({ message: 'Logged out' }));
    });

    const logoutRaceCtrl = createAuthSessionController({
      fetchImpl: logoutRaceFetch,
      lockManager: createMockLockManager(),
      syncLanguage: vi.fn().mockResolvedValue('en'),
    });

    await logoutRaceCtrl.login({ email: 'member@robotics.example', password: 'Password1!' });
    const pending401 = logoutRaceCtrl.apiClient.get('/api/v1/auth/me');
    await vi.waitFor(() => {
      expect(resolveLogoutRaceRefresh).toBeTypeOf('function');
    });

    await logoutRaceCtrl.logout();
    expect(logoutRaceCtrl.getState().status).toBe('unauthenticated');

    resolveLogoutRaceRefresh(errResponse(API_ERROR_CODES.UNAUTHORIZED, 'Revoked', 401));
    await expect(pending401).rejects.toBeInstanceOf(AuthSessionError);

    // Must remain `unauthenticated` — NEVER overwritten to `session_expired`!
    expect(logoutRaceCtrl.getState().status).toBe('unauthenticated');
    expect(logoutRaceCtrl.getState().sessionExpiredReason).toBeNull();
    expect(logoutRaceCtrl.getAccessToken()).toBeNull();

    // --- Scenario C: refreshSession() failing after a concurrent login preserves new session ---
    let resolveDirectRefresh!: (res: Response) => void;
    const directRefreshFetch = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/refresh')) {
        return new Promise<Response>((resolve) => {
          resolveDirectRefresh = resolve;
        });
      }
      return Promise.resolve(okResponse(session2));
    });

    const directCtrl = createAuthSessionController({
      fetchImpl: directRefreshFetch,
      lockManager: createMockLockManager(),
      syncLanguage: vi.fn().mockResolvedValue('ar'),
    });

    const directRefreshPromise = directCtrl.refreshSession();
    await vi.waitFor(() => {
      expect(resolveDirectRefresh).toBeTypeOf('function');
    });

    await directCtrl.login({ email: 'member@robotics.example', password: 'Password1!' });
    resolveDirectRefresh(errResponse(API_ERROR_CODES.UNAUTHORIZED, 'Old cookie', 401));
    const directOutcome = await directRefreshPromise;

    expect(directOutcome.ok).toBe(false);
    if (!directOutcome.ok) {
      expect(directOutcome.reason).toBe('SESSION_INVALIDATED');
    }
    expect(directCtrl.getState().status).toBe('authenticated');
    expect(directCtrl.getAccessToken()).toBe('session-2-fresh');

    // --- Scenario D: initializeSession() delayed failure after concurrent login preserves login ---
    let resolveInitRefresh!: (res: Response) => void;
    const initRaceFetch = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/refresh')) {
        return new Promise<Response>((resolve) => {
          resolveInitRefresh = resolve;
        });
      }
      return Promise.resolve(okResponse(session2));
    });

    const initRaceCtrl = createAuthSessionController({
      fetchImpl: initRaceFetch,
      lockManager: createMockLockManager(),
      syncLanguage: vi.fn().mockResolvedValue('ar'),
    });

    const initPromise = initRaceCtrl.initializeSession();
    await vi.waitFor(() => {
      expect(resolveInitRefresh).toBeTypeOf('function');
    });

    await initRaceCtrl.login({ email: 'member@robotics.example', password: 'Password1!' });
    resolveInitRefresh(errResponse(API_ERROR_CODES.UNAUTHORIZED, 'No cookie', 401));
    await initPromise;

    expect(initRaceCtrl.getState().status).toBe('authenticated');
    expect(initRaceCtrl.getAccessToken()).toBe('session-2-fresh');

    disconnectA();
    disconnectB();
  });

  it('M-1: does not broadcast SESSION_INVALIDATED or destroy valid sibling tabs on transient 503, NetworkError, or Web Lock rejection', async () => {
    const bus = createSharedBroadcastBus();
    const sessionA = createSessionDto({ accessToken: 'tok-a' });
    const sessionB = createSessionDto({ accessToken: 'tok-b' });

    const fetchTabA = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(okResponse(sessionA))
      // 1st GET /me -> 401, refresh -> 503
      .mockResolvedValueOnce(errResponse(API_ERROR_CODES.TOKEN_EXPIRED, 'Expired', 401))
      .mockResolvedValueOnce(errResponse(API_ERROR_CODES.SERVICE_UNAVAILABLE, 'Redis down', 503))
      // 2nd GET /me -> 401, refresh -> NetworkError
      .mockResolvedValueOnce(errResponse(API_ERROR_CODES.TOKEN_EXPIRED, 'Expired', 401))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const tabA = createAuthSessionController({
      fetchImpl: fetchTabA,
      lockManager: createMockLockManager(),
      createBroadcastChannel: bus.createChannel,
      tabId: 'tab-a',
      syncLanguage: vi.fn().mockResolvedValue('en'),
    });
    const tabB = createAuthSessionController({
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(okResponse(sessionB)),
      lockManager: createMockLockManager(),
      createBroadcastChannel: bus.createChannel,
      tabId: 'tab-b',
      syncLanguage: vi.fn().mockResolvedValue('en'),
    });

    const disconnectA = tabA.connect();
    const disconnectB = tabB.connect();

    await tabA.login({ email: 'member@robotics.example', password: 'Password1!' });
    await tabB.login({ email: 'member@robotics.example', password: 'Password1!' });

    // Transient 503 during refresh -> throws HttpApiError(503), no broadcast, Tab B stays authenticated
    await expect(tabA.apiClient.get('/api/v1/auth/me')).rejects.toSatisfy(
      (err: unknown) => err instanceof HttpApiError && err.status === 503,
    );
    expect(bus.published).toHaveLength(0);
    expect(tabA.getState().status).toBe('authenticated');
    expect(tabB.getState().status).toBe('authenticated');

    // Transient NetworkError during refresh -> throws NetworkError, no broadcast, Tab B stays authenticated
    await expect(tabA.apiClient.get('/api/v1/auth/me')).rejects.toBeInstanceOf(
      NetworkError,
    );
    expect(bus.published).toHaveLength(0);
    expect(tabA.getState().status).toBe('authenticated');
    expect(tabB.getState().status).toBe('authenticated');

    // Web Lock SecurityError rejection -> throws AuthSessionError(LOCK_FAILED), no broadcast, no refresh call
    const lockRejectFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(okResponse(sessionA))
      .mockResolvedValueOnce(errResponse(API_ERROR_CODES.TOKEN_EXPIRED, 'Expired', 401));
    const tabC = createAuthSessionController({
      fetchImpl: lockRejectFetch,
      lockManager: {
        request: vi.fn().mockRejectedValue(new DOMException('Denied', 'SecurityError')),
      },
      createBroadcastChannel: bus.createChannel,
      tabId: 'tab-c',
      syncLanguage: vi.fn().mockResolvedValue('en'),
    });
    const disconnectC = tabC.connect();
    await tabC.login({ email: 'member@robotics.example', password: 'Password1!' });

    await expect(tabC.apiClient.get('/api/v1/auth/me')).rejects.toSatisfy(
      (err: unknown) => err instanceof AuthSessionError && err.reason === 'LOCK_FAILED',
    );
    expect(lockRejectFetch).toHaveBeenCalledTimes(2); // login + /me ONLY, zero /refresh call
    expect(bus.published).toHaveLength(0);
    expect(tabB.getState().status).toBe('authenticated');

    disconnectA();
    disconnectB();
    disconnectC();
  });

  it('coordinates concurrent 401 GET requests with a single refresh and prevents stale TanStack Queries or pre-login caches from surviving invalidation/login', async () => {
    const initialSession = createSessionDto({ accessToken: 'expired-jwt' });
    const refreshedSession = createSessionDto({ accessToken: 'fresh-jwt' });

    let refreshCallCount = 0;
    const fetchMock = vi.fn<typeof fetch>((input, init) => {
      const url = String(input);
      const authHeader = new Headers(init?.headers).get('Authorization');

      if (url.endsWith('/api/v1/auth/login')) {
        return Promise.resolve(okResponse(initialSession));
      }
      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshCallCount += 1;
        return Promise.resolve(okResponse(refreshedSession));
      }
      if (authHeader === 'Bearer expired-jwt') {
        return Promise.resolve(
          errResponse(API_ERROR_CODES.TOKEN_EXPIRED, 'Expired', 401),
        );
      }
      return Promise.resolve(okResponse({ endpoint: url, ok: true }));
    });

    const queryClient = createAppQueryClient();
    const controller = createAuthSessionController({
      fetchImpl: fetchMock,
      queryClient,
      lockManager: createMockLockManager(),
      syncLanguage: vi.fn().mockResolvedValue('en'),
    });

    await controller.login({ email: 'member@robotics.example', password: 'Password1!' });

    // Two concurrent GET requests hit 401 simultaneously -> strictly ONE refresh, both retry & succeed
    const [res1, res2] = await Promise.all([
      controller.apiClient.get<{ endpoint: string; ok: boolean }>('/api/v1/resource-a'),
      controller.apiClient.get<{ endpoint: string; ok: boolean }>('/api/v1/resource-b'),
    ]);

    expect(refreshCallCount).toBe(1);
    expect(res1).toEqual({ endpoint: '/api/v1/resource-a', ok: true });
    expect(res2).toEqual({ endpoint: '/api/v1/resource-b', ok: true });
    expect(controller.getAccessToken()).toBe('fresh-jwt');

    // Stale in-flight TanStack Query completing after clearAuthenticatedQueryCache cannot repopulate cache
    let resolveStaleQuery!: (val: { id: string }) => void;
    const inFlightQuery = queryClient.fetchQuery({
      queryKey: QUERY_KEYS.auth.me(),
      queryFn: () =>
        new Promise<{ id: string }>((resolve) => {
          resolveStaleQuery = resolve;
        }),
    });

    clearAuthenticatedQueryCache(queryClient);
    resolveStaleQuery({ id: 'stale-user-data' });
    await inFlightQuery.catch(() => undefined);

    expect(queryClient.getQueryData(QUERY_KEYS.auth.me())).toBeUndefined();

    // L-2: login() clears stale authenticated cache populated during login flight while preserving public cache
    let resolveDelayedLogin!: (res: Response) => void;
    const l2QueryClient = createAppQueryClient();
    l2QueryClient.setQueryData(['catalog', 'public'], [{ id: 'kit-public' }]);

    const l2Controller = createAuthSessionController({
      fetchImpl: vi.fn<typeof fetch>(
        () =>
          new Promise<Response>((resolve) => {
            resolveDelayedLogin = resolve;
          }),
      ),
      queryClient: l2QueryClient,
      lockManager: createMockLockManager(),
      syncLanguage: vi.fn().mockResolvedValue('en'),
    });

    const loginPromise = l2Controller.login({
      email: 'member@robotics.example',
      password: 'Password1!',
    });
    // Simulate stale authenticated cache landing while login is still in flight
    l2QueryClient.setQueryData(QUERY_KEYS.account.addresses(), [{ id: 'stale-addr' }]);
    resolveDelayedLogin(okResponse(refreshedSession));
    await loginPromise;

    expect(l2QueryClient.getQueryData(QUERY_KEYS.account.addresses())).toBeUndefined();
    expect(l2QueryClient.getQueryData(['catalog', 'public'])).toEqual([{ id: 'kit-public' }]);
  });

  it('M-1 Broadcast guards: ignores older SESSION_INVALIDATED/LOGOUT after new login, preserves explicit logout on SESSION_INVALIDATED, handles duplicate events idempotently, and enforces < vs >= timestamp boundary', async () => {
    const bus = createSharedBroadcastBus();
    let currentTime = 1_000;
    const clock = () => currentTime;

    const deliverRawBroadcast = (message: {
      type: 'LOGOUT' | 'SESSION_INVALIDATED' | 'PASSWORD_CHANGED';
      senderId: string;
      timestamp: number;
    }) => {
      for (const peer of bus.peers) {
        if (!peer.closed) {
          for (const listener of peer.listeners) {
            listener({ data: message } as MessageEvent);
          }
        }
      }
    };

    const user2Session: AuthSessionResponseDto = {
      ...createSessionDto({ accessToken: 'new-login-jwt-2', preferredLanguage: 'ar' }),
      user: {
        ...createSessionDto().user,
        id: '507f1f77bcf86cd799439099',
        email: 'fresh@robotics.example',
        preferredLanguage: 'ar',
      },
    };
    const user2Me: AuthUserMeDto = {
      ...user2Session.user,
      permissions: user2Session.permissions,
      addresses: [],
    };

    const fetchMock = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/login')) {
        return Promise.resolve(okResponse(user2Session));
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return Promise.resolve(okResponse(user2Me));
      }
      return Promise.resolve(okResponse({ message: 'Logged out' }));
    });

    const controller = createAuthSessionController({
      fetchImpl: fetchMock,
      lockManager: createMockLockManager(),
      createBroadcastChannel: bus.createChannel,
      tabId: 'tab-primary',
      now: clock,
      syncLanguage: vi.fn().mockResolvedValue('ar'),
    });
    const disconnect = controller.connect();

    // Establish a brand-new login at t = 2000
    currentTime = 2_000;
    await controller.login({ email: 'fresh@robotics.example', password: 'Password1!' });
    expect(controller.getState().status).toBe('authenticated');
    expect(controller.getAccessToken()).toBe('new-login-jwt-2');

    // 1. Older SESSION_INVALIDATED (t = 1999 < 2000) arrives after new login -> IGNORED
    deliverRawBroadcast({
      type: 'SESSION_INVALIDATED',
      senderId: 'tab-old',
      timestamp: 1_999,
    });
    expect(controller.getState().status).toBe('authenticated');
    expect(controller.getAccessToken()).toBe('new-login-jwt-2');
    expect(controller.getState().user?.email).toBe('fresh@robotics.example');

    // 2. Older LOGOUT (t = 1500 < 2000) arrives after new login -> IGNORED
    deliverRawBroadcast({
      type: 'LOGOUT',
      senderId: 'tab-old',
      timestamp: 1_500,
    });
    expect(controller.getState().status).toBe('authenticated');
    expect(controller.getAccessToken()).toBe('new-login-jwt-2');
    expect(controller.getState().user?.email).toBe('fresh@robotics.example');

    // Ordinary current-user refresh at t = 2500 MUST NOT reset sessionEstablishedAtMs (still 2000)
    currentTime = 2_500;
    await controller.refreshCurrentUser();
    expect(controller.getState().status).toBe('authenticated');

    // 5a. Equal timestamp (t = 2000 === sessionEstablishedAtMs) -> HONORED fail-safely
    deliverRawBroadcast({
      type: 'SESSION_INVALIDATED',
      senderId: 'tab-peer',
      timestamp: 2_000,
    });
    expect(controller.getState().status).toBe('session_expired');
    expect(controller.getState().sessionExpiredReason).toBe('SESSION_INVALIDATED');
    expect(controller.getAccessToken()).toBeNull();

    // Re-login at t = 3000 and verify newer timestamp (t = 3001 > 3000) -> HONORED
    currentTime = 3_000;
    await controller.login({ email: 'fresh@robotics.example', password: 'Password1!' });
    expect(controller.getState().status).toBe('authenticated');

    deliverRawBroadcast({
      type: 'LOGOUT',
      senderId: 'tab-peer',
      timestamp: 3_001,
    });
    expect(controller.getState().status).toBe('unauthenticated');
    expect(controller.getState().sessionExpiredReason).toBeNull();
    expect(controller.getAccessToken()).toBeNull();

    // 3. Explicit logout followed by SESSION_INVALIDATED -> MUST stay `unauthenticated` (reason: null)
    currentTime = 4_000;
    await controller.login({ email: 'fresh@robotics.example', password: 'Password1!' });
    bus.published.length = 0;

    currentTime = 4_100;
    await controller.logout();
    expect(controller.getState().status).toBe('unauthenticated');
    expect(controller.getState().sessionExpiredReason).toBeNull();
    expect(bus.published).toHaveLength(1); // Only the explicit LOGOUT

    const stateListener = vi.fn();
    const unsub = controller.subscribe(stateListener);

    deliverRawBroadcast({
      type: 'SESSION_INVALIDATED',
      senderId: 'tab-peer',
      timestamp: 4_105,
    });
    expect(controller.getState().status).toBe('unauthenticated');
    expect(controller.getState().sessionExpiredReason).toBeNull();
    expect(stateListener).not.toHaveBeenCalled();

    // 4. Duplicate LOGOUT and PASSWORD_CHANGED messages while already unauthenticated -> idempotent no-op
    deliverRawBroadcast({
      type: 'LOGOUT',
      senderId: 'tab-peer',
      timestamp: 4_110,
    });
    deliverRawBroadcast({
      type: 'PASSWORD_CHANGED',
      senderId: 'tab-peer',
      timestamp: 4_115,
    });
    expect(controller.getState().status).toBe('unauthenticated');
    expect(controller.getState().sessionExpiredReason).toBeNull();
    expect(stateListener).not.toHaveBeenCalled();
    expect(bus.published).toHaveLength(1); // No spurious re-broadcasts

    unsub();
    disconnect();
  });

  it('Stale operations: prevents old 401 refresh success, old 401 GET, and delayed changePassword from corrupting a newer login', async () => {
    const bus = createSharedBroadcastBus();
    const session1 = createSessionDto({ accessToken: 'session-1-jwt', preferredLanguage: 'en' });
    const session1Refreshed = createSessionDto({
      accessToken: 'session-1-stale-refreshed-jwt',
      preferredLanguage: 'en',
    });
    const session2: AuthSessionResponseDto = {
      ...createSessionDto({ accessToken: 'session-2-fresh-jwt', preferredLanguage: 'ar' }),
      user: {
        ...createSessionDto().user,
        id: '507f1f77bcf86cd799439022',
        email: 'second@robotics.example',
        preferredLanguage: 'ar',
      },
    };

    // --- 6. Old 401-triggered refresh SUCCEEDS (200) after newer login ---
    let resolveStaleRefreshSuccess!: (res: Response) => void;
    let loginCountA = 0;
    const fetchA = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/login')) {
        loginCountA += 1;
        return Promise.resolve(okResponse(loginCountA === 1 ? session1 : session2));
      }
      if (url.endsWith('/api/v1/auth/me')) {
        return Promise.resolve(errResponse(API_ERROR_CODES.TOKEN_EXPIRED, 'Expired', 401));
      }
      if (url.endsWith('/api/v1/auth/refresh')) {
        return new Promise<Response>((resolve) => {
          resolveStaleRefreshSuccess = resolve;
        });
      }
      return Promise.resolve(okResponse({ message: 'ok' }));
    });

    const ctrlA = createAuthSessionController({
      fetchImpl: fetchA,
      lockManager: createMockLockManager(),
      syncLanguage: vi.fn().mockResolvedValue('ar'),
    });

    await ctrlA.login({ email: 'member@robotics.example', password: 'Password1!' });
    const pendingOldGet = ctrlA.apiClient.get('/api/v1/auth/me');
    await vi.waitFor(() => {
      expect(resolveStaleRefreshSuccess).toBeTypeOf('function');
    });

    // Newer login completes while old refresh is in flight
    await ctrlA.login({ email: 'second@robotics.example', password: 'Password1!' });
    expect(ctrlA.getAccessToken()).toBe('session-2-fresh-jwt');
    expect(ctrlA.getState().user?.email).toBe('second@robotics.example');

    // Old refresh resolves with 200 -> MUST NOT restore session-1 token or user
    resolveStaleRefreshSuccess(okResponse(session1Refreshed));
    await expect(pendingOldGet).rejects.toSatisfy(
      (err: unknown) => err instanceof AuthSessionError && err.reason === 'SESSION_INVALIDATED',
    );
    expect(ctrlA.getState().status).toBe('authenticated');
    expect(ctrlA.getAccessToken()).toBe('session-2-fresh-jwt');
    expect(ctrlA.getState().user?.email).toBe('second@robotics.example');

    // --- 7. Old GET request returns 401 AFTER a newer login -> ZERO refresh calls ---
    let resolveDelayed401Get!: (res: Response) => void;
    let loginCountB = 0;
    let refreshCallsB = 0;
    const fetchB = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/login')) {
        loginCountB += 1;
        return Promise.resolve(okResponse(loginCountB === 1 ? session1 : session2));
      }
      if (url.endsWith('/api/v1/slow-resource')) {
        return new Promise<Response>((resolve) => {
          resolveDelayed401Get = resolve;
        });
      }
      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshCallsB += 1;
        return Promise.resolve(okResponse(session1Refreshed));
      }
      return Promise.resolve(okResponse({ message: 'ok' }));
    });

    const ctrlB = createAuthSessionController({
      fetchImpl: fetchB,
      lockManager: createMockLockManager(),
      syncLanguage: vi.fn().mockResolvedValue('ar'),
    });

    await ctrlB.login({ email: 'member@robotics.example', password: 'Password1!' });
    const slowGetPromise = ctrlB.apiClient.get('/api/v1/slow-resource');
    await vi.waitFor(() => {
      expect(resolveDelayed401Get).toBeTypeOf('function');
    });

    await ctrlB.login({ email: 'second@robotics.example', password: 'Password1!' });
    resolveDelayed401Get(errResponse(API_ERROR_CODES.TOKEN_EXPIRED, 'Old token expired', 401));

    await expect(slowGetPromise).rejects.toSatisfy(
      (err: unknown) => err instanceof AuthSessionError && err.reason === 'SESSION_INVALIDATED',
    );
    expect(refreshCallsB).toBe(0);
    expect(ctrlB.getState().status).toBe('authenticated');
    expect(ctrlB.getAccessToken()).toBe('session-2-fresh-jwt');

    // --- 8. L-1: changePassword() completes after logout + new login -> preserves new session, zero PASSWORD_CHANGED broadcast ---
    let resolveDelayedChangePassword!: (res: Response) => void;
    let loginCountC = 0;
    const fetchC = vi.fn<typeof fetch>((input) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/login')) {
        loginCountC += 1;
        return Promise.resolve(okResponse(loginCountC === 1 ? session1 : session2));
      }
      if (url.endsWith('/api/v1/users/me/password')) {
        return new Promise<Response>((resolve) => {
          resolveDelayedChangePassword = resolve;
        });
      }
      return Promise.resolve(okResponse({ message: 'Logged out' }));
    });

    const ctrlC = createAuthSessionController({
      fetchImpl: fetchC,
      lockManager: createMockLockManager(),
      createBroadcastChannel: bus.createChannel,
      tabId: 'tab-c',
      syncLanguage: vi.fn().mockResolvedValue('ar'),
    });
    const siblingTab = createAuthSessionController({
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(okResponse(session2)),
      lockManager: createMockLockManager(),
      createBroadcastChannel: bus.createChannel,
      tabId: 'tab-sibling',
      syncLanguage: vi.fn().mockResolvedValue('ar'),
    });

    const disconnectC = ctrlC.connect();
    const disconnectSibling = siblingTab.connect();

    await ctrlC.login({ email: 'member@robotics.example', password: 'Password1!' });
    const pendingChangePwd = ctrlC.changePassword({
      currentPassword: 'Password1!',
      newPassword: 'NewPassword2!',
    });
    await vi.waitFor(() => {
      expect(resolveDelayedChangePassword).toBeTypeOf('function');
    });

    // User logs out and signs into session 2 before old changePassword settles
    await ctrlC.logout();
    await ctrlC.login({ email: 'second@robotics.example', password: 'Password1!' });
    await siblingTab.login({ email: 'second@robotics.example', password: 'Password1!' });
    bus.published.length = 0;

    // Stale changePassword now resolves -> MUST NOT clear session 2 or broadcast PASSWORD_CHANGED
    resolveDelayedChangePassword(okResponse({ message: 'Password updated' }));
    await expect(pendingChangePwd).resolves.toEqual({ message: 'Password updated' });

    expect(ctrlC.getState().status).toBe('authenticated');
    expect(ctrlC.getAccessToken()).toBe('session-2-fresh-jwt');
    expect(ctrlC.getState().user?.email).toBe('second@robotics.example');
    expect(siblingTab.getState().status).toBe('authenticated');
    expect(bus.published).toHaveLength(0);

    disconnectC();
    disconnectSibling();
  });

  it('M-1 Full controller matrix: preserves local & sibling sessions with zero broadcasts on HTTP 403, HTTP 429, RequestTimeoutError, RequestAbortedError, and MalformedResponseError during refresh', async () => {
    const bus = createSharedBroadcastBus();
    const sessionA = createSessionDto({ accessToken: 'tok-matrix-a' });
    const sessionB = createSessionDto({ accessToken: 'tok-matrix-b' });

    const siblingTab = createAuthSessionController({
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(okResponse(sessionB)),
      lockManager: createMockLockManager(),
      createBroadcastChannel: bus.createChannel,
      tabId: 'tab-matrix-sibling',
      syncLanguage: vi.fn().mockResolvedValue('en'),
    });
    const disconnectSibling = siblingTab.connect();
    await siblingTab.login({ email: 'member@robotics.example', password: 'Password1!' });

    const refreshFailureScenarios: Array<{
      label: string;
      defaultTimeoutMs?: number;
      refreshResponder: (init?: RequestInit) => Promise<Response>;
      assertError: (err: unknown) => boolean;
    }> = [
      {
        label: 'HTTP 403 CSRF origin rejection',
        refreshResponder: () =>
          Promise.resolve(
            errResponse(
              API_ERROR_CODES.FORBIDDEN,
              'Cross-site request origin is not permitted',
              403,
            ),
          ),
        assertError: (err) => err instanceof HttpApiError && err.status === 403,
      },
      {
        label: 'HTTP 429 rate limit',
        refreshResponder: () =>
          Promise.resolve(
            errResponse(API_ERROR_CODES.RATE_LIMITED, 'Too many requests', 429),
          ),
        assertError: (err) => err instanceof HttpApiError && err.status === 429,
      },
      {
        label: 'RequestTimeoutError',
        defaultTimeoutMs: 20,
        refreshResponder: (init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new DOMException('Aborted on timeout', 'AbortError'));
            });
          }),
        assertError: (err) => err instanceof RequestTimeoutError,
      },
      {
        label: 'MalformedResponseError',
        refreshResponder: () =>
          Promise.resolve(new Response('{invalid-json', { status: 200 })),
        assertError: (err) => err instanceof MalformedResponseError,
      },
    ];

    for (const scenario of refreshFailureScenarios) {
      bus.published.length = 0;
      const fetchScenario = vi.fn<typeof fetch>((input, init) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/login')) {
          return Promise.resolve(okResponse(sessionA));
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return Promise.resolve(errResponse(API_ERROR_CODES.TOKEN_EXPIRED, 'Expired', 401));
        }
        if (url.endsWith('/api/v1/auth/refresh')) {
          return scenario.refreshResponder(init);
        }
        return Promise.resolve(okResponse({ ok: true }));
      });

      const tabA = createAuthSessionController({
        fetchImpl: fetchScenario,
        defaultTimeoutMs: scenario.defaultTimeoutMs,
        lockManager: createMockLockManager(),
        createBroadcastChannel: bus.createChannel,
        tabId: `tab-matrix-${scenario.label}`,
        syncLanguage: vi.fn().mockResolvedValue('en'),
      });
      const disconnectA = tabA.connect();
      await tabA.login({ email: 'member@robotics.example', password: 'Password1!' });

      await expect(tabA.apiClient.get('/api/v1/auth/me')).rejects.toSatisfy(
        scenario.assertError,
      );
      expect(tabA.getState().status).toBe('authenticated');
      expect(tabA.getAccessToken()).toBe('tok-matrix-a');
      expect(siblingTab.getState().status).toBe('authenticated');
      expect(bus.published).toHaveLength(0);

      disconnectA();
    }

    // RequestAbortedError during refresh (real createAuthService + aborted signal -> RequestAbortedError)
    bus.published.length = 0;
    const abortedController = new AbortController();
    abortedController.abort('caller-aborted');
    const tabAbort = createAuthSessionController({
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(okResponse(sessionA)),
      lockManager: createMockLockManager(),
      createBroadcastChannel: bus.createChannel,
      tabId: 'tab-matrix-abort',
      syncLanguage: vi.fn().mockResolvedValue('en'),
    });
    const disconnectAbort = tabAbort.connect();
    await tabAbort.login({ email: 'member@robotics.example', password: 'Password1!' });

    await expect(
      tabAbort.authService.refresh({ signal: abortedController.signal }),
    ).rejects.toBeInstanceOf(RequestAbortedError);
    expect(tabAbort.getState().status).toBe('authenticated');
    expect(tabAbort.getAccessToken()).toBe('tok-matrix-a');
    expect(siblingTab.getState().status).toBe('authenticated');
    expect(bus.published).toHaveLength(0);

    disconnectAbort();
    disconnectSibling();
  });
});
