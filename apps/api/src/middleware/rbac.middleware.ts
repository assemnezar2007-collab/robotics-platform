import type { Request, RequestHandler } from 'express';
import type { AssignableRole, Permission } from '@robotics-platform/shared';
import {
  evaluateAccess,
  hasAllPermissions,
  hasAnyPermission,
  hasAnyRole,
  isKnownPermission,
  validateAuthContext,
  type AbacPolicy,
  type AuthorizationResource,
} from '../authorization/index.js';
import { ForbiddenError, UnauthorizedError } from '../errors/index.js';

export type PermissionMatchMode = 'all' | 'any';

/**
 * Requires a valid authenticated identity context (`req.auth`) populated by
 * server-side authentication middleware. Denies by default with HTTP 401.
 */
export function requireAuth(): RequestHandler {
  return (req, _res, next) => {
    const validAuth = validateAuthContext(req.auth);
    if (validAuth === null) {
      next(new UnauthorizedError('Authentication is required'));
      return;
    }
    req.auth = validAuth;
    next();
  };
}

/**
 * Enforces that the authenticated user holds at least one of `allowedRoles`.
 * Denies by default (403) if `allowedRoles` is empty or includes invalid/guest roles.
 */
export function requireRole(
  ...allowedRoles: readonly AssignableRole[]
): RequestHandler {
  return (req, _res, next) => {
    const validAuth = validateAuthContext(req.auth);
    if (validAuth === null) {
      next(new UnauthorizedError('Authentication is required'));
      return;
    }

    req.auth = validAuth;
    if (!hasAnyRole(validAuth, allowedRoles)) {
      next(new ForbiddenError('Insufficient role privileges'));
      return;
    }

    next();
  };
}

/**
 * Enforces permission-based RBAC authorization using effective permissions
 * resolved from the authenticated user's validated roles.
 *
 * - `mode: 'all'` (default): requires every listed permission.
 * - `mode: 'any'`: requires at least one listed permission.
 * - Empty or unknown permission lists always deny by default.
 */
export function requirePermissions(
  requiredPermissions: readonly Permission[],
  mode: PermissionMatchMode = 'all'
): RequestHandler {
  return (req, _res, next) => {
    const validAuth = validateAuthContext(req.auth);
    if (validAuth === null) {
      next(new UnauthorizedError('Authentication is required'));
      return;
    }

    req.auth = validAuth;
    const allowed =
      mode === 'any'
        ? hasAnyPermission(validAuth, requiredPermissions)
        : hasAllPermissions(validAuth, requiredPermissions);

    if (!allowed) {
      next(new ForbiddenError('Insufficient permissions'));
      return;
    }

    next();
  };
}

export function requireAllPermissions(
  ...permissions: readonly Permission[]
): RequestHandler {
  return requirePermissions(permissions, 'all');
}

export function requireAnyPermission(
  ...permissions: readonly Permission[]
): RequestHandler {
  return requirePermissions(permissions, 'any');
}

export interface RequireAbacOptions<
  TAttributes extends Record<string, unknown> = Record<string, unknown>,
> {
  action: Permission;
  rbacPermissions?: readonly Permission[];
  resolveResource: (
    req: Request
  ) =>
    | AuthorizationResource<TAttributes>
    | null
    | undefined
    | Promise<AuthorizationResource<TAttributes> | null | undefined>;
  policy: AbacPolicy<TAttributes>;
}

/**
 * Combines RBAC permission gating with ABAC policy evaluation.
 * RBAC is enforced first and cannot be overridden by ABAC; resource-resolution
 * or policy failures fail closed with HTTP 403.
 */
export function requireAbacPolicy<
  TAttributes extends Record<string, unknown> = Record<string, unknown>,
>(options: RequireAbacOptions<TAttributes>): RequestHandler {
  return async (req, _res, next) => {
    const validAuth = validateAuthContext(req.auth);
    if (validAuth === null) {
      next(new UnauthorizedError('Authentication is required'));
      return;
    }

    req.auth = validAuth;

    // Enforce RBAC gate BEFORE resolving resource attributes so unauthorized
    // actors never trigger resource lookups and ABAC can never override RBAC.
    const requiredRbac = options.rbacPermissions ?? [options.action];
    if (
      !isKnownPermission(options.action) ||
      !hasAnyPermission(validAuth, requiredRbac)
    ) {
      next(new ForbiddenError('Insufficient permissions'));
      return;
    }

    let resource: AuthorizationResource<TAttributes> | null | undefined;
    try {
      resource = await options.resolveResource(req);
    } catch {
      next(new ForbiddenError('Unable to verify resource authorization'));
      return;
    }

    const result = await evaluateAccess({
      auth: validAuth,
      action: options.action,
      ...(options.rbacPermissions !== undefined
        ? { rbacPermissions: options.rbacPermissions }
        : {}),
      resource,
      policy: options.policy,
      environment: {
        ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        ...(req.ip !== undefined ? { ip: req.ip } : {}),
      },
    });

    if (!result.allowed) {
      if (result.statusCode === 401) {
        next(new UnauthorizedError('Authentication is required'));
        return;
      }
      next(new ForbiddenError('You do not have permission to access this resource'));
      return;
    }

    next();
  };
}
