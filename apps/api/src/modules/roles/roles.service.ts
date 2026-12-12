import mongoose, { type Connection } from 'mongoose';
import type {
  AdminUpdateRolePermissionsRequestDto,
  Role,
  RoleResponseDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  NotFoundError,
  UnprocessableEntityError,
} from '../../errors/index.js';
import { withTransaction } from '../../utils/transaction.js';
import { getAuditLogModel } from '../audit/audit-log.model.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import { getRefreshSessionModel } from '../auth/refresh-session.model.js';
import { getUserModel } from '../users/user.model.js';
import {
  getRoleModel,
  validateRolePermissionsForCode,
  type RoleRecord,
} from './role.model.js';

function toRoleResponseDto(
  role: RoleRecord & { _id: { toString(): string } }
): RoleResponseDto {
  return {
    id: role._id.toString(),
    code: role.code,
    name: role.name,
    description: role.description,
    permissions: [...role.permissions],
    isSystem: role.isSystem,
    createdAt:
      role.createdAt instanceof Date
        ? role.createdAt.toISOString()
        : new Date(role.createdAt).toISOString(),
    updatedAt:
      role.updatedAt instanceof Date
        ? role.updatedAt.toISOString()
        : new Date(role.updatedAt).toISOString(),
  };
}

export interface RolesServiceDeps {
  auditService: AuditService;
  connection?: Connection;
}

export class RolesService {
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private initPromise: Promise<void> | null = null;

  constructor(deps: RolesServiceDeps) {
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;
  }

  private get RoleModel() {
    return getRoleModel(this.connection);
  }

  private get UserModel() {
    return getUserModel(this.connection);
  }

  private get RefreshSessionModel() {
    return getRefreshSessionModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = Promise.all([
        this.RoleModel.init(),
        this.UserModel.init(),
        this.RefreshSessionModel.init(),
        getAuditLogModel(this.connection).init(),
      ])
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  async listRoles(): Promise<RoleResponseDto[]> {
    const roles = await this.RoleModel.find({}).sort({ code: 1 }).lean().exec();
    return roles.map(toRoleResponseDto);
  }

  async updateRolePermissions(
    actor: AuthContext,
    roleCode: Role,
    dto: AdminUpdateRolePermissionsRequestDto,
    meta: RequestMetadata = {}
  ): Promise<RoleResponseDto> {
    await this.ensureModelsReady();

    const dedupedPermissions = Array.from(new Set(dto.permissions));

    if (!validateRolePermissionsForCode(roleCode, dedupedPermissions)) {
      throw new UnprocessableEntityError(
        'Requested permissions exceed approved shared definitions or remove mandatory admin permissions'
      );
    }

    const now = new Date();

    return withTransaction<RoleResponseDto>(
      async (session) => {
        const role = await this.RoleModel.findOne({ code: roleCode })
          .session(session)
          .exec();

        if (!role) {
          throw new NotFoundError('Role not found');
        }

        const previousPermissions = [...role.permissions];
        const nextPermSet = new Set<string>(dedupedPermissions);
        const removedPermissions = previousPermissions.filter(
          (perm) => !nextPermSet.has(perm)
        );

        role.permissions = dedupedPermissions;
        await role.save({ session });

        let invalidatedUserCount = 0;
        if (removedPermissions.length > 0 && roleCode !== 'guest') {
          const affectedUsers = await this.UserModel.find({
            roles: roleCode,
            deletedAt: null,
          })
            .select('_id')
            .session(session)
            .lean()
            .exec();

          if (affectedUsers.length > 0) {
            const affectedUserIds = affectedUsers.map((u) => u._id);
            invalidatedUserCount = affectedUserIds.length;

            await this.UserModel.updateMany(
              { _id: { $in: affectedUserIds } },
              { $inc: { tokenVersion: 1 } },
              { session }
            ).exec();

            await this.RefreshSessionModel.updateMany(
              { userId: { $in: affectedUserIds }, revokedAt: null },
              { $set: { revokedAt: now, revokedReason: 'role_change' } },
              { session }
            ).exec();
          }
        }

        await this.auditService.record({
          actorId: actor.userId,
          actorRoles: actor.roles,
          action: 'roles.permissions_update',
          resourceType: 'role',
          resourceId: role.code,
          before: { permissions: previousPermissions },
          after: {
            permissions: [...role.permissions],
            ...(invalidatedUserCount > 0 ? { invalidatedUserCount } : {}),
          },
          ipAddress: meta.ipAddress ?? null,
          requestId: meta.requestId ?? null,
          session,
        });

        return toRoleResponseDto(role);
      },
      { connection: this.connection }
    );
  }
}
