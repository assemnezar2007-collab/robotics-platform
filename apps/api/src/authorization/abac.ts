import type { AssignableRole, Permission } from '@robotics-platform/shared';
import {
  hasAnyPermission,
  isKnownPermission,
  validateAuthContext,
  type AuthContext,
} from './auth-context.js';

export interface AuthorizationSubject {
  readonly userId: string;
  readonly roles: readonly AssignableRole[];
  readonly permissions: readonly Permission[];
}

export interface AuthorizationResource<
  TAttributes extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly type: string;
  readonly id?: string;
  readonly ownerId?: string;
  readonly attributes?: Readonly<TAttributes>;
}

export interface AuthorizationEnvironment {
  readonly requestId?: string;
  readonly ip?: string;
  readonly now?: Date;
  readonly attributes?: Readonly<Record<string, unknown>>;
}

export interface AbacEvaluationContext<
  TAttributes extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly subject: AuthorizationSubject;
  readonly action: Permission;
  readonly resource: AuthorizationResource<TAttributes>;
  readonly environment: AuthorizationEnvironment;
}

export interface AbacPolicyDecision {
  readonly allowed: boolean;
  readonly reason: string;
}

export type AbacPolicy<
  TAttributes extends Record<string, unknown> = Record<string, unknown>,
> = (
  ctx: AbacEvaluationContext<TAttributes>
) => AbacPolicyDecision | Promise<AbacPolicyDecision>;

export interface AccessEvaluationInput<
  TAttributes extends Record<string, unknown> = Record<string, unknown>,
> {
  auth: AuthContext | null | undefined;
  /**
   * Primary action being evaluated (used in ABAC context and RBAC check when
   * `rbacPermissions` is omitted).
   */
  action: Permission;
  /**
   * Optional list of RBAC permissions where holding ANY grants entry to ABAC
   * (for example, `[PERMISSIONS.ORDERS_READ_OWN, PERMISSIONS.ORDERS_READ_ANY]`).
   * Defaults to `[action]`.
   */
  rbacPermissions?: readonly Permission[];
  resource: AuthorizationResource<TAttributes> | null | undefined;
  policy: AbacPolicy<TAttributes>;
  environment?: AuthorizationEnvironment;
}

export interface AccessEvaluationResult {
  readonly allowed: boolean;
  readonly statusCode: 200 | 401 | 403;
  readonly reason: string;
}

function isValidResource<TAttributes extends Record<string, unknown>>(
  resource: AuthorizationResource<TAttributes> | null | undefined
): resource is AuthorizationResource<TAttributes> {
  return (
    typeof resource === 'object' &&
    resource !== null &&
    typeof resource.type === 'string' &&
    resource.type.trim().length > 0
  );
}

/**
 * Evaluates combined RBAC + ABAC authorization in strict fail-closed order:
 *   1. Validate authenticated subject (`401` if missing/invalid).
 *   2. Enforce RBAC permissions (`403` immediately — ABAC can NEVER override RBAC denial).
 *   3. Validate resource metadata (`403` if missing or malformed).
 *   4. Evaluate ABAC policy inside defensive `try/catch` (`403` on denial, throw, or malformed result).
 */
export async function evaluateAccess<
  TAttributes extends Record<string, unknown> = Record<string, unknown>,
>(input: AccessEvaluationInput<TAttributes>): Promise<AccessEvaluationResult> {
  const validAuth = validateAuthContext(input.auth);
  if (validAuth === null) {
    return {
      allowed: false,
      statusCode: 401,
      reason: 'Authentication is required',
    };
  }

  if (!isKnownPermission(input.action)) {
    return {
      allowed: false,
      statusCode: 403,
      reason: 'Unknown authorization action',
    };
  }

  const requiredRbac = input.rbacPermissions ?? [input.action];
  if (!hasAnyPermission(validAuth, requiredRbac)) {
    return {
      allowed: false,
      statusCode: 403,
      reason: 'RBAC permission denied',
    };
  }

  if (!isValidResource(input.resource)) {
    return {
      allowed: false,
      statusCode: 403,
      reason: 'Required resource context is missing or invalid',
    };
  }

  const ctx: AbacEvaluationContext<TAttributes> = Object.freeze({
    subject: Object.freeze({
      userId: validAuth.userId,
      roles: validAuth.roles,
      permissions: validAuth.permissions,
    }),
    action: input.action,
    resource: input.resource,
    environment: Object.freeze({
      ...(input.environment ?? {}),
      now: input.environment?.now ?? new Date(),
    }),
  });

  try {
    const decision = await input.policy(ctx);
    if (
      typeof decision !== 'object' ||
      decision === null ||
      typeof decision.allowed !== 'boolean'
    ) {
      return {
        allowed: false,
        statusCode: 403,
        reason: 'Policy returned an invalid decision',
      };
    }

    if (!decision.allowed) {
      return {
        allowed: false,
        statusCode: 403,
        reason: decision.reason || 'Access denied by ABAC policy',
      };
    }

    return {
      allowed: true,
      statusCode: 200,
      reason: decision.reason || 'Allowed',
    };
  } catch {
    // Fail closed if an ABAC policy throws unexpectedly.
    return {
      allowed: false,
      statusCode: 403,
      reason: 'Policy evaluation failed safely',
    };
  }
}

/**
 * Reusable ownership policy: allows access if the subject holds the elevated
 * `:any` permission OR owns the resource (`resource.ownerId === subject.userId`).
 * Denies by default when `resource.ownerId` is missing or empty.
 */
export function requireOwnershipOrAnyPermission<
  TAttributes extends Record<string, unknown> = Record<string, unknown>,
>(elevatedAnyPermission?: Permission): AbacPolicy<TAttributes> {
  return (ctx) => {
    if (
      elevatedAnyPermission !== undefined &&
      isKnownPermission(elevatedAnyPermission) &&
      ctx.subject.permissions.includes(elevatedAnyPermission)
    ) {
      return {
        allowed: true,
        reason: 'Allowed via elevated scope permission',
      };
    }

    if (
      typeof ctx.resource.ownerId !== 'string' ||
      ctx.resource.ownerId.trim().length === 0
    ) {
      return {
        allowed: false,
        reason: 'Resource ownership attribute is missing',
      };
    }

    if (ctx.resource.ownerId !== ctx.subject.userId) {
      return {
        allowed: false,
        reason: 'Subject does not own the requested resource',
      };
    }

    return {
      allowed: true,
      reason: 'Ownership verified',
    };
  };
}

/**
 * Reusable resource-attribute policy: requires a specific resource attribute to
 * be present (non-null/non-undefined) and satisfy `predicate`.
 * Denies by default if the attribute is missing or cannot be verified.
 */
export function requireResourceAttribute<
  TAttributes extends Record<string, unknown>,
  TKey extends keyof TAttributes,
>(
  attributeKey: TKey,
  predicate: (
    value: NonNullable<TAttributes[TKey]>,
    ctx: AbacEvaluationContext<TAttributes>
  ) => boolean,
  failureReason = 'Resource attribute condition not met'
): AbacPolicy<TAttributes> {
  return (ctx) => {
    const attributes = ctx.resource.attributes;
    if (!attributes || !(attributeKey in attributes)) {
      return {
        allowed: false,
        reason: `Required resource attribute "${String(attributeKey)}" is missing`,
      };
    }

    const value = attributes[attributeKey];
    if (value === undefined || value === null) {
      return {
        allowed: false,
        reason: `Required resource attribute "${String(attributeKey)}" is missing`,
      };
    }

    const passed = predicate(value as NonNullable<TAttributes[TKey]>, ctx);
    return passed
      ? { allowed: true, reason: 'Resource attribute verified' }
      : { allowed: false, reason: failureReason };
  };
}

/**
 * Combines multiple ABAC policies with logical AND. Denies by default if empty.
 */
export function allPolicies<
  TAttributes extends Record<string, unknown> = Record<string, unknown>,
>(...policies: Array<AbacPolicy<TAttributes>>): AbacPolicy<TAttributes> {
  return async (ctx) => {
    if (policies.length === 0) {
      return { allowed: false, reason: 'No ABAC policies configured' };
    }

    for (const policy of policies) {
      const decision = await policy(ctx);
      if (!decision.allowed) {
        return decision;
      }
    }

    return { allowed: true, reason: 'All ABAC policies satisfied' };
  };
}

/**
 * Combines multiple ABAC policies with logical OR. Denies by default if empty.
 */
export function anyPolicy<
  TAttributes extends Record<string, unknown> = Record<string, unknown>,
>(...policies: Array<AbacPolicy<TAttributes>>): AbacPolicy<TAttributes> {
  return async (ctx) => {
    if (policies.length === 0) {
      return { allowed: false, reason: 'No ABAC policies configured' };
    }

    let lastReason = 'No ABAC policy allowed access';
    for (const policy of policies) {
      const decision = await policy(ctx);
      if (decision.allowed) {
        return decision;
      }
      lastReason = decision.reason || lastReason;
    }

    return { allowed: false, reason: lastReason };
  };
}
