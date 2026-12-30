import type { AuthSessionResponseDto } from '@robotics-platform/shared';
import {
  AuthSessionError,
  type RefreshAttemptResult,
  type RefreshFailureReason,
} from '../api';
import type { AccessTokenStore } from './token-store';

/**
 * Stable, origin-scoped Web Locks API name used to serialize refresh-token
 * rotation across all browser tabs for this origin.
 */
export const AUTH_REFRESH_LOCK_NAME = 'robotics-platform:auth:refresh:v1';

export interface LockManagerLike {
  request<T>(
    name: string,
    options: { mode: 'exclusive' | 'shared' },
    callback: (lock: unknown) => Promise<T> | T,
  ): Promise<T>;
}

export type RefreshCoordinatorResult =
  | {
      readonly ok: true;
      readonly session: AuthSessionResponseDto;
      readonly accessToken: string;
      readonly epoch: number;
    }
  | {
      readonly ok: false;
      readonly reason: RefreshFailureReason;
      readonly epoch: number;
      readonly error?: unknown;
      readonly alreadyHandledInvalidation?: boolean;
    };

export interface RefreshCoordinatorDeps {
  tokenStore: AccessTokenStore;
  executeRefresh: () => Promise<AuthSessionResponseDto>;
  onRefreshSuccess?: (session: AuthSessionResponseDto, epoch: number) => void;
  /**
   * Invoked atomically ONLY when a refresh fails with confirmed backend session
   * invalidity (`REFRESH_FAILED` from HTTP 401) or fail-closed `LOCK_UNAVAILABLE`
   * AND `tokenStore.getEpoch()` still equals the originating epoch.
   * Never invoked for transient network/5xx errors, lock rejections, or
   * superseded sessions (`SESSION_INVALIDATED`).
   */
  onSessionRejected?: (
    reason: 'REFRESH_FAILED' | 'LOCK_UNAVAILABLE',
    epoch: number,
  ) => void;
  lockManager?: LockManagerLike | null;
  lockName?: string;
}

export interface RefreshCoordinator {
  refresh(expectedEpoch?: number): Promise<RefreshCoordinatorResult>;
  refreshForClient(expectedEpoch?: number): Promise<RefreshAttemptResult>;
}

function resolveLockManager(
  override: LockManagerLike | null | undefined,
): LockManagerLike | null {
  if (override !== undefined) {
    return override;
  }
  if (
    typeof globalThis.navigator !== 'undefined' &&
    globalThis.navigator.locks &&
    typeof globalThis.navigator.locks.request === 'function'
  ) {
    return globalThis.navigator.locks as unknown as LockManagerLike;
  }
  return null;
}

/**
 * Matches the actual backend contract in `AuthController.refresh`:
 * ONLY HTTP 401 (`UnauthorizedError` -> `AuthSessionError` with `status === 401`)
 * confirms that the refresh cookie is missing, expired, revoked, or reused
 * (and causes the backend to clear `rp_refresh_token`).
 *
 * Network failures, timeouts, aborts, HTTP 403/429/5xx, and malformed responses
 * do NOT prove the refresh cookie is invalid and are classified as transient.
 */
function isConfirmedBackendSessionRejection(error: unknown): error is AuthSessionError {
  return error instanceof AuthSessionError && error.status === 401;
}

/**
 * Coordinates single-use, zero-grace refresh-token rotation both within a tab
 * (shared single-flight Promise) and across browser tabs (exclusive Web Lock).
 *
 * Security invariants:
 * - Never allows two concurrent `/api/v1/auth/refresh` requests to consume the
 *   same HttpOnly `rp_refresh_token` cookie.
 * - Never shares access tokens across tabs: each tab acquires the exclusive
 *   cross-tab lock and performs its own refresh using the browser's latest
 *   rotated HttpOnly cookie.
 * - Fails CLOSED when `navigator.locks` is unavailable rather than falling back
 *   to race-prone localStorage leases or uncoordinated BroadcastChannel relays.
 * - Classifies confirmed backend 401 session rejections separately from
 *   transient transport/5xx errors and Web Lock rejections so temporary outages
 *   never trigger false global cross-tab logout.
 * - Tracks `tokenStore.getEpoch()` before lock entry, inside the lock, and
 *   after network settlement so an old refresh can NEVER overwrite or
 *   invalidate a newer login session or corrupt explicit logout state.
 */
export function createRefreshCoordinator(
  deps: RefreshCoordinatorDeps,
): RefreshCoordinator {
  const lockName = deps.lockName ?? AUTH_REFRESH_LOCK_NAME;
  let inFlight: {
    epoch: number;
    promise: Promise<RefreshCoordinatorResult>;
  } | null = null;

  const handleConfirmedRejection = (
    reason: 'REFRESH_FAILED' | 'LOCK_UNAVAILABLE',
    capturedEpoch: number,
  ): boolean => {
    if (deps.tokenStore.getEpoch() !== capturedEpoch) {
      return false;
    }

    if (deps.onSessionRejected) {
      deps.onSessionRejected(reason, capturedEpoch);
      return true;
    }

    deps.tokenStore.invalidate();
    return true;
  };

  const runCoordinatedRefresh = async (
    capturedEpoch: number,
  ): Promise<RefreshCoordinatorResult> => {
    if (deps.tokenStore.getEpoch() !== capturedEpoch) {
      return {
        ok: false,
        reason: 'SESSION_INVALIDATED',
        epoch: capturedEpoch,
      };
    }

    const lockManager = resolveLockManager(deps.lockManager);

    if (!lockManager || typeof lockManager.request !== 'function') {
      // Fail closed: without exclusive cross-tab coordination, concurrent tabs
      // could trigger backend refresh-token reuse detection and revoke all sessions.
      const handled = handleConfirmedRejection('LOCK_UNAVAILABLE', capturedEpoch);
      const lockError = new AuthSessionError({
        reason: 'LOCK_UNAVAILABLE',
        code: 'TOKEN_EXPIRED',
        status: 401,
        message:
          'Cross-tab session refresh coordination is unavailable. Please sign in again.',
      });
      return {
        ok: false,
        reason: handled ? 'LOCK_UNAVAILABLE' : 'SESSION_INVALIDATED',
        epoch: capturedEpoch,
        error: lockError,
        alreadyHandledInvalidation: handled,
      };
    }

    try {
      return await lockManager.request(
        lockName,
        { mode: 'exclusive' },
        async (): Promise<RefreshCoordinatorResult> => {
          if (deps.tokenStore.getEpoch() !== capturedEpoch) {
            return {
              ok: false,
              reason: 'SESSION_INVALIDATED',
              epoch: capturedEpoch,
            };
          }

          let session: AuthSessionResponseDto;
          try {
            session = await deps.executeRefresh();
          } catch (error) {
            // If logout or a newer login occurred while the refresh was in flight,
            // treat this stale failure as superseded and never touch the new session.
            if (deps.tokenStore.getEpoch() !== capturedEpoch) {
              return {
                ok: false,
                reason: 'SESSION_INVALIDATED',
                epoch: capturedEpoch,
                error,
              };
            }

            if (isConfirmedBackendSessionRejection(error)) {
              const handled = handleConfirmedRejection('REFRESH_FAILED', capturedEpoch);
              return {
                ok: false,
                reason: handled ? 'REFRESH_FAILED' : 'SESSION_INVALIDATED',
                epoch: capturedEpoch,
                error,
                alreadyHandledInvalidation: handled,
              };
            }

            // Transient transport, timeout, abort, 429, or 5xx error:
            // Do NOT invalidate a potentially valid refresh cookie or broadcast logout.
            return {
              ok: false,
              reason: 'TRANSIENT_ERROR',
              epoch: capturedEpoch,
              error,
            };
          }

          // Re-check epoch AFTER awaiting the network call so a logout or
          // new login during flight discards the stale response.
          if (deps.tokenStore.getEpoch() !== capturedEpoch) {
            return {
              ok: false,
              reason: 'SESSION_INVALIDATED',
              epoch: capturedEpoch,
            };
          }

          const stored = deps.tokenStore.setToken(session.token, capturedEpoch);
          if (!stored) {
            return {
              ok: false,
              reason: 'SESSION_INVALIDATED',
              epoch: capturedEpoch,
            };
          }

          deps.onRefreshSuccess?.(session, capturedEpoch);

          return {
            ok: true,
            session,
            accessToken: session.token.accessToken,
            epoch: capturedEpoch,
          };
        },
      );
    } catch (error) {
      // Web Locks API rejection (e.g., SecurityError / AbortError):
      // Never execute refresh outside the lock and never broadcast global logout.
      if (deps.tokenStore.getEpoch() !== capturedEpoch) {
        return {
          ok: false,
          reason: 'SESSION_INVALIDATED',
          epoch: capturedEpoch,
          error,
        };
      }

      const lockFailedError = new AuthSessionError({
        reason: 'LOCK_FAILED',
        code: 'TOKEN_EXPIRED',
        status: 401,
        message:
          'Failed to acquire cross-tab session refresh lock. Please try again.',
        cause: error,
      });

      return {
        ok: false,
        reason: 'LOCK_FAILED',
        epoch: capturedEpoch,
        error: lockFailedError,
      };
    }
  };

  const refresh = (expectedEpoch?: number): Promise<RefreshCoordinatorResult> => {
    const currentEpoch = deps.tokenStore.getEpoch();

    if (expectedEpoch !== undefined && expectedEpoch !== currentEpoch) {
      return Promise.resolve({
        ok: false,
        reason: 'SESSION_INVALIDATED',
        epoch: expectedEpoch,
      });
    }

    if (inFlight && inFlight.epoch === currentEpoch) {
      return inFlight.promise;
    }

    const promise = runCoordinatedRefresh(currentEpoch).finally(() => {
      if (inFlight && inFlight.promise === promise) {
        inFlight = null;
      }
    });

    inFlight = { epoch: currentEpoch, promise };
    return promise;
  };

  return {
    refresh,
    async refreshForClient(expectedEpoch?: number): Promise<RefreshAttemptResult> {
      const result = await refresh(expectedEpoch);
      if (result.ok) {
        return {
          ok: true,
          accessToken: result.accessToken,
        };
      }
      return {
        ok: false,
        reason: result.reason,
        error: result.error,
        alreadyHandledInvalidation: result.alreadyHandledInvalidation,
      };
    },
  };
}
