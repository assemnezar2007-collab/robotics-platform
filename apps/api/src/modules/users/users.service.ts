import mongoose, { Types, type Connection } from 'mongoose';
import {
  API_ERROR_CODES,
  ASSIGNABLE_ROLES,
  type AdminListUsersQueryDto,
  type AdminUpdateUserRequestDto,
  type AdminUpdateUserRolesRequestDto,
  type AdminUpdateUserStatusRequestDto,
  type AuthMessageResponseDto,
  type ChangePasswordRequestDto,
  type CreateAddressRequestDto,
  type PaginationMeta,
  type PublicUserDto,
  type SavedAddressDto,
  type UpdateAddressRequestDto,
  type UpdateProfileRequestDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  UnprocessableEntityError,
} from '../../errors/index.js';
import { hashPassword, verifyPassword } from '../../utils/crypto.js';
import { withTransaction } from '../../utils/transaction.js';
import { getAuditLogModel } from '../audit/audit-log.model.js';
import type { AuditService } from '../audit/audit.service.js';
import { getRefreshSessionModel } from '../auth/refresh-session.model.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import {
  ACTIVE_ADMIN_GUARD_ID,
  getSystemLockModel,
} from './system-lock.model.js';
import { toPublicUserDto, toSavedAddressDto } from './user.dto.js';
import { getUserModel, type UserAddressRecord } from './user.model.js';

const MAX_SAVED_ADDRESSES = 20;
const ASSIGNABLE_ROLE_SET = new Set<string>(ASSIGNABLE_ROLES);
const ADMIN_GUARD_TX_OPTIONS = {
  readConcern: { level: 'snapshot' as const },
  writeConcern: { w: 'majority' as const },
};

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 11000
  );
}

function escapeRegexLiteral(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseSortSpec(sort: AdminListUsersQueryDto['sort']): Record<string, 1 | -1> {
  if (sort.startsWith('-')) {
    return { [sort.slice(1)]: -1 };
  }
  return { [sort]: 1 };
}

export interface UsersServiceTestHooks {
  /**
   * Test-only synchronization hook invoked inside admin mutation transactions
   * right after establishing the snapshot and immediately before writing the
   * shared active-admin guard document. Ignored outside `NODE_ENV=test`.
   */
  onBeforeAdminGuardWrite?: (context: {
    operation: 'status' | 'roles';
    targetUserId: string;
    attempt: number;
  }) => Promise<void>;
}

export interface UsersServiceDeps {
  auditService: AuditService;
  connection?: Connection;
  isTest?: boolean;
  testHooks?: UsersServiceTestHooks;
}

export class UsersService {
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private readonly testHooks: UsersServiceTestHooks | undefined;
  private initPromise: Promise<void> | null = null;

  constructor(deps: UsersServiceDeps) {
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;
    // Never allow test synchronization hooks outside explicit test environments.
    this.testHooks = deps.isTest === true ? deps.testHooks : undefined;
  }

  private get UserModel() {
    return getUserModel(this.connection);
  }

  private get RefreshSessionModel() {
    return getRefreshSessionModel(this.connection);
  }

  private get SystemLockModel() {
    return getSystemLockModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = (async () => {
        await Promise.all([
          this.UserModel.init(),
          this.RefreshSessionModel.init(),
          this.SystemLockModel.init(),
          getAuditLogModel(this.connection).init(),
        ]);

        // Idempotently ensure the singleton active-admin serialization guard exists
        // before any multi-document transaction runs (safe under concurrent startup).
        try {
          await this.SystemLockModel.updateOne(
            { _id: ACTIVE_ADMIN_GUARD_ID },
            { $setOnInsert: { version: 0, updatedAt: new Date() } },
            { upsert: true }
          ).exec();
        } catch (error) {
          if (!isDuplicateKeyError(error)) {
            throw error;
          }
        }
      })().catch((err) => {
        this.initPromise = null;
        throw err;
      });
    }
    await this.initPromise;
  }

  async getUserContactSummary(
    userId: string
  ): Promise<{ email: string; fullName: string } | null> {
    await this.ensureModelsReady();
    const rec = await this.UserModel.findOne({
      _id: new Types.ObjectId(userId),
      deletedAt: null,
    })
      .select('email firstName lastName')
      .lean<{ email: string; firstName: string; lastName: string } | null>()
      .exec();
    if (!rec) return null;
    return {
      email: rec.email,
      fullName: `${rec.firstName} ${rec.lastName}`.trim(),
    };
  }

  async getTotalUsersCount(): Promise<number> {
    await this.ensureModelsReady();
    return this.UserModel.countDocuments({ deletedAt: null }).exec();
  }

  async countUsersCreatedBetween(from: Date, to: Date): Promise<number> {
    await this.ensureModelsReady();
    return this.UserModel.countDocuments({
      deletedAt: null,
      createdAt: { $gte: from, $lt: to },
    }).exec();
  }

  // --- Self-Service Profile & Password ---

  async updateOwnProfile(
    auth: AuthContext,
    dto: UpdateProfileRequestDto,
    meta: RequestMetadata = {}
  ): Promise<PublicUserDto> {
    await this.ensureModelsReady();

    // Explicit allowlist update — never spreads req.body into MongoDB updates.
    const setFields: Record<string, unknown> = {};
    const unsetFields: Record<string, 1> = {};

    if (dto.firstName !== undefined) setFields.firstName = dto.firstName;
    if (dto.lastName !== undefined) setFields.lastName = dto.lastName;
    if (dto.preferredLanguage !== undefined) {
      setFields.preferredLanguage = dto.preferredLanguage;
    }
    if (dto.phone !== undefined) {
      if (dto.phone === null) {
        unsetFields.phone = 1;
      } else {
        setFields.phone = dto.phone;
      }
    }
    if (dto.avatarUrl !== undefined) {
      if (dto.avatarUrl === null) {
        unsetFields.avatarUrl = 1;
      } else {
        setFields.avatarUrl = dto.avatarUrl;
      }
    }

    const updateDoc: Record<string, unknown> = {};
    if (Object.keys(setFields).length > 0) updateDoc.$set = setFields;
    if (Object.keys(unsetFields).length > 0) updateDoc.$unset = unsetFields;

    const updated = await this.UserModel.findOneAndUpdate(
      {
        _id: new Types.ObjectId(auth.userId),
        deletedAt: null,
        status: 'active',
      },
      updateDoc,
      { returnDocument: 'after', runValidators: true }
    )
      .lean()
      .exec();

    if (!updated) {
      throw new NotFoundError('User account not found');
    }

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'users.profile_updated',
      resourceType: 'user',
      resourceId: auth.userId,
      after: { updatedFields: Object.keys({ ...setFields, ...unsetFields }) },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return toPublicUserDto(updated);
  }

  async changeOwnPassword(
    auth: AuthContext,
    dto: ChangePasswordRequestDto,
    meta: RequestMetadata = {}
  ): Promise<AuthMessageResponseDto> {
    await this.ensureModelsReady();

    const userObjectId = new Types.ObjectId(auth.userId);
    const user = await this.UserModel.findOne({
      _id: userObjectId,
      deletedAt: null,
      status: 'active',
    })
      .select('+passwordHash')
      .exec();

    if (!user) {
      throw new NotFoundError('User account not found');
    }

    const matches = await verifyPassword(dto.currentPassword, user.passwordHash);
    if (!matches) {
      await this.auditService.record({
        actorId: userObjectId,
        actorRoles: auth.roles,
        action: 'auth.password_change_failed',
        resourceType: 'user',
        resourceId: userObjectId,
        after: { reason: 'incorrect_current_password' },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });
      throw new UnauthorizedError('Current password is incorrect');
    }

    // Hash new password OUTSIDE transaction.
    const newPasswordHash = await hashPassword(dto.newPassword);
    const expectedTokenVersion = user.tokenVersion;
    const now = new Date();

    await withTransaction<void>(
      async (session) => {
        // Optimistic concurrency guard prevents concurrent password-update races.
        const updated = await this.UserModel.findOneAndUpdate(
          {
            _id: userObjectId,
            deletedAt: null,
            status: 'active',
            tokenVersion: expectedTokenVersion,
          },
          {
            $set: { passwordHash: newPasswordHash },
            $inc: { tokenVersion: 1 },
          },
          { returnDocument: 'after', session }
        ).exec();

        if (!updated) {
          throw new ConflictError(
            'Password change conflicted with a concurrent security update; please retry',
            API_ERROR_CODES.INVALID_STATE_TRANSITION
          );
        }

        await this.RefreshSessionModel.updateMany(
          { userId: userObjectId, revokedAt: null },
          { $set: { revokedAt: now, revokedReason: 'password_change' } },
          { session }
        ).exec();

        await this.auditService.record({
          actorId: userObjectId,
          actorRoles: updated.roles,
          action: 'auth.password_changed',
          resourceType: 'user',
          resourceId: userObjectId,
          ipAddress: meta.ipAddress ?? null,
          requestId: meta.requestId ?? null,
          session,
        });
      },
      { connection: this.connection }
    );

    return {
      message: 'Password updated successfully. Please sign in again.',
    };
  }

  // --- Self-Service Saved Addresses (strict ownership via auth.userId) ---

  async listOwnAddresses(auth: AuthContext): Promise<SavedAddressDto[]> {
    const user = await this.UserModel.findOne({
      _id: new Types.ObjectId(auth.userId),
      deletedAt: null,
    })
      .select('addresses')
      .lean()
      .exec();

    if (!user) {
      throw new NotFoundError('User account not found');
    }

    return (user.addresses ?? []).map(toSavedAddressDto);
  }

  async getOwnAddress(
    auth: AuthContext,
    addrId: string
  ): Promise<SavedAddressDto> {
    const user = await this.UserModel.findOne({
      _id: new Types.ObjectId(auth.userId),
      deletedAt: null,
    })
      .select('addresses')
      .lean()
      .exec();

    if (!user) {
      throw new NotFoundError('User account not found');
    }

    const found = (user.addresses ?? []).find(
      (addr) => addr._id?.toString() === addrId
    );
    if (!found) {
      throw new NotFoundError('Saved address not found');
    }

    return toSavedAddressDto(found);
  }

  async createOwnAddress(
    auth: AuthContext,
    dto: CreateAddressRequestDto
  ): Promise<SavedAddressDto> {
    await this.ensureModelsReady();

    const userObjectId = new Types.ObjectId(auth.userId);
    const newAddrId = new Types.ObjectId();

    return withTransaction<SavedAddressDto>(
      async (session) => {
        const user = await this.UserModel.findOne({
          _id: userObjectId,
          deletedAt: null,
          status: 'active',
        })
          .session(session)
          .exec();

        if (!user) {
          throw new NotFoundError('User account not found');
        }

        if (user.addresses.length >= MAX_SAVED_ADDRESSES) {
          throw new UnprocessableEntityError(
            `Maximum of ${MAX_SAVED_ADDRESSES} saved addresses reached`
          );
        }

        const shouldBeDefault =
          user.addresses.length === 0 || dto.isDefault === true;

        if (shouldBeDefault) {
          for (const existing of user.addresses) {
            existing.isDefault = false;
          }
        }

        const newAddress: UserAddressRecord = {
          _id: newAddrId,
          label: dto.label,
          recipientName: dto.recipientName,
          phone: dto.phone,
          line1: dto.line1,
          ...(dto.line2 !== undefined ? { line2: dto.line2 } : {}),
          city: dto.city,
          state: dto.state,
          ...(dto.postalCode !== undefined ? { postalCode: dto.postalCode } : {}),
          country: dto.country,
          isDefault: shouldBeDefault,
        };

        user.addresses.push(newAddress);
        await user.save({ session });

        const saved = user.addresses.find(
          (addr) => addr._id?.toString() === newAddrId.toString()
        );
        if (!saved) {
          throw new Error('Failed to save address');
        }

        return toSavedAddressDto(saved);
      },
      { connection: this.connection }
    );
  }

  async updateOwnAddress(
    auth: AuthContext,
    addrId: string,
    dto: UpdateAddressRequestDto
  ): Promise<SavedAddressDto> {
    await this.ensureModelsReady();

    const userObjectId = new Types.ObjectId(auth.userId);

    return withTransaction<SavedAddressDto>(
      async (session) => {
        const user = await this.UserModel.findOne({
          _id: userObjectId,
          deletedAt: null,
          status: 'active',
        })
          .session(session)
          .exec();

        if (!user) {
          throw new NotFoundError('User account not found');
        }

        const target = user.addresses.find(
          (addr) => addr._id?.toString() === addrId
        );
        if (!target) {
          throw new NotFoundError('Saved address not found');
        }

        if (dto.label !== undefined) target.label = dto.label;
        if (dto.recipientName !== undefined) {
          target.recipientName = dto.recipientName;
        }
        if (dto.phone !== undefined) target.phone = dto.phone;
        if (dto.line1 !== undefined) target.line1 = dto.line1;
        if (dto.line2 !== undefined) target.line2 = dto.line2;
        if (dto.city !== undefined) target.city = dto.city;
        if (dto.state !== undefined) target.state = dto.state;
        if (dto.postalCode !== undefined) target.postalCode = dto.postalCode;
        if (dto.country !== undefined) target.country = dto.country;

        if (dto.isDefault === true) {
          for (const addr of user.addresses) {
            addr.isDefault = addr._id?.toString() === addrId;
          }
        } else if (dto.isDefault === false && target.isDefault) {
          // Maintain single-default invariant: if another address exists, promote it;
          // otherwise keep the sole address as default.
          const fallback = user.addresses.find(
            (addr) => addr._id?.toString() !== addrId
          );
          if (fallback) {
            target.isDefault = false;
            fallback.isDefault = true;
          }
        }

        await user.save({ session });
        return toSavedAddressDto(target);
      },
      { connection: this.connection }
    );
  }

  async deleteOwnAddress(
    auth: AuthContext,
    addrId: string
  ): Promise<AuthMessageResponseDto> {
    await this.ensureModelsReady();

    const userObjectId = new Types.ObjectId(auth.userId);

    await withTransaction<void>(
      async (session) => {
        const user = await this.UserModel.findOne({
          _id: userObjectId,
          deletedAt: null,
          status: 'active',
        })
          .session(session)
          .exec();

        if (!user) {
          throw new NotFoundError('User account not found');
        }

        const index = user.addresses.findIndex(
          (addr) => addr._id?.toString() === addrId
        );
        if (index === -1) {
          throw new NotFoundError('Saved address not found');
        }

        const wasDefault = user.addresses[index]?.isDefault === true;
        user.addresses.splice(index, 1);

        if (wasDefault && user.addresses.length > 0 && user.addresses[0]) {
          for (const addr of user.addresses) {
            addr.isDefault = false;
          }
          user.addresses[0].isDefault = true;
        }

        await user.save({ session });
      },
      { connection: this.connection }
    );

    return { message: 'Address removed successfully.' };
  }

  // --- Administrative User Management ---

  async adminListUsers(query: AdminListUsersQueryDto): Promise<{
    items: PublicUserDto[];
    pagination: PaginationMeta;
  }> {
    const filter: Record<string, unknown> = { deletedAt: null };
    if (query.role) {
      filter.roles = query.role;
    }
    if (query.status) {
      filter.status = query.status;
    }
    if (query.q) {
      const escaped = escapeRegexLiteral(query.q);
      const regex = new RegExp(escaped, 'i');
      filter.$or = [
        { email: regex },
        { firstName: regex },
        { lastName: regex },
      ];
    }

    const skip = (query.page - 1) * query.limit;

    const [docs, total] = await Promise.all([
      this.UserModel.find(filter)
        .sort(parseSortSpec(query.sort))
        .skip(skip)
        .limit(query.limit)
        .lean()
        .exec(),
      this.UserModel.countDocuments(filter).exec(),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / query.limit));

    return {
      items: docs.map(toPublicUserDto),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
        hasNext: query.page < totalPages,
        hasPrev: query.page > 1,
      },
    };
  }

  async adminGetUserById(
    targetUserId: string
  ): Promise<PublicUserDto & { addresses: SavedAddressDto[] }> {
    const user = await this.UserModel.findOne({
      _id: new Types.ObjectId(targetUserId),
      deletedAt: null,
    })
      .lean()
      .exec();

    if (!user) {
      throw new NotFoundError('User account not found');
    }

    return {
      ...toPublicUserDto(user),
      addresses: (user.addresses ?? []).map(toSavedAddressDto),
    };
  }

  async adminUpdateUser(
    actor: AuthContext,
    targetUserId: string,
    dto: AdminUpdateUserRequestDto,
    meta: RequestMetadata = {}
  ): Promise<PublicUserDto> {
    await this.ensureModelsReady();

    const targetObjectId = new Types.ObjectId(targetUserId);

    return withTransaction<PublicUserDto>(
      async (session) => {
        const existing = await this.UserModel.findOne({
          _id: targetObjectId,
          deletedAt: null,
        })
          .session(session)
          .exec();

        if (!existing) {
          throw new NotFoundError('User account not found');
        }

        const before = {
          firstName: existing.firstName,
          lastName: existing.lastName,
          phone: existing.phone ?? null,
          preferredLanguage: existing.preferredLanguage,
        };

        if (dto.firstName !== undefined) existing.firstName = dto.firstName;
        if (dto.lastName !== undefined) existing.lastName = dto.lastName;
        if (dto.preferredLanguage !== undefined) {
          existing.preferredLanguage = dto.preferredLanguage;
        }
        if (dto.phone !== undefined) {
          if (dto.phone === null) {
            existing.set('phone', undefined);
          } else {
            existing.phone = dto.phone;
          }
        }

        await existing.save({ session });

        const after = {
          firstName: existing.firstName,
          lastName: existing.lastName,
          phone: existing.phone ?? null,
          preferredLanguage: existing.preferredLanguage,
        };

        await this.auditService.record({
          actorId: actor.userId,
          actorRoles: actor.roles,
          action: 'users.admin_update',
          resourceType: 'user',
          resourceId: existing._id,
          before,
          after,
          ipAddress: meta.ipAddress ?? null,
          requestId: meta.requestId ?? null,
          session,
        });

        return toPublicUserDto(existing);
      },
      { connection: this.connection }
    );
  }

  async adminUpdateUserStatus(
    actor: AuthContext,
    targetUserId: string,
    dto: AdminUpdateUserStatusRequestDto,
    meta: RequestMetadata = {}
  ): Promise<PublicUserDto> {
    await this.ensureModelsReady();

    if (actor.userId === targetUserId && dto.status === 'suspended') {
      throw new UnprocessableEntityError(
        'Administrators cannot suspend their own account'
      );
    }

    const targetObjectId = new Types.ObjectId(targetUserId);
    const now = new Date();
    let attempt = 0;

    return withTransaction<PublicUserDto>(
      async (session) => {
        attempt += 1;

        if (dto.status === 'suspended') {
          // Establish transaction snapshot and serialize all concurrent mutations
          // that could reduce the count of eligible active administrators.
          await this.SystemLockModel.findById(ACTIVE_ADMIN_GUARD_ID)
            .session(session)
            .lean()
            .exec();

          if (this.testHooks?.onBeforeAdminGuardWrite) {
            await this.testHooks.onBeforeAdminGuardWrite({
              operation: 'status',
              targetUserId,
              attempt,
            });
          }

          const guardDoc = await this.SystemLockModel.findOneAndUpdate(
            { _id: ACTIVE_ADMIN_GUARD_ID },
            { $inc: { version: 1 }, $set: { updatedAt: now } },
            { returnDocument: 'after', session }
          ).exec();

          if (guardDoc === null) {
            throw new Error(
              'Active administrator serialization guard could not be acquired'
            );
          }
        }

        const target = await this.UserModel.findOne({
          _id: targetObjectId,
          deletedAt: null,
        })
          .session(session)
          .exec();

        if (!target) {
          throw new NotFoundError('User account not found');
        }

        if (dto.status === 'active' && !target.isEmailVerified) {
          throw new UnprocessableEntityError(
            'Cannot activate an account before email verification is completed'
          );
        }

        if (
          dto.status === 'suspended' &&
          target.roles.includes('admin') &&
          target.status === 'active' &&
          target.isEmailVerified === true
        ) {
          const otherActiveAdmins = await this.UserModel.countDocuments({
            _id: { $ne: targetObjectId },
            roles: 'admin',
            status: 'active',
            isEmailVerified: true,
            deletedAt: null,
          })
            .session(session)
            .exec();

          if (otherActiveAdmins < 1) {
            throw new UnprocessableEntityError(
              'Cannot suspend the last active administrator'
            );
          }
        }

        const previousStatus = target.status;
        target.status = dto.status;

        if (dto.status === 'suspended') {
          target.tokenVersion += 1;
          await this.RefreshSessionModel.updateMany(
            { userId: targetObjectId, revokedAt: null },
            { $set: { revokedAt: now, revokedReason: 'account_suspended' } },
            { session }
          ).exec();
        }

        await target.save({ session });

        await this.auditService.record({
          actorId: actor.userId,
          actorRoles: actor.roles,
          action: 'users.status_update',
          resourceType: 'user',
          resourceId: target._id,
          before: { status: previousStatus },
          after: {
            status: target.status,
            ...(dto.reason !== undefined ? { reason: dto.reason } : {}),
          },
          ipAddress: meta.ipAddress ?? null,
          requestId: meta.requestId ?? null,
          session,
        });

        return toPublicUserDto(target);
      },
      {
        connection: this.connection,
        transactionOptions: ADMIN_GUARD_TX_OPTIONS,
      }
    );
  }

  async adminUpdateUserRoles(
    actor: AuthContext,
    targetUserId: string,
    dto: AdminUpdateUserRolesRequestDto,
    meta: RequestMetadata = {}
  ): Promise<PublicUserDto> {
    await this.ensureModelsReady();

    const nextRoles = Array.from(new Set(dto.roles));
    if (
      nextRoles.length === 0 ||
      nextRoles.some((r) => !ASSIGNABLE_ROLE_SET.has(r))
    ) {
      throw new UnprocessableEntityError('Invalid role assignment');
    }

    if (actor.userId === targetUserId && !nextRoles.includes('admin')) {
      throw new UnprocessableEntityError(
        'Administrators cannot remove their own admin role'
      );
    }

    const targetObjectId = new Types.ObjectId(targetUserId);
    const now = new Date();
    let attempt = 0;

    return withTransaction<PublicUserDto>(
      async (session) => {
        attempt += 1;

        if (!nextRoles.includes('admin')) {
          // Establish transaction snapshot and serialize all concurrent mutations
          // that could remove the last eligible active administrator.
          await this.SystemLockModel.findById(ACTIVE_ADMIN_GUARD_ID)
            .session(session)
            .lean()
            .exec();

          if (this.testHooks?.onBeforeAdminGuardWrite) {
            await this.testHooks.onBeforeAdminGuardWrite({
              operation: 'roles',
              targetUserId,
              attempt,
            });
          }

          const guardDoc = await this.SystemLockModel.findOneAndUpdate(
            { _id: ACTIVE_ADMIN_GUARD_ID },
            { $inc: { version: 1 }, $set: { updatedAt: now } },
            { returnDocument: 'after', session }
          ).exec();

          if (guardDoc === null) {
            throw new Error(
              'Active administrator serialization guard could not be acquired'
            );
          }
        }

        const target = await this.UserModel.findOne({
          _id: targetObjectId,
          deletedAt: null,
        })
          .session(session)
          .exec();

        if (!target) {
          throw new NotFoundError('User account not found');
        }

        const removingAdmin =
          target.roles.includes('admin') && !nextRoles.includes('admin');
        if (
          removingAdmin &&
          target.status === 'active' &&
          target.isEmailVerified === true
        ) {
          const otherActiveAdmins = await this.UserModel.countDocuments({
            _id: { $ne: targetObjectId },
            roles: 'admin',
            status: 'active',
            isEmailVerified: true,
            deletedAt: null,
          })
            .session(session)
            .exec();

          if (otherActiveAdmins < 1) {
            throw new UnprocessableEntityError(
              'Cannot remove admin role from the last active administrator'
            );
          }
        }

        const previousRoles = [...target.roles];
        target.roles = nextRoles;
        target.tokenVersion += 1;

        await target.save({ session });

        await this.RefreshSessionModel.updateMany(
          { userId: targetObjectId, revokedAt: null },
          { $set: { revokedAt: now, revokedReason: 'role_change' } },
          { session }
        ).exec();

        await this.auditService.record({
          actorId: actor.userId,
          actorRoles: actor.roles,
          action: 'roles.assign',
          resourceType: 'user',
          resourceId: target._id,
          before: { roles: previousRoles },
          after: { roles: nextRoles },
          ipAddress: meta.ipAddress ?? null,
          requestId: meta.requestId ?? null,
          session,
        });

        return toPublicUserDto(target);
      },
      {
        connection: this.connection,
        transactionOptions: ADMIN_GUARD_TX_OPTIONS,
      }
    );
  }
}
