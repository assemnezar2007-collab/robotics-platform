import type { QueryClient } from '@tanstack/react-query';
import type {
  AuthMessageResponseDto,
  AuthSessionResponseDto,
  AuthUserMeDto,
  ChangePasswordRequestDto,
  ForgotPasswordRequestDto,
  LoginRequestDto,
  Permission,
  PublicUserDto,
  RegisterRequestDto,
  ResendVerificationRequestDto,
  ResetPasswordRequestDto,
  SavedAddressDto,
  VerifyEmailRequestDto,
} from '@robotics-platform/shared';
import {
  QUERY_KEYS,
  clearAuthenticatedQueryCache,
  createApiClient,
  createAppQueryClient,
  type ApiClient,
  type AuthSessionErrorReason,
  type RegisterResponseDto,
} from '../api';
import { syncUserPreferredLanguage } from '../i18n';
import {
  createAuthService,
  type AuthService,
} from './auth.service';
import {
  createAuthBroadcastChannel,
  type AuthBroadcastChannel,
  type AuthBroadcastMessage,
  type BroadcastChannelFactory,
} from './broadcast';
import {
  createRefreshCoordinator,
  type LockManagerLike,
  type RefreshCoordinator,
  type RefreshCoordinatorResult,
} from './refresh-coordinator';
import {
  createAccessTokenStore,
  type AccessTokenStore,
} from './token-store';

export type AuthStatus =
  | 'idle'
  | 'initializing'
  | 'authenticated'
  | 'unauthenticated'
  | 'session_expired';

/**
 * Frontend authenticated user model.
 * `permissions` is ALWAYS populated directly from the authoritative backend
 * response (`session.permissions` or `me.permissions`), never derived on the client.
 */
export type AuthenticatedUser = PublicUserDto & {
  readonly permissions: readonly Permission[];
  readonly addresses?: readonly SavedAddressDto[];
};

export interface AuthSessionState {
  readonly status: AuthStatus;
  readonly user: AuthenticatedUser | null;
  readonly permissions: readonly Permission[];
  readonly isAuthenticated: boolean;
  readonly isLoading: boolean;
  readonly sessionExpiredReason: AuthSessionErrorReason | null;
}

export interface AuthSessionControllerConfig {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  defaultTimeoutMs?: number;
  queryClient?: QueryClient;
  lockManager?: LockManagerLike | null;
  lockName?: string;
  broadcastChannelName?: string;
  createBroadcastChannel?: BroadcastChannelFactory;
  tabId?: string;
  now?: () => number;
  syncLanguage?: (language: PublicUserDto['preferredLanguage']) => Promise<unknown>;
}

export interface AuthSessionController {
  readonly apiClient: ApiClient;
  readonly authService: AuthService;
  readonly queryClient: QueryClient;
  readonly refreshCoordinator: RefreshCoordinator;
  readonly tokenStore: AccessTokenStore;
  getState(): AuthSessionState;
  getAccessToken(): string | null;
  subscribe(listener: () => void): () => void;
  connect(): () => void;
  initializeSession(): Promise<AuthSessionState>;
  login(dto: LoginRequestDto): Promise<AuthSessionResponseDto>;
  register(dto: RegisterRequestDto): Promise<RegisterResponseDto>;
  refreshSession(): Promise<RefreshCoordinatorResult>;
  refreshCurrentUser(options?: { signal?: AbortSignal }): Promise<AuthUserMeDto | null>;
  verifyEmail(
    dto: VerifyEmailRequestDto,
    options?: { signal?: AbortSignal },
  ): Promise<AuthMessageResponseDto>;
  resendVerification(dto: ResendVerificationRequestDto): Promise<AuthMessageResponseDto>;
  forgotPassword(dto: ForgotPasswordRequestDto): Promise<AuthMessageResponseDto>;
  resetPassword(dto: ResetPasswordRequestDto): Promise<AuthMessageResponseDto>;
  changePassword(dto: ChangePasswordRequestDto): Promise<AuthMessageResponseDto>;
  logout(options?: { allDevices?: boolean }): Promise<void>;
  invalidateSession(
    reason?: AuthSessionErrorReason,
    options?: { broadcast?: boolean; markExpired?: boolean },
  ): void;
  hasPermission(permission: Permission): boolean;
  hasAnyPermission(permissions: readonly Permission[]): boolean;
  hasAllPermissions(permissions: readonly Permission[]): boolean;
  dispose(): void;
}

const EMPTY_PERMISSIONS: readonly Permission[] = Object.freeze([]);

function buildAuthenticatedUser(
  user: PublicUserDto,
  permissions: readonly Permission[],
  addresses?: readonly SavedAddressDto[],
): AuthenticatedUser {
  const frozenPermissions = Object.freeze([...permissions]);
  return Object.freeze({
    ...user,
    permissions: frozenPermissions,
    ...(addresses !== undefined ? { addresses: Object.freeze([...addresses]) } : {}),
  });
}

function createState(params: {
  status: AuthStatus;
  user: AuthenticatedUser | null;
  sessionExpiredReason: AuthSessionErrorReason | null;
}): AuthSessionState {
  const permissions = params.user?.permissions ?? EMPTY_PERMISSIONS;
  return Object.freeze({
    status: params.status,
    user: params.user,
    permissions,
    isAuthenticated: params.status === 'authenticated' && params.user !== null,
    isLoading: params.status === 'idle' || params.status === 'initializing',
    sessionExpiredReason: params.sessionExpiredReason,
  });
}

export function createAuthSessionController(
  config: AuthSessionControllerConfig = {},
): AuthSessionController {
  const now = config.now ?? (() => Date.now());
  const tokenStore = createAccessTokenStore(now);
  const queryClient = config.queryClient ?? createAppQueryClient();
  const syncLanguage =
    config.syncLanguage ??
    ((lang) => syncUserPreferredLanguage(lang));

  const listeners = new Set<() => void>();
  let state: AuthSessionState = createState({
    status: 'idle',
    user: null,
    sessionExpiredReason: null,
  });
  let sessionEstablishedAtMs: number | null = null;
  let initInFlight: Promise<AuthSessionState> | null = null;
  let activeBroadcast: AuthBroadcastChannel | null = null;
  let broadcastUnsubscribe: (() => void) | null = null;

  const setState = (next: AuthSessionState): void => {
    state = next;
    for (const listener of listeners) {
      listener();
    }
  };

  const clearLocalSession = (params: {
    status: 'unauthenticated' | 'session_expired';
    reason: AuthSessionErrorReason | null;
    broadcastEvent?: 'LOGOUT' | 'SESSION_INVALIDATED' | 'PASSWORD_CHANGED';
    expectedEpoch?: number;
  }): boolean => {
    if (
      params.expectedEpoch !== undefined &&
      tokenStore.getEpoch() !== params.expectedEpoch
    ) {
      return false;
    }

    tokenStore.invalidate();
    sessionEstablishedAtMs = null;
    clearAuthenticatedQueryCache(queryClient);
    setState(
      createState({
        status: params.status,
        user: null,
        sessionExpiredReason: params.reason,
      }),
    );

    if (params.broadcastEvent) {
      activeBroadcast?.publish(params.broadcastEvent);
    }

    return true;
  };

  const applyAuthenticatedSession = (
    session: AuthSessionResponseDto,
    expectedEpoch: number,
    options?: { isNewSession?: boolean },
  ): boolean => {
    if (tokenStore.getEpoch() !== expectedEpoch) {
      return false;
    }

    const isEstablishingNewSession =
      options?.isNewSession === true ||
      state.status !== 'authenticated' ||
      sessionEstablishedAtMs === null ||
      state.user?.id !== session.user.id;

    if (isEstablishingNewSession) {
      sessionEstablishedAtMs = now();
    }

    const user = buildAuthenticatedUser(
      session.user,
      session.permissions,
      state.user?.id === session.user.id ? state.user.addresses : undefined,
    );
    setState(
      createState({
        status: 'authenticated',
        user,
        sessionExpiredReason: null,
      }),
    );
    void syncLanguage(session.user.preferredLanguage);
    return true;
  };

  // Internal raw refresh client (never triggers 401 retry recursion).
  const rawAuthApiClient = createApiClient({
    baseUrl: config.baseUrl,
    fetchImpl: config.fetchImpl,
    defaultTimeoutMs: config.defaultTimeoutMs,
  });
  const rawAuthService = createAuthService(rawAuthApiClient);

  const refreshCoordinator = createRefreshCoordinator({
    tokenStore,
    lockManager: config.lockManager,
    lockName: config.lockName,
    executeRefresh: () => rawAuthService.refresh(),
    onRefreshSuccess: (session, epoch) => {
      applyAuthenticatedSession(session, epoch);
    },
    onSessionRejected: (reason, epoch) => {
      if (tokenStore.getEpoch() !== epoch) {
        return;
      }

      if (state.status === 'initializing') {
        if (reason === 'LOCK_UNAVAILABLE') {
          clearLocalSession({
            status: 'session_expired',
            reason: 'LOCK_UNAVAILABLE',
            expectedEpoch: epoch,
          });
        } else {
          // Anonymous first-visit startup with no valid cookie transitions cleanly
          // to unauthenticated without broadcasting a cross-tab revocation event.
          clearLocalSession({
            status: 'unauthenticated',
            reason: null,
            expectedEpoch: epoch,
          });
        }
        return;
      }

      clearLocalSession({
        status: 'session_expired',
        reason,
        broadcastEvent:
          reason === 'REFRESH_FAILED' ? 'SESSION_INVALIDATED' : undefined,
        expectedEpoch: epoch,
      });
    },
  });

  const apiClient = createApiClient({
    baseUrl: config.baseUrl,
    fetchImpl: config.fetchImpl,
    defaultTimeoutMs: config.defaultTimeoutMs,
    getAccessToken: () => tokenStore.getAccessToken(),
    getSessionEpoch: () => tokenStore.getEpoch(),
    refreshAccessToken: (expectedEpoch) =>
      refreshCoordinator.refreshForClient(expectedEpoch),
    onSessionInvalidated: (reason, originatingEpoch) => {
      clearLocalSession({
        status: 'session_expired',
        reason,
        broadcastEvent:
          reason === 'REFRESH_FAILED' ? 'SESSION_INVALIDATED' : undefined,
        expectedEpoch: originatingEpoch,
      });
    },
  });

  const authService = createAuthService(apiClient);

  const handleIncomingBroadcast = (message: AuthBroadcastMessage): void => {
    // Client-side wall-clock ordering safeguard (not a cryptographic session
    // generation): ignores strictly older events (`timestamp < sessionEstablishedAtMs`)
    // so delayed broadcasts from a superseded session cannot clear a newer login.
    // Equal timestamps (`===`) are honored fail-safely so same-millisecond
    // logout/invalidation events still propagate. Does not protect against severe
    // OS wall-clock jumps backward or cross-device clock skew.
    if (
      state.status === 'authenticated' &&
      sessionEstablishedAtMs !== null &&
      message.timestamp < sessionEstablishedAtMs
    ) {
      return;
    }

    switch (message.type) {
      case 'LOGOUT':
      case 'PASSWORD_CHANGED':
        // Idempotent no-op when already cleanly unauthenticated with no active token or reason.
        if (
          state.status === 'unauthenticated' &&
          state.user === null &&
          state.sessionExpiredReason === null &&
          tokenStore.getAccessToken() === null
        ) {
          return;
        }
        clearLocalSession({
          status: 'unauthenticated',
          reason: null,
        });
        break;
      case 'SESSION_INVALIDATED':
        // Preserve explicit logout (`unauthenticated`) and never-authenticated (`idle`)
        // states; never overwrite explicit logout into `session_expired`.
        if (state.status === 'unauthenticated' || state.status === 'idle') {
          return;
        }
        // Idempotent no-op when already marked session_expired with no active token.
        if (
          state.status === 'session_expired' &&
          state.user === null &&
          state.sessionExpiredReason === 'SESSION_INVALIDATED' &&
          tokenStore.getAccessToken() === null
        ) {
          return;
        }
        clearLocalSession({
          status: 'session_expired',
          reason: 'SESSION_INVALIDATED',
        });
        break;
    }
  };

  const disconnectBroadcast = (): void => {
    if (broadcastUnsubscribe) {
      broadcastUnsubscribe();
      broadcastUnsubscribe = null;
    }
    if (activeBroadcast) {
      activeBroadcast.close();
      activeBroadcast = null;
    }
  };

  const connect = (): (() => void) => {
    disconnectBroadcast();

    const channel = createAuthBroadcastChannel({
      channelName: config.broadcastChannelName,
      createChannel: config.createBroadcastChannel,
      tabId: config.tabId,
      now,
    });
    activeBroadcast = channel;
    broadcastUnsubscribe = channel.subscribe(handleIncomingBroadcast);

    return () => {
      if (activeBroadcast === channel) {
        disconnectBroadcast();
      }
    };
  };

  const initializeSession = (): Promise<AuthSessionState> => {
    if (initInFlight) {
      return initInFlight;
    }

    if (state.status !== 'idle') {
      return Promise.resolve(state);
    }

    const capturedEpoch = tokenStore.getEpoch();
    setState(
      createState({
        status: 'initializing',
        user: null,
        sessionExpiredReason: null,
      }),
    );

    const run = (async (): Promise<AuthSessionState> => {
      const outcome = await refreshCoordinator.refresh(capturedEpoch);

      if (outcome.ok) {
        return state;
      }

      // If another action (login/logout/cross-tab event) already transitioned state
      // away from `initializing`, never overwrite that newer state.
      if (state.status !== 'initializing') {
        return state;
      }

      // Transient network/5xx or lock acquisition failure during bootstrap:
      // transition local initializing state cleanly to unauthenticated without
      // clearing any potentially valid cookie or broadcasting cross-tab logout.
      if (outcome.reason === 'TRANSIENT_ERROR' || outcome.reason === 'LOCK_FAILED') {
        setState(
          createState({
            status: 'unauthenticated',
            user: null,
            sessionExpiredReason: null,
          }),
        );
      }

      return state;
    })().finally(() => {
      initInFlight = null;
    });

    initInFlight = run;
    return run;
  };

  /**
   * Establishes a new authenticated session via `POST /api/v1/auth/login`.
   *
   * Browser cookie-jar concurrency boundary:
   * - In-memory access tokens, session state, and epoch guards protect client state
   *   deterministically against older in-flight refreshes or `/auth/me` responses.
   * - However, browser-managed `Set-Cookie` headers (`rp_refresh_token`) are applied
   *   by the browser's HTTP stack independently of JavaScript epoch guards or
   *   client-side timestamps. If an older `/api/v1/auth/refresh` response arrives
   *   on the wire after `/api/v1/auth/login`, the browser may overwrite the newer
   *   refresh cookie with the older response's cookie.
   * - `login()` intentionally does NOT block indefinitely behind `AUTH_REFRESH_LOCK_NAME`
   *   so sign-in cannot deadlock behind a hung refresh or fail-closed Web Lock error;
   *   full elimination of wire-level `Set-Cookie` overlap would require a backend
   *   protocol change (e.g., session-scoped cookie generation) rather than client
   *   timestamps alone.
   */
  const login = async (
    dto: LoginRequestDto,
  ): Promise<AuthSessionResponseDto> => {
    clearAuthenticatedQueryCache(queryClient);
    const session = await authService.login(dto);
    const nextEpoch = tokenStore.startNewSession(session.token);
    // Clear authenticated query cache again after session establishment so any
    // stale pre-login query that resolved while login was in flight cannot linger.
    clearAuthenticatedQueryCache(queryClient);
    applyAuthenticatedSession(session, nextEpoch, { isNewSession: true });
    return session;
  };

  const register = async (
    dto: RegisterRequestDto,
  ): Promise<RegisterResponseDto> => {
    // Registration NEVER establishes an authenticated session on the backend or frontend.
    return authService.register(dto);
  };

  const refreshSession = async (): Promise<RefreshCoordinatorResult> => {
    // Confirmed backend 401 and LOCK_UNAVAILABLE are handled atomically inside
    // `refreshCoordinator.onSessionRejected` gated on the originating epoch.
    // Transient errors and superseded sessions leave newer sessions untouched.
    return refreshCoordinator.refresh();
  };

  const refreshCurrentUser = async (options?: {
    signal?: AbortSignal;
  }): Promise<AuthUserMeDto | null> => {
    const capturedEpoch = tokenStore.getEpoch();
    const me = await authService.getMe(options);

    // Prevent a delayed `/auth/me` response from resurrecting an invalidated session.
    if (tokenStore.getEpoch() !== capturedEpoch) {
      return null;
    }

    const { permissions, addresses, ...publicUser } = me;
    const authenticatedUser = buildAuthenticatedUser(
      publicUser,
      permissions,
      addresses,
    );

    // Do NOT reset `sessionEstablishedAtMs` during an ordinary current-user refresh
    // on an already-established session; only initialize it if transitioning into
    // authenticated state for the first time (e.g. sessionEstablishedAtMs === null).
    if (state.status !== 'authenticated' || sessionEstablishedAtMs === null) {
      sessionEstablishedAtMs = now();
    }

    setState(
      createState({
        status: 'authenticated',
        user: authenticatedUser,
        sessionExpiredReason: null,
      }),
    );
    queryClient.setQueryData(QUERY_KEYS.auth.me(), me);
    void syncLanguage(me.preferredLanguage);
    return me;
  };

  const logout = async (options?: { allDevices?: boolean }): Promise<void> => {
    // Capture the current access token strictly for the backend logout request,
    // then immediately invalidate local state, epoch, cache, and sibling tabs so
    // no in-flight refresh or delayed response can resurrect the session.
    const tokenForLogout = tokenStore.getAccessToken() ?? undefined;

    clearLocalSession({
      status: 'unauthenticated',
      reason: null,
      broadcastEvent: 'LOGOUT',
    });

    if (!tokenForLogout) {
      return;
    }

    try {
      if (options?.allDevices) {
        await authService.logoutAll({ accessToken: tokenForLogout });
      } else {
        await authService.logout({ accessToken: tokenForLogout });
      }
    } catch {
      // Logout cleanup must succeed locally even if the backend returns 401
      // (expired access token) or fails due to a network outage.
    }
  };

  const changePassword = async (
    dto: ChangePasswordRequestDto,
  ): Promise<AuthMessageResponseDto> => {
    const capturedEpoch = tokenStore.getEpoch();
    const response = await authService.changePassword(dto);

    // Backend revokes all sessions and clears the refresh cookie on password change.
    // Guard with `expectedEpoch` so a delayed response from a superseded session
    // cannot clear or broadcast `PASSWORD_CHANGED` against a newer login.
    clearLocalSession({
      status: 'unauthenticated',
      reason: null,
      broadcastEvent: 'PASSWORD_CHANGED',
      expectedEpoch: capturedEpoch,
    });

    return response;
  };

  const invalidateSession = (
    reason: AuthSessionErrorReason = 'SESSION_INVALIDATED',
    options: { broadcast?: boolean; markExpired?: boolean } = {},
  ): void => {
    const { broadcast = false, markExpired = true } = options;
    clearLocalSession({
      status: markExpired ? 'session_expired' : 'unauthenticated',
      reason: markExpired ? reason : null,
      broadcastEvent: broadcast ? 'SESSION_INVALIDATED' : undefined,
    });
  };

  const hasPermission = (permission: Permission): boolean =>
    state.permissions.includes(permission);

  const hasAnyPermission = (required: readonly Permission[]): boolean =>
    required.some((permission) => state.permissions.includes(permission));

  const hasAllPermissions = (required: readonly Permission[]): boolean =>
    required.every((permission) => state.permissions.includes(permission));

  const dispose = (): void => {
    disconnectBroadcast();
    listeners.clear();
  };

  return {
    apiClient,
    authService,
    queryClient,
    refreshCoordinator,
    tokenStore,
    getState: () => state,
    getAccessToken: () => tokenStore.getAccessToken(),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    connect,
    initializeSession,
    login,
    register,
    refreshSession,
    refreshCurrentUser,
    verifyEmail: (dto, options) => authService.verifyEmail(dto, options),
    resendVerification: (dto) => authService.resendVerification(dto),
    forgotPassword: (dto) => authService.forgotPassword(dto),
    resetPassword: (dto) => authService.resetPassword(dto),
    changePassword,
    logout,
    invalidateSession,
    hasPermission,
    hasAnyPermission,
    hasAllPermissions,
    dispose,
  };
}
