import mongoose, {
  Schema,
  type Connection,
  type HydratedDocument,
  type Model,
} from 'mongoose';
import {
  ALL_PERMISSIONS,
  ALL_ROLES,
  CORE_ADMIN_PERMISSIONS,
  ROLE_PERMISSIONS,
  type AssignableRole,
  type Permission,
  type Role,
} from '@robotics-platform/shared';

const KNOWN_PERMISSION_SET = new Set<string>(ALL_PERMISSIONS);

export interface RoleRecord {
  code: Role;
  name: string;
  description: string;
  permissions: Permission[];
  isSystem: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type RoleDocument = HydratedDocument<RoleRecord>;

export const ROLE_MODEL_NAME = 'Role';

export function validateRolePermissionsForCode(
  code: unknown,
  permissions: unknown
): boolean {
  if (!Array.isArray(permissions)) {
    return false;
  }

  const allowedForRole =
    typeof code === 'string' && code in ROLE_PERMISSIONS
      ? new Set<string>(ROLE_PERMISSIONS[code as Role])
      : null;

  for (const permission of permissions) {
    if (typeof permission !== 'string' || !KNOWN_PERMISSION_SET.has(permission)) {
      return false;
    }
    // Database role records can never grant permissions beyond approved shared definitions.
    if (allowedForRole !== null && !allowedForRole.has(permission)) {
      return false;
    }
  }

  if (code === 'admin') {
    const grantedSet = new Set<string>(permissions as string[]);
    for (const corePerm of CORE_ADMIN_PERMISSIONS) {
      if (!grantedSet.has(corePerm)) {
        return false;
      }
    }
  }

  return true;
}

export const roleSchema = new Schema<RoleRecord>(
  {
    code: {
      type: String,
      required: true,
      enum: ALL_ROLES,
      unique: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    permissions: {
      type: [String],
      required: true,
      enum: ALL_PERMISSIONS,
      default: [],
      set: (values: unknown) =>
        Array.isArray(values) ? Array.from(new Set(values)) : values,
      validate: {
        validator: function (this: unknown, permissions: string[]) {
          const ctx = this as
            | {
                code?: unknown;
                getQuery?: () => Record<string, unknown>;
              }
            | undefined;
          const code =
            ctx?.code !== undefined ? ctx.code : ctx?.getQuery?.()?.code;
          return validateRolePermissionsForCode(code, permissions);
        },
        message:
          'Role permissions must remain within approved shared definitions and preserve core admin permissions',
      },
    },
    isSystem: {
      type: Boolean,
      required: true,
      default: true,
    },
  },
  {
    collection: 'roles',
    timestamps: true,
  }
);

export function getRoleModel(
  connection: Connection = mongoose.connection
): Model<RoleRecord> {
  return (
    (connection.models[ROLE_MODEL_NAME] as Model<RoleRecord> | undefined) ??
    connection.model<RoleRecord>(ROLE_MODEL_NAME, roleSchema)
  );
}

/**
 * Resolves effective runtime permissions for a user's roles from the authoritative
 * MongoDB `roles` collection, strictly intersected with the approved shared
 * `ROLE_PERMISSIONS` ceilings (so DB records can never escalate privileges) while
 * always preserving `CORE_ADMIN_PERMISSIONS` for `'admin'`.
 *
 * If a role document has not been seeded yet in MongoDB, safely falls back to the
 * canonical shared `ROLE_PERMISSIONS[role]`.
 */
export async function resolveRuntimePermissionsForRoles(
  roles: readonly AssignableRole[],
  connection: Connection = mongoose.connection
): Promise<Permission[]> {
  if (roles.length === 0) {
    return [];
  }

  const uniqueRoles = Array.from(new Set(roles));
  const RoleModel = getRoleModel(connection);
  const dbRoles = await RoleModel.find({ code: { $in: uniqueRoles } })
    .select('code permissions')
    .lean()
    .exec();

  const dbRoleMap = new Map<string, readonly string[]>();
  for (const doc of dbRoles) {
    dbRoleMap.set(
      doc.code,
      Array.isArray(doc.permissions) ? doc.permissions : []
    );
  }

  const effective = new Set<Permission>();

  for (const role of uniqueRoles) {
    const ceilingList = ROLE_PERMISSIONS[role];
    const ceilingSet = new Set<Permission>(ceilingList);
    const dbPerms = dbRoleMap.get(role);

    if (dbPerms !== undefined) {
      for (const perm of dbPerms) {
        if (ceilingSet.has(perm as Permission)) {
          effective.add(perm as Permission);
        }
      }
      if (role === 'admin') {
        for (const corePerm of CORE_ADMIN_PERMISSIONS) {
          effective.add(corePerm);
        }
      }
    } else {
      for (const perm of ceilingList) {
        effective.add(perm);
      }
    }
  }

  return Array.from(effective);
}
