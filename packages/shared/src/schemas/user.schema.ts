import { z } from 'zod';
import {
  assignableRoleSchema,
  permissionSchema,
  personNameSchema,
  phoneSchema,
  preferredLanguageSchema,
  roleSchema,
  userStatusSchema,
} from './auth.schema.js';

export const objectIdParamSchema = z
  .string()
  .trim()
  .regex(/^[a-fA-F0-9]{24}$/, 'Invalid resource identifier');

// --- Self-Service Profile & Address Schemas ---

export const updateProfileRequestSchema = z
  .object({
    firstName: personNameSchema.optional(),
    lastName: personNameSchema.optional(),
    phone: phoneSchema.nullable().optional(),
    avatarUrl: z
      .string()
      .trim()
      .url('Avatar URL must be a valid URL')
      .max(2048)
      .refine(
        (url) => url.startsWith('https://') || url.startsWith('http://'),
        'Avatar URL must use http:// or https://'
      )
      .nullable()
      .optional(),
    preferredLanguage: preferredLanguageSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one profile field must be provided',
  });

export type UpdateProfileRequestDto = z.infer<typeof updateProfileRequestSchema>;

export const createAddressRequestSchema = z
  .object({
    label: z.string().trim().min(1, 'Label is required').max(60),
    recipientName: personNameSchema,
    phone: phoneSchema,
    line1: z.string().trim().min(1, 'Address line 1 is required').max(200),
    line2: z.string().trim().max(200).optional(),
    city: z.string().trim().min(1, 'City is required').max(100),
    state: z.string().trim().min(1, 'State is required').max(100),
    postalCode: z.string().trim().max(20).optional(),
    country: z.string().trim().min(2, 'Country is required').max(100),
    isDefault: z.boolean().optional(),
  })
  .strict();

export type CreateAddressRequestDto = z.infer<typeof createAddressRequestSchema>;

export const updateAddressRequestSchema = createAddressRequestSchema
  .partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one address field must be provided',
  });

export type UpdateAddressRequestDto = z.infer<typeof updateAddressRequestSchema>;

// --- Admin User Management Schemas ---

const USER_SORT_OPTIONS = [
  'createdAt',
  '-createdAt',
  'email',
  '-email',
  'firstName',
  '-firstName',
] as const;

export const adminListUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().min(1).max(100).optional(),
  role: assignableRoleSchema.optional(),
  status: userStatusSchema.optional(),
  sort: z.enum(USER_SORT_OPTIONS).default('-createdAt'),
});

export type AdminListUsersQueryDto = z.infer<typeof adminListUsersQuerySchema>;

export const adminUpdateUserRequestSchema = z
  .object({
    firstName: personNameSchema.optional(),
    lastName: personNameSchema.optional(),
    phone: phoneSchema.nullable().optional(),
    preferredLanguage: preferredLanguageSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one editable user field must be provided',
  });

export type AdminUpdateUserRequestDto = z.infer<
  typeof adminUpdateUserRequestSchema
>;

export const adminUpdateUserStatusRequestSchema = z
  .object({
    status: z.enum(['active', 'suspended']),
    reason: z.string().trim().min(1).max(300).optional(),
  })
  .strict();

export type AdminUpdateUserStatusRequestDto = z.infer<
  typeof adminUpdateUserStatusRequestSchema
>;

export const adminUpdateUserRolesRequestSchema = z
  .object({
    roles: z.array(assignableRoleSchema).min(1, 'At least one role is required'),
  })
  .strict();

export type AdminUpdateUserRolesRequestDto = z.infer<
  typeof adminUpdateUserRolesRequestSchema
>;

// --- Role & Audit Admin Schemas ---

export const roleCodeParamSchema = z.object({
  code: roleSchema,
});

export const adminUpdateRolePermissionsRequestSchema = z
  .object({
    permissions: z.array(permissionSchema),
  })
  .strict();

export type AdminUpdateRolePermissionsRequestDto = z.infer<
  typeof adminUpdateRolePermissionsRequestSchema
>;

export const roleResponseSchema = z
  .object({
    id: z.string().min(1),
    code: roleSchema,
    name: z.string().min(1),
    description: z.string(),
    permissions: z.array(permissionSchema),
    isSystem: z.boolean(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type RoleResponseDto = z.infer<typeof roleResponseSchema>;

export const adminListAuditLogsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  action: z.string().trim().min(1).max(100).optional(),
  actorId: objectIdParamSchema.optional(),
  resourceType: z.string().trim().min(1).max(60).optional(),
  resourceId: z.string().trim().min(1).max(128).optional(),
});

export type AdminListAuditLogsQueryDto = z.infer<
  typeof adminListAuditLogsQuerySchema
>;

export const auditLogResponseSchema = z
  .object({
    id: z.string().min(1),
    actorId: z.string().nullable(),
    actorRoles: z.array(roleSchema),
    action: z.string().min(1),
    resourceType: z.string().min(1),
    resourceId: z.string().nullable(),
    before: z.record(z.string(), z.unknown()).nullable(),
    after: z.record(z.string(), z.unknown()).nullable(),
    ipAddress: z.string().nullable(),
    requestId: z.string().nullable(),
    createdAt: z.string().datetime(),
  })
  .strict();

export type AuditLogResponseDto = z.infer<typeof auditLogResponseSchema>;
