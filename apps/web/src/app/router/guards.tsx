import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import type { AssignableRole, Permission } from '@robotics-platform/shared';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../auth';
import { Spinner } from '../../components/ui';
import { ROUTES, sanitizeRedirectPath } from './routes.constants';

export interface RouteRedirectState {
  from?: string;
}

export function SessionLoadingScreen() {
  const { t } = useTranslation('auth');

  return (
    <div
      className="flex min-h-[50dvh] flex-col items-center justify-center gap-4 px-4 py-16 text-center"
      data-testid="session-loading-screen"
    >
      <Spinner size="lg" label={t('session.checking')} />
    </div>
  );
}

export interface RequireAuthProps {
  children?: ReactNode;
}

/**
 * Protects authenticated routes. Waits for silent session bootstrap to settle
 * before redirecting unauthenticated visitors to `/login` with a safe `from` path.
 */
export function RequireAuth({ children }: RequireAuthProps) {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <SessionLoadingScreen />;
  }

  if (!isAuthenticated) {
    const currentTarget = `${location.pathname}${location.search}${location.hash}`;
    const state: RouteRedirectState = {
      from: sanitizeRedirectPath(currentTarget, ROUTES.ACCOUNT_PROFILE),
    };
    return <Navigate to={ROUTES.LOGIN} state={state} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
}

export interface RequireRoleProps {
  allowedRoles?: readonly AssignableRole[];
  requiredPermissions?: readonly Permission[];
  permissionMode?: 'any' | 'all';
  children?: ReactNode;
}

/**
 * UX-layer role & permission route guard.
 * Evaluates backend-authoritative `permissions` (when provided) and/or `user.roles`.
 * Never replaces backend RBAC/ABAC enforcement.
 */
export function RequireRole({
  allowedRoles,
  requiredPermissions,
  permissionMode = 'any',
  children,
}: RequireRoleProps) {
  const {
    isAuthenticated,
    isLoading,
    user,
    hasAnyPermission,
    hasAllPermissions,
  } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <SessionLoadingScreen />;
  }

  if (!isAuthenticated || !user) {
    const currentTarget = `${location.pathname}${location.search}${location.hash}`;
    const state: RouteRedirectState = {
      from: sanitizeRedirectPath(currentTarget, ROUTES.ACCOUNT_PROFILE),
    };
    return <Navigate to={ROUTES.LOGIN} state={state} replace />;
  }

  const hasRoleAccess =
    !allowedRoles ||
    allowedRoles.length === 0 ||
    user.roles.some((role) => allowedRoles.includes(role));

  const hasPermissionAccess =
    !requiredPermissions ||
    requiredPermissions.length === 0 ||
    (permissionMode === 'all'
      ? hasAllPermissions(requiredPermissions)
      : hasAnyPermission(requiredPermissions));

  if (!hasRoleAccess || !hasPermissionAccess) {
    return <Navigate to={ROUTES.FORBIDDEN} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
}

export interface GuestOnlyProps {
  redirectTo?: string;
  children?: ReactNode;
}

/**
 * Prevents already-authenticated users from re-entering guest-only pages
 * like `/login` or `/register`, redirecting cleanly to their intended destination.
 */
export function GuestOnly({
  redirectTo = ROUTES.ACCOUNT_PROFILE,
  children,
}: GuestOnlyProps) {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <SessionLoadingScreen />;
  }

  if (isAuthenticated) {
    const state = location.state as RouteRedirectState | null;
    const destination = sanitizeRedirectPath(state?.from, redirectTo);
    return <Navigate to={destination} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
}
