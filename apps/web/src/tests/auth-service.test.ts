import { describe, expect, it, vi } from 'vitest';
import {
  API_ERROR_CODES,
  type AuthSessionResponseDto,
  type AuthUserMeDto,
  type PublicUserDto,
} from '@robotics-platform/shared';
import {
  AuthSessionError,
  EXCLUDED_AUTH_REFRESH_PATHS,
  HttpApiError,
  createApiClient,
} from '../api';
import { AUTH_ENDPOINTS, createAuthService } from '../auth';

const SAMPLE_PUBLIC_USER: PublicUserDto = {
  id: '507f1f77bcf86cd799439011',
  email: 'student@robotics.example',
  firstName: 'Nadia',
  lastName: 'Hassan',
  roles: ['student', 'customer'],
  preferredLanguage: 'ar',
  status: 'active',
  isEmailVerified: true,
  lastLoginAt: '2026-12-14T00:00:00.000Z',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z',
};

const SAMPLE_SESSION: AuthSessionResponseDto = {
  user: SAMPLE_PUBLIC_USER,
  permissions: ['users:read:own', 'users:update:own'],
  token: {
    accessToken: 'jwt-access-token-123',
    tokenType: 'Bearer',
    expiresIn: 900,
  },
};

const SAMPLE_ME: AuthUserMeDto = {
  ...SAMPLE_PUBLIC_USER,
  permissions: ['users:read:own', 'users:update:own'],
  addresses: [],
};

function okEnvelope(data: unknown, status = 200): Response {
  return new Response(
    JSON.stringify({
      success: true,
      data,
      meta: { requestId: 'req-auth-svc' },
    }),
    {
      status,
      headers: { 'Content-Type': 'application/json' },
    },
  );
}

function errorEnvelope(code: string, message: string, status: number): Response {
  return new Response(
    JSON.stringify({
      success: false,
      error: { code, message },
      meta: { requestId: 'req-auth-err' },
    }),
    {
      status,
      headers: { 'Content-Type': 'application/json' },
    },
  );
}

describe('Typed authentication service layer (exact backend IAM contracts)', () => {
  it('calls every backend IAM endpoint with the exact HTTP method, path, payload, credentials, and parses responses', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      // 1. register (SMTP failure tolerated with emailDispatched: false)
      .mockResolvedValueOnce(
        okEnvelope(
          {
            user: { ...SAMPLE_PUBLIC_USER, status: 'pending_verification', isEmailVerified: false },
            emailDispatched: false,
            message: 'Account created, verification email pending resend.',
          },
          201,
        ),
      )
      // 2. login
      .mockResolvedValueOnce(okEnvelope(SAMPLE_SESSION))
      // 3. refresh
      .mockResolvedValueOnce(okEnvelope(SAMPLE_SESSION))
      // 4. me
      .mockResolvedValueOnce(okEnvelope(SAMPLE_ME))
      // 5. logout
      .mockResolvedValueOnce(okEnvelope({ message: 'Logged out' }))
      // 6. logout-all
      .mockResolvedValueOnce(okEnvelope({ message: 'All sessions revoked' }))
      // 7. resend-verification
      .mockResolvedValueOnce(okEnvelope({ message: 'Verification email sent if eligible' }))
      // 8. forgot-password
      .mockResolvedValueOnce(okEnvelope({ message: 'Reset email sent if eligible' }))
      // 9. reset-password
      .mockResolvedValueOnce(okEnvelope({ message: 'Password reset complete' }))
      // 10. change-password (PATCH /api/v1/users/me/password)
      .mockResolvedValueOnce(okEnvelope({ message: 'Password updated' }));

    const apiClient = createApiClient({
      fetchImpl: fetchMock,
      getAccessToken: () => 'active-bearer-token',
    });
    const authService = createAuthService(apiClient);

    const registerRes = await authService.register({
      email: 'student@robotics.example',
      password: 'Password1!',
      firstName: 'Nadia',
      lastName: 'Hassan',
      preferredLanguage: 'ar',
    });
    expect(registerRes.emailDispatched).toBe(false);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(AUTH_ENDPOINTS.register);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('Authorization')).toBeNull();

    const loginRes = await authService.login({
      email: 'student@robotics.example',
      password: 'Password1!',
    });
    expect(loginRes.token.accessToken).toBe('jwt-access-token-123');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/v1/auth/login');
    expect(fetchMock.mock.calls[1]?.[1]?.credentials).toBe('include');

    const refreshRes = await authService.refresh();
    expect(refreshRes.permissions).toEqual(['users:read:own', 'users:update:own']);
    expect(fetchMock.mock.calls[2]?.[0]).toBe('/api/v1/auth/refresh');
    expect(fetchMock.mock.calls[2]?.[1]?.method).toBe('POST');
    expect(fetchMock.mock.calls[2]?.[1]?.credentials).toBe('include');

    const meRes = await authService.getMe();
    expect(meRes.id).toBe(SAMPLE_ME.id);
    expect(fetchMock.mock.calls[3]?.[0]).toBe('/api/v1/auth/me');
    expect(fetchMock.mock.calls[3]?.[1]?.method).toBe('GET');
    expect(new Headers(fetchMock.mock.calls[3]?.[1]?.headers).get('Authorization')).toBe(
      'Bearer active-bearer-token',
    );

    await authService.logout();
    expect(fetchMock.mock.calls[4]?.[0]).toBe('/api/v1/auth/logout');
    expect(fetchMock.mock.calls[4]?.[1]?.method).toBe('POST');
    expect(fetchMock.mock.calls[4]?.[1]?.credentials).toBe('include');

    await authService.logoutAll();
    expect(fetchMock.mock.calls[5]?.[0]).toBe('/api/v1/auth/logout-all');
    expect(fetchMock.mock.calls[5]?.[1]?.method).toBe('POST');
    expect(fetchMock.mock.calls[5]?.[1]?.credentials).toBe('include');

    await authService.resendVerification({ email: 'student@robotics.example' });
    expect(fetchMock.mock.calls[6]?.[0]).toBe('/api/v1/auth/resend-verification');
    expect(fetchMock.mock.calls[6]?.[1]?.method).toBe('POST');

    await authService.forgotPassword({ email: 'student@robotics.example' });
    expect(fetchMock.mock.calls[7]?.[0]).toBe('/api/v1/auth/forgot-password');
    expect(fetchMock.mock.calls[7]?.[1]?.method).toBe('POST');

    await authService.resetPassword({
      token: 'valid-opaque-reset-token-123456',
      newPassword: 'NewPassword2!',
    });
    expect(fetchMock.mock.calls[8]?.[0]).toBe('/api/v1/auth/reset-password');
    expect(fetchMock.mock.calls[8]?.[1]?.method).toBe('POST');
    expect(fetchMock.mock.calls[8]?.[1]?.credentials).toBe('include');

    await authService.changePassword({
      currentPassword: 'Password1!',
      newPassword: 'NewPassword2!',
    });
    expect(fetchMock.mock.calls[9]?.[0]).toBe('/api/v1/users/me/password');
    expect(fetchMock.mock.calls[9]?.[1]?.method).toBe('PATCH');
    expect(fetchMock.mock.calls[9]?.[1]?.credentials).toBe('include');
    expect(new Headers(fetchMock.mock.calls[9]?.[1]?.headers).get('Authorization')).toBe(
      'Bearer active-bearer-token',
    );
  });

  it('deduplicates concurrent verifyEmail calls for the same single-use token (React StrictMode protection)', async () => {
    let resolveVerify!: (res: Response) => void;
    const fetchMock = vi.fn<typeof fetch>(
      () =>
        new Promise<Response>((resolve) => {
          resolveVerify = resolve;
        }),
    );

    const apiClient = createApiClient({ fetchImpl: fetchMock });
    const authService = createAuthService(apiClient);

    const p1 = authService.verifyEmail({ token: 'single-use-verify-token-9999' });
    const p2 = authService.verifyEmail({ token: 'single-use-verify-token-9999' });

    expect(p1).toBe(p2);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveVerify(okEnvelope({ message: 'Email verified' }));
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.message).toBe('Email verified');
    expect(r2.message).toBe('Email verified');
  });

  it('decouples verifyEmail single-flight from individual AbortSignals (StrictMode cleanup) and cleans up map after failures', async () => {
    let resolveVerify!: (res: Response) => void;
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveVerify = resolve;
          }),
      )
      .mockResolvedValueOnce(
        errorEnvelope(API_ERROR_CODES.BAD_REQUEST, 'Token expired', 400),
      )
      .mockResolvedValueOnce(okEnvelope({ message: 'Verified on retry' }));

    const apiClient = createApiClient({ fetchImpl: fetchMock });
    const authService = createAuthService(apiClient);

    // StrictMode Mount 1 starts verification with ac1, then unmounts (ac1.abort())
    // before Mount 2 subscribes with ac2.
    const ac1 = new AbortController();
    const ac2 = new AbortController();

    const mount1Promise = authService.verifyEmail(
      { token: 'strict-mode-token-123456' },
      { signal: ac1.signal },
    );
    ac1.abort('strict-mode-cleanup');
    await expect(mount1Promise).rejects.toSatisfy(
      (err: unknown) => err instanceof Error && err.name === 'RequestAbortedError',
    );

    // Mount 2 subscribes to the still-in-flight shared verification
    const mount2Promise = authService.verifyEmail(
      { token: 'strict-mode-token-123456' },
      { signal: ac2.signal },
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveVerify(okEnvelope({ message: 'Email verified safely' }));
    await expect(mount2Promise).resolves.toEqual({ message: 'Email verified safely' });

    // Failure does not poison the deduplication map: a subsequent call can run cleanly
    await expect(
      authService.verifyEmail({ token: 'retryable-token-654321' }),
    ).rejects.toBeInstanceOf(HttpApiError);

    await expect(
      authService.verifyEmail({ token: 'retryable-token-654321' }),
    ).resolves.toEqual({ message: 'Verified on retry' });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Pre-aborted caller rejects immediately without starting a fetch
    const preAborted = new AbortController();
    preAborted.abort();
    await expect(
      authService.verifyEmail(
        { token: 'never-sent-token-111111' },
        { signal: preAborted.signal },
      ),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof Error && err.name === 'RequestAbortedError',
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('handles all verifyEmail subscribers aborting before shared rejection without unhandled rejections, cleans listeners and map, and allows retry', async () => {
    let rejectSharedVerify!: (err: unknown) => void;
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(
        () =>
          new Promise<Response>((_resolve, reject) => {
            rejectSharedVerify = reject;
          }),
      )
      .mockResolvedValueOnce(okEnvelope({ message: 'Verified on subsequent attempt' }));

    const apiClient = createApiClient({ fetchImpl: fetchMock });
    const authService = createAuthService(apiClient);

    const unhandledRejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    try {
      const ac1 = new AbortController();
      const ac2 = new AbortController();
      const removeSpy1 = vi.spyOn(ac1.signal, 'removeEventListener');
      const removeSpy2 = vi.spyOn(ac2.signal, 'removeEventListener');

      const p1 = authService.verifyEmail(
        { token: 'all-abort-token-123456' },
        { signal: ac1.signal },
      );
      const p2 = authService.verifyEmail(
        { token: 'all-abort-token-123456' },
        { signal: ac2.signal },
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Both subscribers abort while the underlying shared request is still pending
      ac1.abort('mount-1-unmounted');
      ac2.abort('mount-2-unmounted');

      await expect(p1).rejects.toSatisfy(
        (err: unknown) => err instanceof Error && err.name === 'RequestAbortedError',
      );
      await expect(p2).rejects.toSatisfy(
        (err: unknown) => err instanceof Error && err.name === 'RequestAbortedError',
      );

      // Underlying shared request now rejects after all subscribers have already left
      rejectSharedVerify(new TypeError('Network dropped'));
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(unhandledRejections).toHaveLength(0);
      expect(removeSpy1).toHaveBeenCalledWith('abort', expect.any(Function));
      expect(removeSpy2).toHaveBeenCalledWith('abort', expect.any(Function));

      // In-flight map entry was cleaned up so a subsequent attempt starts a fresh request and succeeds
      const retryAc = new AbortController();
      const retryRemoveSpy = vi.spyOn(retryAc.signal, 'removeEventListener');
      const retryResult = await authService.verifyEmail(
        { token: 'all-abort-token-123456' },
        { signal: retryAc.signal },
      );
      expect(retryResult).toEqual({ message: 'Verified on subsequent attempt' });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(retryRemoveSpy).toHaveBeenCalledWith('abort', expect.any(Function));
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('never triggers automatic 401 refresh retries on excluded auth endpoints and preserves duplicate-resource errors', async () => {
    const refreshMock = vi.fn();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        errorEnvelope(API_ERROR_CODES.UNAUTHORIZED, 'Invalid credentials', 401),
      )
      .mockResolvedValueOnce(
        errorEnvelope(API_ERROR_CODES.UNAUTHORIZED, 'Refresh revoked', 401),
      )
      .mockResolvedValueOnce(
        errorEnvelope(API_ERROR_CODES.TOKEN_EXPIRED, 'Expired', 401),
      )
      .mockResolvedValueOnce(
        errorEnvelope(API_ERROR_CODES.DUPLICATE_RESOURCE, 'Email already registered', 409),
      );

    const apiClient = createApiClient({
      fetchImpl: fetchMock,
      getAccessToken: () => 'expired-token',
      refreshAccessToken: refreshMock,
    });
    const authService = createAuthService(apiClient);

    expect(EXCLUDED_AUTH_REFRESH_PATHS.has('/api/v1/auth/login')).toBe(true);
    expect(EXCLUDED_AUTH_REFRESH_PATHS.has('/api/v1/auth/refresh')).toBe(true);
    expect(EXCLUDED_AUTH_REFRESH_PATHS.has('/api/v1/auth/logout')).toBe(true);
    expect(EXCLUDED_AUTH_REFRESH_PATHS.has('/api/v1/users/me/password')).toBe(true);

    await expect(
      authService.login({ email: 'a@b.com', password: 'wrong' }),
    ).rejects.toBeInstanceOf(AuthSessionError);
    await expect(authService.refresh()).rejects.toBeInstanceOf(AuthSessionError);
    await expect(
      authService.changePassword({
        currentPassword: 'Password1!',
        newPassword: 'Password2!',
      }),
    ).rejects.toBeInstanceOf(AuthSessionError);
    await expect(
      authService.register({
        email: 'a@b.com',
        password: 'Password1!',
        firstName: 'A',
        lastName: 'B',
        preferredLanguage: 'ar',
      }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof HttpApiError &&
        err.status === 409 &&
        err.code === API_ERROR_CODES.DUPLICATE_RESOURCE,
    );

    expect(refreshMock).not.toHaveBeenCalled();
  });
});
