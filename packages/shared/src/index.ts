export const PLATFORM_NAME = 'Robotics Platform' as const;

export const SERVICE_HEALTH_STATUS = {
  OK: 'ok',
  DEGRADED: 'degraded',
} as const;

export type ServiceHealthStatus =
  (typeof SERVICE_HEALTH_STATUS)[keyof typeof SERVICE_HEALTH_STATUS];

export interface HealthCheckResponse {
  status: ServiceHealthStatus;
  service: string;
  timestamp: string;
}

export type DependencyHealthState = 'up' | 'down';

export interface ReadinessCheckResponse extends HealthCheckResponse {
  checks: {
    mongodb: DependencyHealthState;
    redis: DependencyHealthState;
  };
}

export {
  API_ERROR_CODES,
  type ApiErrorCode,
  type ApiErrorDetail,
  type ApiErrorPayload,
  type ApiErrorResponse,
  type ApiResponse,
  type ApiResponseMeta,
  type ApiSuccessResponse,
  type PaginationMeta,
} from './types/api.types.js';

export {
  ALL_PERMISSIONS,
  ALL_ROLES,
  ASSIGNABLE_ROLES,
  CORE_ADMIN_PERMISSIONS,
  DEFAULT_USER_ROLES,
  PERMISSIONS,
  PREFERRED_LANGUAGES,
  ROLE_PERMISSIONS,
  USER_STATUSES,
  resolveEffectivePermissions,
  type AssignableRole,
  type Permission,
  type PreferredLanguage,
  type Role,
  type UserStatus,
} from './constants/roles.js';

export {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  accessTokenMetadataSchema,
  assignableRoleSchema,
  authMessageResponseSchema,
  authSessionResponseSchema,
  authUserMeSchema,
  changePasswordRequestSchema,
  emailSchema,
  forgotPasswordRequestSchema,
  loginPasswordSchema,
  loginRequestSchema,
  opaqueTokenSchema,
  passwordPolicySchema,
  permissionSchema,
  personNameSchema,
  phoneSchema,
  preferredLanguageSchema,
  publicUserSchema,
  registerRequestSchema,
  resendVerificationRequestSchema,
  resetPasswordRequestSchema,
  roleSchema,
  savedAddressSchema,
  userStatusSchema,
  verifyEmailRequestSchema,
  type AccessTokenMetadataDto,
  type AuthMessageResponseDto,
  type AuthSessionResponseDto,
  type AuthUserMeDto,
  type ChangePasswordRequestDto,
  type ForgotPasswordRequestDto,
  type LoginRequestDto,
  type PublicUserDto,
  type RegisterRequestDto,
  type ResendVerificationRequestDto,
  type ResetPasswordRequestDto,
  type SavedAddressDto,
  type VerifyEmailRequestDto,
} from './schemas/auth.schema.js';

export {
  adminListAuditLogsQuerySchema,
  adminListUsersQuerySchema,
  adminUpdateRolePermissionsRequestSchema,
  adminUpdateUserRequestSchema,
  adminUpdateUserRolesRequestSchema,
  adminUpdateUserStatusRequestSchema,
  auditLogResponseSchema,
  createAddressRequestSchema,
  objectIdParamSchema,
  roleCodeParamSchema,
  roleResponseSchema,
  updateAddressRequestSchema,
  updateProfileRequestSchema,
  type AdminListAuditLogsQueryDto,
  type AdminListUsersQueryDto,
  type AdminUpdateRolePermissionsRequestDto,
  type AdminUpdateUserRequestDto,
  type AdminUpdateUserRolesRequestDto,
  type AdminUpdateUserStatusRequestDto,
  type AuditLogResponseDto,
  type CreateAddressRequestDto,
  type RoleResponseDto,
  type UpdateAddressRequestDto,
  type UpdateProfileRequestDto,
} from './schemas/user.schema.js';
