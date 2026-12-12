import mongoose, { type ClientSession, type Connection } from 'mongoose';
import {
  ALL_ROLES,
  CORE_ADMIN_PERMISSIONS,
  ROLE_PERMISSIONS,
  emailSchema,
  passwordPolicySchema,
  personNameSchema,
  type Permission,
  type Role,
} from '@robotics-platform/shared';
import type { AppLogger } from '../logger/logger.js';
import { getRoleModel } from '../modules/roles/role.model.js';
import { getUserModel } from '../modules/users/user.model.js';
import { hashPassword } from '../utils/crypto.js';
import { withTransaction } from '../utils/transaction.js';

export const ADMIN_SEED_MIN_PASSWORD_LENGTH = 12;

export type AdminSeedErrorCode =
  | 'OPT_IN_REQUIRED'
  | 'INVALID_CONFIG'
  | 'PRIVILEGE_ESCALATION_BLOCKED';

export class AdminSeedError extends Error {
  public readonly code: AdminSeedErrorCode;

  constructor(code: AdminSeedErrorCode, message: string) {
    super(message);
    this.name = 'AdminSeedError';
    this.code = code;
  }
}

export interface AdminSeedInput {
  confirm: boolean;
  email: string | undefined;
  password: string | undefined;
  firstName: string | undefined;
  lastName: string | undefined;
}

export interface ValidatedAdminSeedConfig {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
}

export interface SeedInitialAdminOptions {
  connection?: Connection;
  logger?: AppLogger;
  /**
   * Optional test hook executed inside the transaction before commit so
   * rollback behavior can be verified without modifying production flow.
   */
  beforeCommitHook?: (session: ClientSession) => Promise<void>;
}

export interface SeedInitialAdminResult {
  outcome: 'created' | 'already_exists';
  adminUserId: string;
  email: string;
  rolesSeeded: number;
}

const SYSTEM_ROLE_METADATA: Readonly<
  Record<Role, { name: string; description: string }>
> = {
  guest: {
    name: 'Guest',
    description:
      'Unauthenticated anonymous visitor browsing public catalogs and previews.',
  },
  student: {
    name: 'Student',
    description:
      'Authenticated learner enrolling in courses, tracking progress, and earning certificates.',
  },
  customer: {
    name: 'Customer',
    description:
      'Authenticated buyer managing addresses, cart, checkout, and order history.',
  },
  instructor: {
    name: 'Instructor',
    description:
      'Technical educator authoring courses, lessons, quizzes, and grading assignments.',
  },
  admin: {
    name: 'Administrator',
    description:
      'Platform operator with full administrative authority over users, roles, LMS, store, and settings.',
  },
};

function isMongoDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const code = (error as { code?: unknown }).code;
  return code === 11000;
}

/**
 * Validates opt-in flag and initial Admin credentials without ever echoing
 * plaintext password values in thrown errors.
 */
export function parseAdminSeedConfig(
  input: AdminSeedInput
): ValidatedAdminSeedConfig {
  if (input.confirm !== true) {
    throw new AdminSeedError(
      'OPT_IN_REQUIRED',
      'Admin seed requires explicit opt-in (set SEED_ADMIN_CONFIRM=true)'
    );
  }

  const emailResult = emailSchema.safeParse(input.email ?? '');
  if (!emailResult.success) {
    throw new AdminSeedError(
      'INVALID_CONFIG',
      'SEED_ADMIN_EMAIL must be a valid email address'
    );
  }

  const rawPassword = typeof input.password === 'string' ? input.password : '';
  if (rawPassword.length < ADMIN_SEED_MIN_PASSWORD_LENGTH) {
    throw new AdminSeedError(
      'INVALID_CONFIG',
      `SEED_ADMIN_PASSWORD must be at least ${ADMIN_SEED_MIN_PASSWORD_LENGTH} characters long`
    );
  }

  const passwordResult = passwordPolicySchema.safeParse(rawPassword);
  if (!passwordResult.success) {
    throw new AdminSeedError(
      'INVALID_CONFIG',
      'SEED_ADMIN_PASSWORD must satisfy password policy (uppercase, lowercase, digit, max 128 chars)'
    );
  }

  const firstNameResult = personNameSchema.safeParse(input.firstName ?? '');
  if (!firstNameResult.success) {
    throw new AdminSeedError(
      'INVALID_CONFIG',
      'SEED_ADMIN_FIRST_NAME is required (1-80 characters)'
    );
  }

  const lastNameResult = personNameSchema.safeParse(input.lastName ?? '');
  if (!lastNameResult.success) {
    throw new AdminSeedError(
      'INVALID_CONFIG',
      'SEED_ADMIN_LAST_NAME is required (1-80 characters)'
    );
  }

  return {
    email: emailResult.data,
    password: passwordResult.data,
    firstName: firstNameResult.data,
    lastName: lastNameResult.data,
  };
}

export function readAdminSeedInputFromEnv(
  rawEnv: NodeJS.ProcessEnv
): AdminSeedInput {
  return {
    confirm: rawEnv.SEED_ADMIN_CONFIRM?.trim() === 'true',
    email: rawEnv.SEED_ADMIN_EMAIL,
    password: rawEnv.SEED_ADMIN_PASSWORD,
    firstName: rawEnv.SEED_ADMIN_FIRST_NAME,
    lastName: rawEnv.SEED_ADMIN_LAST_NAME,
  };
}

function reconcileSystemRolePermissions(
  roleCode: Role,
  storedPermissions: readonly string[]
): {
  sanitizedPermissions: Permission[];
  changed: boolean;
  removedCount: number;
  restoredCoreCount: number;
} {
  const allowedSet = new Set<string>(ROLE_PERMISSIONS[roleCode]);
  const sanitizedSet = new Set<Permission>();
  let removedCount = 0;

  for (const perm of storedPermissions) {
    if (allowedSet.has(perm)) {
      sanitizedSet.add(perm as Permission);
    } else {
      removedCount += 1;
    }
  }

  let restoredCoreCount = 0;
  if (roleCode === 'admin') {
    for (const corePerm of CORE_ADMIN_PERMISSIONS) {
      if (!sanitizedSet.has(corePerm)) {
        sanitizedSet.add(corePerm);
        restoredCoreCount += 1;
      }
    }
  }

  const sanitizedPermissions = Array.from(sanitizedSet);
  const changed =
    removedCount > 0 ||
    restoredCoreCount > 0 ||
    sanitizedPermissions.length !== storedPermissions.length;

  return {
    sanitizedPermissions,
    changed,
    removedCount,
    restoredCoreCount,
  };
}

/**
 * Controlled, idempotent, opt-in initial Admin + system Roles seeding routine.
 *
 * Guarantees:
 *  - Requires explicit opt-in (`confirm: true` / `SEED_ADMIN_CONFIRM=true`).
 *  - Rejects missing or weak credentials; zero hardcoded defaults.
 *  - Hashes password with Argon2id (`hashPassword`) prior to opening the transaction.
 *  - Uses a MongoDB Replica Set ACID transaction (`withTransaction`).
 *  - Never overwrites an existing Admin's password or profile.
 *  - Refuses accidental privilege escalation if a non-admin account holds the email.
 *  - Handles concurrent execution safely via MongoDB unique indexes.
 *  - Never logs plaintext passwords or password hashes.
 */
export async function seedInitialAdmin(
  input: AdminSeedInput,
  options: SeedInitialAdminOptions = {}
): Promise<SeedInitialAdminResult> {
  const config = parseAdminSeedConfig(input);
  const connection = options.connection ?? mongoose.connection;
  const { logger, beforeCommitHook } = options;

  const RoleModel = getRoleModel(connection);
  const UserModel = getUserModel(connection);

  // Ensure collections and unique indexes exist BEFORE starting multi-document
  // transactions so concurrent seed runs cannot race on DDL operations.
  await Promise.all([RoleModel.init(), UserModel.init()]);

  // Perform Argon2id hashing outside the transaction to avoid holding DB locks.
  const passwordHash = await hashPassword(config.password);

  try {
    return await withTransaction<SeedInitialAdminResult>(
      async (session) => {
        // 1. Idempotently ensure all 5 canonical system roles exist and sanitize
        //    any drifted role records so DB records can never exceed approved
        //    shared ROLE_PERMISSIONS or lose CORE_ADMIN_PERMISSIONS, while
        //    preserving valid intentional subset restrictions on non-admin roles.
        for (const roleCode of ALL_ROLES) {
          const meta = SYSTEM_ROLE_METADATA[roleCode];
          const existingRole = await RoleModel.findOne({ code: roleCode })
            .select('_id code permissions isSystem')
            .session(session)
            .exec();

          if (existingRole === null) {
            await RoleModel.updateOne(
              { code: roleCode },
              {
                $setOnInsert: {
                  code: roleCode,
                  name: meta.name,
                  description: meta.description,
                  permissions: [...ROLE_PERMISSIONS[roleCode]],
                  isSystem: true,
                },
              },
              { upsert: true, session }
            );
            continue;
          }

          const reconciliation = reconcileSystemRolePermissions(
            roleCode,
            existingRole.permissions
          );
          if (reconciliation.changed || existingRole.isSystem !== true) {
            await RoleModel.updateOne(
              { _id: existingRole._id },
              {
                $set: {
                  permissions: reconciliation.sanitizedPermissions,
                  isSystem: true,
                },
              },
              { session }
            );
            logger?.warn(
              {
                roleCode,
                removedCount: reconciliation.removedCount,
                restoredCoreCount: reconciliation.restoredCoreCount,
              },
              'Sanitized drifted permissions on existing system role record'
            );
          }
        }

        // 2. Check existing user by normalized email.
        const existingUser = await UserModel.findOne({ email: config.email })
          .select('_id email roles status deletedAt')
          .session(session)
          .exec();

        if (existingUser !== null) {
          if (existingUser.roles.includes('admin') && !existingUser.deletedAt) {
            logger?.info(
              { adminUserId: existingUser._id.toString() },
              'Initial admin account already exists; preserving existing credentials and profile'
            );
            return {
              outcome: 'already_exists',
              adminUserId: existingUser._id.toString(),
              email: existingUser.email,
              rolesSeeded: ALL_ROLES.length,
            };
          }

          throw new AdminSeedError(
            'PRIVILEGE_ESCALATION_BLOCKED',
            'An existing non-admin or deleted account already uses SEED_ADMIN_EMAIL; refusing privilege escalation'
          );
        }

        // 3. Create initial active, verified Admin user with approved ['admin'] role.
        const [createdAdmin] = await UserModel.create(
          [
            {
              email: config.email,
              passwordHash,
              firstName: config.firstName,
              lastName: config.lastName,
              roles: ['admin'],
              preferredLanguage: 'en',
              status: 'active',
              isEmailVerified: true,
              tokenVersion: 0,
            },
          ],
          { session }
        );

        if (!createdAdmin) {
          throw new Error('Failed to persist initial admin account');
        }

        if (beforeCommitHook) {
          await beforeCommitHook(session);
        }

        logger?.info(
          { adminUserId: createdAdmin._id.toString() },
          'Created initial admin account and ensured canonical system roles'
        );

        return {
          outcome: 'created',
          adminUserId: createdAdmin._id.toString(),
          email: createdAdmin.email,
          rolesSeeded: ALL_ROLES.length,
        };
      },
      { connection }
    );
  } catch (error) {
    // Handle concurrent race on unique email index cleanly and idempotently.
    if (isMongoDuplicateKeyError(error)) {
      const committedUser = await UserModel.findOne({ email: config.email })
        .select('_id email roles deletedAt')
        .exec();

      if (
        committedUser !== null &&
        committedUser.roles.includes('admin') &&
        !committedUser.deletedAt
      ) {
        logger?.info(
          { adminUserId: committedUser._id.toString() },
          'Concurrent admin seed detected existing committed admin; completing idempotently'
        );
        return {
          outcome: 'already_exists',
          adminUserId: committedUser._id.toString(),
          email: committedUser.email,
          rolesSeeded: ALL_ROLES.length,
        };
      }

      throw new AdminSeedError(
        'PRIVILEGE_ESCALATION_BLOCKED',
        'An existing non-admin or deleted account already uses SEED_ADMIN_EMAIL; refusing privilege escalation'
      );
    }

    throw error;
  }
}
