import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import type {
  AuthMessageResponseDto,
  AuthSessionResponseDto,
  AuthUserMeDto,
  ChangePasswordRequestDto,
  ForgotPasswordRequestDto,
  LoginRequestDto,
  Permission,
  RegisterRequestDto,
  ResendVerificationRequestDto,
  ResetPasswordRequestDto,
  VerifyEmailRequestDto,
} from '@robotics-platform/shared';
import {
  createAppQueryClient,
  type ApiClient,
  type AuthSessionErrorReason,
  type RegisterResponseDto,
} from '../api';
import {
  createAuthSessionController,
  type AuthSessionController,
  type AuthSessionControllerConfig,
  type AuthSessionState,
} from './auth-session';
import type { RefreshCoordinatorResult } from './refresh-coordinator';

export interface AuthContextValue extends AuthSessionState {
  readonly apiClient: ApiClient;
  readonly getAccessToken: () => string | null;
  readonly initializeSession: () => Promise<AuthSessionState>;
  readonly login: (dto: LoginRequestDto) => Promise<AuthSessionResponseDto>;
  readonly register: (dto: RegisterRequestDto) => Promise<RegisterResponseDto>;
  readonly refreshSession: () => Promise<RefreshCoordinatorResult>;
  readonly refreshCurrentUser: (options?: {
    signal?: AbortSignal;
  }) => Promise<AuthUserMeDto | null>;
  readonly verifyEmail: (
    dto: VerifyEmailRequestDto,
    options?: { signal?: AbortSignal },
  ) => Promise<AuthMessageResponseDto>;
  readonly resendVerification: (
    dto: ResendVerificationRequestDto,
  ) => Promise<AuthMessageResponseDto>;
  readonly forgotPassword: (
    dto: ForgotPasswordRequestDto,
  ) => Promise<AuthMessageResponseDto>;
  readonly resetPassword: (
    dto: ResetPasswordRequestDto,
  ) => Promise<AuthMessageResponseDto>;
  readonly changePassword: (
    dto: ChangePasswordRequestDto,
  ) => Promise<AuthMessageResponseDto>;
  readonly logout: (options?: { allDevices?: boolean }) => Promise<void>;
  readonly invalidateSession: (
    reason?: AuthSessionErrorReason,
    options?: { broadcast?: boolean; markExpired?: boolean },
  ) => void;
  readonly hasPermission: (permission: Permission) => boolean;
  readonly hasAnyPermission: (permissions: readonly Permission[]) => boolean;
  readonly hasAllPermissions: (permissions: readonly Permission[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderProps {
  children: ReactNode;
  controller?: AuthSessionController;
  queryClient?: QueryClient;
  /**
   * Initial-mount-only configuration for the internally constructed
   * `AuthSessionController`. Changes to this prop after the initial mount are
   * intentionally ignored so re-renders never reset active sessions or tokens.
   * Pass an explicit `controller` prop if you need externally managed lifecycle control.
   */
  controllerConfig?: AuthSessionControllerConfig;
  autoInitialize?: boolean;
}

/**
 * Centralized authentication & TanStack Query session provider.
 * StrictMode-safe: BroadcastChannel lifecycle is bound to `connect()` inside
 * `useEffect` so simulated unmount/remount cycles cleanly reconnect without
 * leaking listeners or duplicating session bootstrap calls.
 */
export function AuthProvider({
  children,
  controller: externalController,
  queryClient: externalQueryClient,
  controllerConfig,
  autoInitialize = true,
}: AuthProviderProps) {
  const [internalQueryClient] = useState<QueryClient>(
    () => externalQueryClient ?? externalController?.queryClient ?? createAppQueryClient(),
  );

  const [internalController] = useState<AuthSessionController>(
    () =>
      externalController ??
      createAuthSessionController({
        ...controllerConfig,
        queryClient: internalQueryClient,
      }),
  );

  const activeController = externalController ?? internalController;
  const activeQueryClient =
    externalQueryClient ?? activeController.queryClient ?? internalQueryClient;

  const state = useSyncExternalStore(
    activeController.subscribe,
    activeController.getState,
    activeController.getState,
  );

  useEffect(() => {
    const disconnect = activeController.connect();
    if (autoInitialize) {
      void activeController.initializeSession();
    }
    return () => {
      disconnect();
    };
  }, [activeController, autoInitialize]);

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      apiClient: activeController.apiClient,
      getAccessToken: activeController.getAccessToken,
      initializeSession: activeController.initializeSession,
      login: activeController.login,
      register: activeController.register,
      refreshSession: activeController.refreshSession,
      refreshCurrentUser: activeController.refreshCurrentUser,
      verifyEmail: activeController.verifyEmail,
      resendVerification: activeController.resendVerification,
      forgotPassword: activeController.forgotPassword,
      resetPassword: activeController.resetPassword,
      changePassword: activeController.changePassword,
      logout: activeController.logout,
      invalidateSession: activeController.invalidateSession,
      hasPermission: activeController.hasPermission,
      hasAnyPermission: activeController.hasAnyPermission,
      hasAllPermissions: activeController.hasAllPermissions,
    }),
    [state, activeController],
  );

  return (
    <QueryClientProvider client={activeQueryClient}>
      <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
    </QueryClientProvider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth() must be called inside <AuthProvider>');
  }
  return context;
}

/**
 * Checks whether the authenticated user holds a specific backend-authoritative permission.
 * Never derives permissions from role names on the client.
 */
export function useHasPermission(permission: Permission): boolean {
  const { permissions } = useAuth();
  return permissions.includes(permission);
}
