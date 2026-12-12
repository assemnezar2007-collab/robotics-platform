import {
  ALL_PERMISSIONS,
  ASSIGNABLE_ROLES,
  CORE_ADMIN_PERMISSIONS,
  resolveEffectivePermissions,
  type AssignableRole,
  type Permission,
} from '@robotics-platform/shared';
import type { VerifiedAccessTokenClaims } from '../utils/jwt.js';

const ASSIGNABLE_ROLE_SET = new Set<string>(ASSIGNABLE_ROLES);
const KNOWN_PERMISSION_SET = new Set<string>(ALL_PERMISSIONS);

/**
 * Private registry of immutable `AuthContext` objects constructed by
 * `createAuthContext()`. Prevents untrusted plain objects or tampered
 * `req.auth.permissions` arrays from bypassing role permission ceilings.
 */
const TRUSTED_AUTH_CONTEXTS = new WeakSet<AuthContext>();

export interface AuthContext {
  readonly userId: string;
  readonly roles: readonly AssignableRole[];
  readonly permissions: readonly Permission[];
  readonly tokenVersion: number;
  readonly jti?: string;
}

export interface AuthContextInput {
  userId: string;
  roles: readonly unknown[];
  tokenVersion: number;
  jti?: string;
  /**
   * Optional runtime permissions resolved from the authoritative MongoDB `roles`
   * collection. Strictly intersected with and validated against shared role
   * permission ceilings so escalation is impossible.
   */
  effectivePermissions?: readonly unknown[];
}

export function isAssignableRole(value: unknown): value is AssignableRole {
  return typeof value === 'string' && ASSIGNABLE_ROLE_SET.has(value);
}

export function isKnownPermission(value: unknown): value is Permission {
  return typeof value === 'string' && KNOWN_PERMISSION_SET.has(value);
}

/**
 * Constructs an immutable, validated `AuthContext` from trusted server-side
 * identity data (e.g., verified JWT claims + MongoDB user state).
 *
 * Returns `null` if userId is empty, tokenVersion is invalid, roles is empty,
 * or any role is unknown or `'guest'` (guests are anonymous and never authenticated).
 */
export function createAuthContext(input: AuthContextInput): AuthContext | null {
  if (typeof input.userId !== 'string' || input.userId.trim().length === 0) {
    return null;
  }

  if (
    typeof input.tokenVersion !== 'number' ||
    !Number.isSafeInteger(input.tokenVersion) ||
    input.tokenVersion < 0
  ) {
    return null;
  }

  if (!Array.isArray(input.roles) || input.roles.length === 0) {
    return null;
  }

  const validatedRoles: AssignableRole[] = [];
  for (const role of input.roles) {
    if (!isAssignableRole(role)) {
      // Strictly reject 'guest' or unknown roles rather than silently dropping them.
      return null;
    }
    if (!validatedRoles.includes(role)) {
      validatedRoles.push(role);
    }
  }

  const ceilingPermissions = resolveEffectivePermissions(validatedRoles);
  let effectivePermissions: Permission[];

  if (input.effectivePermissions !== undefined) {
    if (!Array.isArray(input.effectivePermissions)) {
      return null;
    }
    const ceilingSet = new Set<Permission>(ceilingPermissions);
    const resolvedSet = new Set<Permission>();

    for (const perm of input.effectivePermissions) {
      if (!isKnownPermission(perm) || !ceilingSet.has(perm)) {
        // Reject unknown permissions or any permission exceeding role ceilings.
        return null;
      }
      resolvedSet.add(perm);
    }

    if (validatedRoles.includes('admin')) {
      for (const corePerm of CORE_ADMIN_PERMISSIONS) {
        resolvedSet.add(corePerm);
      }
    }

    effectivePermissions = Array.from(resolvedSet);
  } else {
    effectivePermissions = ceilingPermissions;
  }

  const normalizedJti =
    typeof input.jti === 'string' && input.jti.trim().length > 0
      ? input.jti.trim()
      : undefined;

  const context: AuthContext = Object.freeze({
    userId: input.userId.trim(),
    roles: Object.freeze(validatedRoles),
    permissions: Object.freeze(effectivePermissions),
    tokenVersion: input.tokenVersion,
    ...(normalizedJti !== undefined ? { jti: normalizedJti } : {}),
  });

  TRUSTED_AUTH_CONTEXTS.add(context);
  return context;
}

/**
 * Maps verified JWT access-token claims to a validated, immutable `AuthContext`.
 */
export function createAuthContextFromClaims(
  claims: Pick<VerifiedAccessTokenClaims, 'sub' | 'roles' | 'tokenVersion' | 'jti'>
): AuthContext | null {
  return createAuthContext({
    userId: claims.sub,
    roles: claims.roles,
    tokenVersion: claims.tokenVersion,
    jti: claims.jti,
  });
}

/**
 * Validates that an existing `AuthContext` attached to `req.auth` is structurally
 * sound. Preserves authoritative DB-resolved permissions for immutable contexts
 * produced by `createAuthContext()`, and recomputes canonical role permissions
 * for any untrusted plain object (never trusting tampered permissions arrays).
 */
export function validateAuthContext(
  candidate: unknown
): AuthContext | null {
  if (typeof candidate !== 'object' || candidate === null) {
    return null;
  }

  if (TRUSTED_AUTH_CONTEXTS.has(candidate as AuthContext)) {
    return candidate as AuthContext;
  }

  const record = candidate as Partial<AuthContext>;
  if (
    typeof record.userId !== 'string' ||
    !Array.isArray(record.roles) ||
    typeof record.tokenVersion !== 'number'
  ) {
    return null;
  }

  return createAuthContext({
    userId: record.userId,
    roles: record.roles,
    tokenVersion: record.tokenVersion,
    ...(typeof record.jti === 'string' ? { jti: record.jti } : {}),
  });
}

function getEffectivePermissionSet(auth: AuthContext): Set<Permission> {
  if (TRUSTED_AUTH_CONTEXTS.has(auth)) {
    return new Set<Permission>(auth.permissions);
  }
  return new Set<Permission>(resolveEffectivePermissions(auth.roles));
}

export function hasAnyRole(
  auth: AuthContext,
  allowedRoles: readonly unknown[]
): boolean {
  if (!Array.isArray(allowedRoles) || allowedRoles.length === 0) {
    return false;
  }

  // Fail closed if any required role is unknown or 'guest'.
  const validRequiredRoles: AssignableRole[] = [];
  for (const role of allowedRoles) {
    if (!isAssignableRole(role)) {
      return false;
    }
    validRequiredRoles.push(role);
  }

  return validRequiredRoles.some((role) => auth.roles.includes(role));
}

export function hasAllPermissions(
  auth: AuthContext,
  requiredPermissions: readonly unknown[]
): boolean {
  if (!Array.isArray(requiredPermissions) || requiredPermissions.length === 0) {
    return false;
  }

  const effectiveSet = getEffectivePermissionSet(auth);

  for (const permission of requiredPermissions) {
    if (!isKnownPermission(permission) || !effectiveSet.has(permission)) {
      return false;
    }
  }

  return true;
}

export function hasAnyPermission(
  auth: AuthContext,
  requiredPermissions: readonly unknown[]
): boolean {
  if (!Array.isArray(requiredPermissions) || requiredPermissions.length === 0) {
    return false;
  }

  const validPermissions: Permission[] = [];
  for (const permission of requiredPermissions) {
    if (!isKnownPermission(permission)) {
      return false;
    }
    validPermissions.push(permission);
  }

  const effectiveSet = getEffectivePermissionSet(auth);
  return validPermissions.some((permission) => effectiveSet.has(permission));
}
