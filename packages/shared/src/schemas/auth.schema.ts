import { z } from 'zod';
import {
  ALL_PERMISSIONS,
  ALL_ROLES,
  ASSIGNABLE_ROLES,
  PREFERRED_LANGUAGES,
  USER_STATUSES,
} from '../constants/roles.js';

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export const roleSchema = z.enum(ALL_ROLES);
export const assignableRoleSchema = z.enum(ASSIGNABLE_ROLES);
export const permissionSchema = z.enum(ALL_PERMISSIONS);
export const userStatusSchema = z.enum(USER_STATUSES);
export const preferredLanguageSchema = z.enum(PREFERRED_LANGUAGES);

export const emailSchema = z
  .string()
  .trim()
  .min(3, 'Email is required')
  .max(254, 'Email must be at most 254 characters')
  .email('Invalid email address')
  .transform((value) => value.toLowerCase());

export const passwordPolicySchema = z
  .string()
  .min(
    PASSWORD_MIN_LENGTH,
    `Password must be at least ${PASSWORD_MIN_LENGTH} characters`
  )
  .max(
    PASSWORD_MAX_LENGTH,
    `Password must be at most ${PASSWORD_MAX_LENGTH} characters`
  )
  .regex(/[a-z]/, 'Password must include at least one lowercase letter')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
  .regex(/\d/, 'Password must include at least one digit');

export const loginPasswordSchema = z
  .string()
  .min(1, 'Password is required')
  .max(
    PASSWORD_MAX_LENGTH,
    `Password must be at most ${PASSWORD_MAX_LENGTH} characters`
  );

export const personNameSchema = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(80, 'Name must be at most 80 characters');

export const phoneSchema = z
  .string()
  .trim()
  .min(7, 'Phone number is too short')
  .max(20, 'Phone number is too long')
  .regex(/^[+\d][\d\s-]{6,19}$/, 'Invalid phone number format');

export const opaqueTokenSchema = z
  .string()
  .trim()
  .min(16, 'Token is invalid')
  .max(512, 'Token is invalid');

// --- Authentication Request DTOs ---

export const registerRequestSchema = z
  .object({
    email: emailSchema,
    password: passwordPolicySchema,
    firstName: personNameSchema,
    lastName: personNameSchema,
    preferredLanguage: preferredLanguageSchema.default('ar'),
  })
  .strict();

export type RegisterRequestDto = z.infer<typeof registerRequestSchema>;

export const loginRequestSchema = z
  .object({
    email: emailSchema,
    password: loginPasswordSchema,
  })
  .strict();

export type LoginRequestDto = z.infer<typeof loginRequestSchema>;

export const verifyEmailRequestSchema = z
  .object({
    token: opaqueTokenSchema,
  })
  .strict();

export type VerifyEmailRequestDto = z.infer<typeof verifyEmailRequestSchema>;

export const resendVerificationRequestSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

export type ResendVerificationRequestDto = z.infer<
  typeof resendVerificationRequestSchema
>;

export const forgotPasswordRequestSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

export type ForgotPasswordRequestDto = z.infer<
  typeof forgotPasswordRequestSchema
>;

export const resetPasswordRequestSchema = z
  .object({
    token: opaqueTokenSchema,
    newPassword: passwordPolicySchema,
  })
  .strict();

export type ResetPasswordRequestDto = z.infer<
  typeof resetPasswordRequestSchema
>;

export const changePasswordRequestSchema = z
  .object({
    currentPassword: loginPasswordSchema,
    newPassword: passwordPolicySchema,
  })
  .strict()
  .refine((data) => data.currentPassword !== data.newPassword, {
    path: ['newPassword'],
    message: 'New password must differ from current password',
  });

export type ChangePasswordRequestDto = z.infer<
  typeof changePasswordRequestSchema
>;

// --- Identity, Address & Public User DTOs ---

export const savedAddressSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().trim().min(1).max(60),
    recipientName: personNameSchema,
    phone: phoneSchema,
    line1: z.string().trim().min(1).max(200),
    line2: z.string().trim().max(200).optional(),
    city: z.string().trim().min(1).max(100),
    state: z.string().trim().min(1).max(100),
    postalCode: z.string().trim().max(20).optional(),
    country: z.string().trim().min(2).max(100),
    isDefault: z.boolean(),
  })
  .strict();

export type SavedAddressDto = z.infer<typeof savedAddressSchema>;

/**
 * Public/safe user representation returned across authentication and profile responses.
 * Strictly forbids sensitive internal fields such as passwordHash, tokenVersion, or deletedAt.
 */
export const publicUserSchema = z
  .object({
    id: z.string().min(1),
    email: emailSchema,
    firstName: personNameSchema,
    lastName: personNameSchema,
    avatarUrl: z.string().url().optional(),
    phone: phoneSchema.optional(),
    roles: z.array(assignableRoleSchema).min(1),
    preferredLanguage: preferredLanguageSchema,
    status: userStatusSchema,
    isEmailVerified: z.boolean(),
    lastLoginAt: z.string().datetime().nullable().optional(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type PublicUserDto = z.infer<typeof publicUserSchema>;

export const authUserMeSchema = publicUserSchema
  .extend({
    permissions: z.array(permissionSchema),
    addresses: z.array(savedAddressSchema),
  })
  .strict();

export type AuthUserMeDto = z.infer<typeof authUserMeSchema>;

// --- Token Metadata & Auth Response DTOs ---

/**
 * Access-token metadata returned in login/refresh JSON payloads.
 * Refresh tokens are transmitted exclusively via Secure HttpOnly cookies and never in JSON.
 */
export const accessTokenMetadataSchema = z
  .object({
    accessToken: z.string().min(1),
    tokenType: z.literal('Bearer'),
    expiresIn: z.number().int().positive(),
  })
  .strict();

export type AccessTokenMetadataDto = z.infer<typeof accessTokenMetadataSchema>;

export const authSessionResponseSchema = z
  .object({
    user: publicUserSchema,
    permissions: z.array(permissionSchema),
    token: accessTokenMetadataSchema,
  })
  .strict();

export type AuthSessionResponseDto = z.infer<typeof authSessionResponseSchema>;

export const authMessageResponseSchema = z
  .object({
    message: z.string().min(1),
  })
  .strict();

export type AuthMessageResponseDto = z.infer<typeof authMessageResponseSchema>;
