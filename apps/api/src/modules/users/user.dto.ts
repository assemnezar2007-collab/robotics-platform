import {
  resolveEffectivePermissions,
  type AuthUserMeDto,
  type Permission,
  type PublicUserDto,
  type SavedAddressDto,
} from '@robotics-platform/shared';
import type { UserAddressRecord, UserRecord } from './user.model.js';

type UserLike = Pick<
  UserRecord,
  | 'email'
  | 'firstName'
  | 'lastName'
  | 'avatarUrl'
  | 'phone'
  | 'roles'
  | 'preferredLanguage'
  | 'status'
  | 'isEmailVerified'
  | 'lastLoginAt'
  | 'createdAt'
  | 'updatedAt'
> & {
  _id: { toString(): string };
  addresses?: readonly UserAddressRecord[];
};

function toIsoString(date: Date | string): string {
  return date instanceof Date ? date.toISOString() : new Date(date).toISOString();
}

export function toSavedAddressDto(address: UserAddressRecord): SavedAddressDto {
  return {
    id: address._id ? address._id.toString() : '',
    label: address.label,
    recipientName: address.recipientName,
    phone: address.phone,
    line1: address.line1,
    ...(address.line2 !== undefined && address.line2.length > 0
      ? { line2: address.line2 }
      : {}),
    city: address.city,
    state: address.state,
    ...(address.postalCode !== undefined && address.postalCode.length > 0
      ? { postalCode: address.postalCode }
      : {}),
    country: address.country,
    isDefault: address.isDefault,
  };
}

/**
 * Explicit allowlist serializer for PublicUserDto.
 * Strictly excludes passwordHash, tokenVersion, deletedAt, and internal metadata.
 */
export function toPublicUserDto(user: UserLike): PublicUserDto {
  return {
    id: user._id.toString(),
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    ...(user.avatarUrl !== undefined && user.avatarUrl.length > 0
      ? { avatarUrl: user.avatarUrl }
      : {}),
    ...(user.phone !== undefined && user.phone.length > 0
      ? { phone: user.phone }
      : {}),
    roles: [...user.roles],
    preferredLanguage: user.preferredLanguage,
    status: user.status,
    isEmailVerified: user.isEmailVerified,
    lastLoginAt: user.lastLoginAt ? toIsoString(user.lastLoginAt) : null,
    createdAt: toIsoString(user.createdAt),
    updatedAt: toIsoString(user.updatedAt),
  };
}

export function toAuthUserMeDto(
  user: UserLike,
  effectivePermissions?: readonly Permission[]
): AuthUserMeDto {
  const publicUser = toPublicUserDto(user);
  return {
    ...publicUser,
    permissions: effectivePermissions
      ? [...effectivePermissions]
      : resolveEffectivePermissions(publicUser.roles),
    addresses: (user.addresses ?? []).map(toSavedAddressDto),
  };
}
