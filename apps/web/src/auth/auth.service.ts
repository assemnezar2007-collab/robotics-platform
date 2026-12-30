import {
  authMessageResponseSchema,
  authSessionResponseSchema,
  authUserMeSchema,
  publicUserSchema,
  type AuthMessageResponseDto,
  type AuthSessionResponseDto,
  type AuthUserMeDto,
  type ChangePasswordRequestDto,
  type ForgotPasswordRequestDto,
  type LoginRequestDto,
  type RegisterRequestDto,
  type ResendVerificationRequestDto,
  type ResetPasswordRequestDto,
  type VerifyEmailRequestDto,
} from '@robotics-platform/shared';
import { z } from 'zod';
import {
  MalformedResponseError,
  RequestAbortedError,
  type ApiClient,
  type RegisterResponseDto,
} from '../api';

export const AUTH_ENDPOINTS = {
  register: '/api/v1/auth/register',
  login: '/api/v1/auth/login',
  refresh: '/api/v1/auth/refresh',
  logout: '/api/v1/auth/logout',
  logoutAll: '/api/v1/auth/logout-all',
  me: '/api/v1/auth/me',
  verifyEmail: '/api/v1/auth/verify-email',
  resendVerification: '/api/v1/auth/resend-verification',
  forgotPassword: '/api/v1/auth/forgot-password',
  resetPassword: '/api/v1/auth/reset-password',
  changePassword: '/api/v1/users/me/password',
} as const;

const registerResponseSchema = z
  .object({
    user: publicUserSchema,
    emailDispatched: z.boolean(),
    message: z.string().min(1),
  })
  .strict();

function parseContract<T>(
  schema: z.ZodType<T>,
  payload: unknown,
  contextLabel: string,
): T {
  const result = schema.safeParse(payload);
  if (!result.success) {
    throw new MalformedResponseError(
      200,
      `Unexpected response shape for ${contextLabel}.`,
      undefined,
      result.error,
    );
  }
  return result.data;
}

/**
 * Allows an individual caller to stop awaiting a shared in-flight Promise when
 * its own AbortSignal aborts without cancelling the shared underlying network
 * operation (which other callers, such as React 19 StrictMode's second mount,
 * may still need). Cleans up its abort listener upon settlement.
 */
function raceWithCallerSignal<T>(
  sharedPromise: Promise<T>,
  signal: AbortSignal | undefined,
): Promise<T> {
  if (!signal) {
    return sharedPromise;
  }

  if (signal.aborted) {
    return Promise.reject(
      new RequestAbortedError('Request was cancelled before awaiting.', signal.reason),
    );
  }

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new RequestAbortedError('Request was cancelled.', signal.reason));
    };

    signal.addEventListener('abort', onAbort, { once: true });

    sharedPromise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

export interface AuthService {
  register(
    dto: RegisterRequestDto,
    options?: { signal?: AbortSignal },
  ): Promise<RegisterResponseDto>;
  login(
    dto: LoginRequestDto,
    options?: { signal?: AbortSignal },
  ): Promise<AuthSessionResponseDto>;
  refresh(options?: { signal?: AbortSignal }): Promise<AuthSessionResponseDto>;
  logout(options?: {
    accessToken?: string;
    signal?: AbortSignal;
  }): Promise<AuthMessageResponseDto>;
  logoutAll(options?: {
    accessToken?: string;
    signal?: AbortSignal;
  }): Promise<AuthMessageResponseDto>;
  getMe(options?: { signal?: AbortSignal }): Promise<AuthUserMeDto>;
  verifyEmail(
    dto: VerifyEmailRequestDto,
    options?: { signal?: AbortSignal },
  ): Promise<AuthMessageResponseDto>;
  resendVerification(
    dto: ResendVerificationRequestDto,
    options?: { signal?: AbortSignal },
  ): Promise<AuthMessageResponseDto>;
  forgotPassword(
    dto: ForgotPasswordRequestDto,
    options?: { signal?: AbortSignal },
  ): Promise<AuthMessageResponseDto>;
  resetPassword(
    dto: ResetPasswordRequestDto,
    options?: { signal?: AbortSignal },
  ): Promise<AuthMessageResponseDto>;
  changePassword(
    dto: ChangePasswordRequestDto,
    options?: { signal?: AbortSignal },
  ): Promise<AuthMessageResponseDto>;
}

/**
 * Typed authentication service mapped strictly 1-to-1 against the verified
 * backend IAM endpoints (`apps/api/src/modules/auth/auth.routes.ts` and
 * `apps/api/src/modules/users/users.routes.ts`).
 */
export function createAuthService(apiClient: ApiClient): AuthService {
  /**
   * Single-flight map keyed by trimmed verification token solely while the
   * request is actively in flight (always deleted on settlement in `.finally()`).
   *
   * Single-use token design note:
   * Individual caller AbortSignals are decoupled from the shared underlying
   * `POST /api/v1/auth/verify-email` fetch so React 19 StrictMode Mount 1's
   * cleanup abort cannot abort Mount 2's verification or leave the backend's
   * single-use token consumed with an aborted client response. Even if all
   * subscribers abort mid-flight, the single in-flight request is intentionally
   * allowed to settle cleanly and be purged from memory rather than cancelling
   * a non-idempotent single-use token exchange mid-flight.
   */
  const inFlightVerifications = new Map<string, Promise<AuthMessageResponseDto>>();

  return {
    async register(dto, options) {
      const data = await apiClient.post<unknown, RegisterRequestDto>(
        AUTH_ENDPOINTS.register,
        dto,
        {
          auth: false,
          credentials: 'same-origin',
          skipAuthRefresh: true,
          signal: options?.signal,
        },
      );
      return parseContract(registerResponseSchema, data, 'POST /api/v1/auth/register');
    },

    async login(dto, options) {
      const data = await apiClient.post<unknown, LoginRequestDto>(
        AUTH_ENDPOINTS.login,
        dto,
        {
          auth: false,
          credentials: 'include',
          skipAuthRefresh: true,
          signal: options?.signal,
        },
      );
      return parseContract(authSessionResponseSchema, data, 'POST /api/v1/auth/login');
    },

    async refresh(options) {
      const data = await apiClient.post<unknown>(
        AUTH_ENDPOINTS.refresh,
        undefined,
        {
          auth: false,
          credentials: 'include',
          skipAuthRefresh: true,
          signal: options?.signal,
        },
      );
      return parseContract(authSessionResponseSchema, data, 'POST /api/v1/auth/refresh');
    },

    async logout(options) {
      const headers = options?.accessToken
        ? { Authorization: `Bearer ${options.accessToken}` }
        : undefined;
      const data = await apiClient.post<unknown>(
        AUTH_ENDPOINTS.logout,
        undefined,
        {
          auth: true,
          credentials: 'include',
          skipAuthRefresh: true,
          headers,
          signal: options?.signal,
        },
      );
      return parseContract(authMessageResponseSchema, data, 'POST /api/v1/auth/logout');
    },

    async logoutAll(options) {
      const headers = options?.accessToken
        ? { Authorization: `Bearer ${options.accessToken}` }
        : undefined;
      const data = await apiClient.post<unknown>(
        AUTH_ENDPOINTS.logoutAll,
        undefined,
        {
          auth: true,
          credentials: 'include',
          skipAuthRefresh: true,
          headers,
          signal: options?.signal,
        },
      );
      return parseContract(authMessageResponseSchema, data, 'POST /api/v1/auth/logout-all');
    },

    async getMe(options) {
      const data = await apiClient.get<unknown>(AUTH_ENDPOINTS.me, {
        auth: true,
        credentials: 'same-origin',
        signal: options?.signal,
      });
      return parseContract(authUserMeSchema, data, 'GET /api/v1/auth/me');
    },

    verifyEmail(dto, options) {
      if (options?.signal?.aborted) {
        return Promise.reject(
          new RequestAbortedError(
            'Request was cancelled before dispatch.',
            options.signal.reason,
          ),
        );
      }

      const tokenKey = dto.token.trim();
      let sharedPromise = inFlightVerifications.get(tokenKey);

      if (!sharedPromise) {
        const created = (async () => {
          const data = await apiClient.post<unknown, VerifyEmailRequestDto>(
            AUTH_ENDPOINTS.verifyEmail,
            { token: tokenKey },
            {
              auth: false,
              credentials: 'same-origin',
              skipAuthRefresh: true,
            },
          );
          return parseContract(
            authMessageResponseSchema,
            data,
            'POST /api/v1/auth/verify-email',
          );
        })().finally(() => {
          if (inFlightVerifications.get(tokenKey) === created) {
            inFlightVerifications.delete(tokenKey);
          }
        });

        // Prevent unhandled rejection if all subscribers abort before a failed
        // shared verification settles.
        created.catch(() => undefined);

        inFlightVerifications.set(tokenKey, created);
        sharedPromise = created;
      }

      return raceWithCallerSignal(sharedPromise, options?.signal);
    },

    async resendVerification(dto, options) {
      const data = await apiClient.post<unknown, ResendVerificationRequestDto>(
        AUTH_ENDPOINTS.resendVerification,
        dto,
        {
          auth: false,
          credentials: 'same-origin',
          skipAuthRefresh: true,
          signal: options?.signal,
        },
      );
      return parseContract(
        authMessageResponseSchema,
        data,
        'POST /api/v1/auth/resend-verification',
      );
    },

    async forgotPassword(dto, options) {
      const data = await apiClient.post<unknown, ForgotPasswordRequestDto>(
        AUTH_ENDPOINTS.forgotPassword,
        dto,
        {
          auth: false,
          credentials: 'same-origin',
          skipAuthRefresh: true,
          signal: options?.signal,
        },
      );
      return parseContract(
        authMessageResponseSchema,
        data,
        'POST /api/v1/auth/forgot-password',
      );
    },

    async resetPassword(dto, options) {
      const data = await apiClient.post<unknown, ResetPasswordRequestDto>(
        AUTH_ENDPOINTS.resetPassword,
        dto,
        {
          auth: false,
          credentials: 'include',
          skipAuthRefresh: true,
          signal: options?.signal,
        },
      );
      return parseContract(
        authMessageResponseSchema,
        data,
        'POST /api/v1/auth/reset-password',
      );
    },

    async changePassword(dto, options) {
      const data = await apiClient.patch<unknown, ChangePasswordRequestDto>(
        AUTH_ENDPOINTS.changePassword,
        dto,
        {
          auth: true,
          credentials: 'include',
          skipAuthRefresh: true,
          signal: options?.signal,
        },
      );
      return parseContract(
        authMessageResponseSchema,
        data,
        'PATCH /api/v1/users/me/password',
      );
    },
  };
}
