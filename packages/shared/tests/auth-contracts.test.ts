import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import {
  ALL_ROLES,
  API_ERROR_CODES,
  ASSIGNABLE_ROLES,
  CORE_ADMIN_PERMISSIONS,
  DEFAULT_USER_ROLES,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PERMISSIONS,
  PLATFORM_NAME,
  ROLE_PERMISSIONS,
  SERVICE_HEALTH_STATUS,
  accessTokenMetadataSchema,
  assignableRoleSchema,
  adminListUsersQuerySchema,
  adminUpdateRolePermissionsRequestSchema,
  adminUpdateUserRolesRequestSchema,
  authMessageResponseSchema,
  authSessionResponseSchema,
  authUserMeSchema,
  changePasswordRequestSchema,
  createAddressRequestSchema,
  forgotPasswordRequestSchema,
  loginRequestSchema,
  publicUserSchema,
  registerRequestSchema,
  resendVerificationRequestSchema,
  resetPasswordRequestSchema,
  resolveEffectivePermissions,
  updateProfileRequestSchema,
  verifyEmailRequestSchema,
  type PublicUserDto,
  type RegisterRequestDto,
} from '../src/index.js';

describe('Shared constants, roles & permission resolution', () => {
  test('preserves existing shared exports and canonical IAM API error codes', () => {
    assert.equal(PLATFORM_NAME, 'Robotics Platform');
    assert.equal(SERVICE_HEALTH_STATUS.OK, 'ok');
    assert.equal(SERVICE_HEALTH_STATUS.DEGRADED, 'degraded');

    assert.equal(API_ERROR_CODES.VALIDATION_ERROR, 'VALIDATION_ERROR');
    assert.equal(API_ERROR_CODES.UNAUTHORIZED, 'UNAUTHORIZED');
    assert.equal(API_ERROR_CODES.TOKEN_EXPIRED, 'TOKEN_EXPIRED');
    assert.equal(API_ERROR_CODES.FORBIDDEN, 'FORBIDDEN');
    assert.equal(API_ERROR_CODES.DUPLICATE_RESOURCE, 'DUPLICATE_RESOURCE');
    assert.equal(API_ERROR_CODES.RATE_LIMITED, 'RATE_LIMITED');
    assert.equal(API_ERROR_CODES.SERVICE_UNAVAILABLE, 'SERVICE_UNAVAILABLE');
  });

  test('excludes guest from assignable roles and sets default roles to student + customer', () => {
    assert.ok(ALL_ROLES.includes('guest'));
    assert.equal(
      (ASSIGNABLE_ROLES as readonly string[]).includes('guest'),
      false
    );
    assert.deepEqual(DEFAULT_USER_ROLES, ['student', 'customer']);
    assert.equal(assignableRoleSchema.safeParse('guest').success, false);
    assert.equal(assignableRoleSchema.safeParse('student').success, true);
    assert.equal(assignableRoleSchema.safeParse('admin').success, true);
  });

  test('resolves deduplicated union of permissions across multi-role users and protects core admin permissions', () => {
    const defaultPerms = resolveEffectivePermissions(DEFAULT_USER_ROLES);
    assert.ok(defaultPerms.includes(PERMISSIONS.ENROLLMENTS_READ_OWN));
    assert.ok(defaultPerms.includes(PERMISSIONS.ORDERS_READ_OWN));
    assert.ok(defaultPerms.includes(PERMISSIONS.PAYMENTS_MANUAL_SUBMIT_OWN));
    assert.equal(defaultPerms.includes(PERMISSIONS.PAYMENTS_MANUAL_VERIFY), false);
    assert.equal(defaultPerms.includes(PERMISSIONS.USERS_ROLES_ASSIGN), false);
    assert.equal(defaultPerms.length, new Set(defaultPerms).size);

    for (const corePerm of CORE_ADMIN_PERMISSIONS) {
      assert.ok(
        ROLE_PERMISSIONS.admin.includes(corePerm),
        `Admin role must include core permission ${corePerm}`
      );
      assert.equal(ROLE_PERMISSIONS.guest.includes(corePerm), false);
      assert.equal(ROLE_PERMISSIONS.student.includes(corePerm), false);
      assert.equal(ROLE_PERMISSIONS.customer.includes(corePerm), false);
      assert.equal(ROLE_PERMISSIONS.instructor.includes(corePerm), false);
    }
  });
});

describe('Shared authentication Zod schemas & DTO contracts', () => {
  test('registerRequestSchema normalizes email, defaults preferredLanguage to ar, and enforces password policy', () => {
    const parsed: RegisterRequestDto = registerRequestSchema.parse({
      email: '  Learner.One@Example.COM  ',
      password: 'StrongPassword1',
      firstName: '  Amina ',
      lastName: ' Hassan ',
    });

    assert.equal(parsed.email, 'learner.one@example.com');
    assert.equal(parsed.firstName, 'Amina');
    assert.equal(parsed.lastName, 'Hassan');
    assert.equal(parsed.preferredLanguage, 'ar');

    // Weak passwords rejected
    assert.equal(
      registerRequestSchema.safeParse({
        email: 'a@example.com',
        password: 'short1A', // < PASSWORD_MIN_LENGTH (8)
        firstName: 'A',
        lastName: 'B',
      }).success,
      false
    );
    assert.equal(
      registerRequestSchema.safeParse({
        email: 'a@example.com',
        password: 'alllowercase123',
        firstName: 'A',
        lastName: 'B',
      }).success,
      false
    );
    assert.equal(
      registerRequestSchema.safeParse({
        email: 'a@example.com',
        password: 'NoDigitsHereABC',
        firstName: 'A',
        lastName: 'B',
      }).success,
      false
    );
    assert.equal(
      registerRequestSchema.safeParse({
        email: 'a@example.com',
        password: `Aa1${'x'.repeat(PASSWORD_MAX_LENGTH)}`,
        firstName: 'A',
        lastName: 'B',
      }).success,
      false
    );
    assert.equal(PASSWORD_MIN_LENGTH, 8);
    assert.equal(PASSWORD_MAX_LENGTH, 128);
  });

  test('login, verify-email, forgot/reset/change password schemas validate boundaries cleanly', () => {
    const login = loginRequestSchema.parse({
      email: 'USER@EXAMPLE.COM',
      password: 'any-non-empty-password',
    });
    assert.equal(login.email, 'user@example.com');
    assert.equal(
      loginRequestSchema.safeParse({ email: 'user@example.com', password: '' })
        .success,
      false
    );

    assert.equal(
      verifyEmailRequestSchema.safeParse({ token: 'too-short' }).success,
      false
    );
    assert.equal(
      verifyEmailRequestSchema.safeParse({
        token: 'valid-opaque-token-1234567890',
      }).success,
      true
    );

    assert.equal(
      resendVerificationRequestSchema.parse({ email: '  X@Y.COM ' }).email,
      'x@y.com'
    );
    assert.equal(
      forgotPasswordRequestSchema.parse({ email: '  X@Y.COM ' }).email,
      'x@y.com'
    );

    assert.equal(
      resetPasswordRequestSchema.safeParse({
        token: 'valid-reset-token-1234567890',
        newPassword: 'NewPassword1',
      }).success,
      true
    );

    // changePassword rejects identical current and new password
    assert.equal(
      changePasswordRequestSchema.safeParse({
        currentPassword: 'SamePassword1',
        newPassword: 'SamePassword1',
      }).success,
      false
    );
    assert.equal(
      changePasswordRequestSchema.safeParse({
        currentPassword: 'OldPassword1',
        newPassword: 'NewPassword2',
      }).success,
      true
    );
  });

  test('public user and auth session DTO schemas strictly reject sensitive internal fields and guest role', () => {
    const nowIso = '2026-12-12T08:00:00.000Z';
    const validUser: PublicUserDto = publicUserSchema.parse({
      id: '675a11111111111111111111',
      email: 'student@example.com',
      firstName: 'Omar',
      lastName: 'Ali',
      roles: ['student', 'customer'],
      preferredLanguage: 'en',
      status: 'active',
      isEmailVerified: true,
      lastLoginAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    assert.equal(validUser.id, '675a11111111111111111111');

    // Strict schema MUST reject accidental exposure of passwordHash or tokenVersion
    assert.equal(
      publicUserSchema.safeParse({
        ...validUser,
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$secret',
      }).success,
      false
    );
    assert.equal(
      publicUserSchema.safeParse({
        ...validUser,
        tokenVersion: 3,
      }).success,
      false
    );
    // Rejects 'guest' role on registered users
    assert.equal(
      publicUserSchema.safeParse({
        ...validUser,
        roles: ['guest'],
      }).success,
      false
    );

    // Token metadata strictly omits refreshToken from JSON payload
    const validToken = accessTokenMetadataSchema.parse({
      accessToken: 'header.payload.signature',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    assert.equal(validToken.expiresIn, 900);
    assert.equal(
      accessTokenMetadataSchema.safeParse({
        ...validToken,
        refreshToken: 'should-never-be-in-json',
      }).success,
      false
    );

    const session = authSessionResponseSchema.parse({
      user: validUser,
      permissions: resolveEffectivePermissions(validUser.roles),
      token: validToken,
    });
    assert.equal(session.token.tokenType, 'Bearer');

    const me = authUserMeSchema.parse({
      ...validUser,
      permissions: resolveEffectivePermissions(validUser.roles),
      addresses: [
        {
          id: 'addr_1',
          label: 'Home',
          recipientName: 'Omar Ali',
          phone: '+201001234567',
          line1: '12 Nile St',
          city: 'Cairo',
          state: 'Cairo',
          country: 'EG',
          isDefault: true,
        },
      ],
    });
    assert.equal(me.addresses.length, 1);

    assert.equal(
      authMessageResponseSchema.parse({ message: 'If an account exists, an email was sent.' })
        .message.length > 0,
      true
    );
  });

  test('profile, address, registration, and admin schemas strictly reject mass assignment and invalid bounds', () => {
    // Registration rejects client-supplied roles
    assert.equal(
      registerRequestSchema.safeParse({
        email: 'x@example.com',
        password: 'StrongPassword1',
        firstName: 'A',
        lastName: 'B',
        roles: ['admin'],
      }).success,
      false
    );

    // Profile update rejects roles, status, tokenVersion, passwordHash
    assert.equal(
      updateProfileRequestSchema.safeParse({
        firstName: 'Updated',
        roles: ['admin'],
      }).success,
      false
    );
    assert.equal(
      updateProfileRequestSchema.safeParse({
        firstName: 'Updated',
        preferredLanguage: 'en',
      }).success,
      true
    );

    // Address schema rejects unknown owner/userId fields
    assert.equal(
      createAddressRequestSchema.safeParse({
        label: 'Lab',
        recipientName: 'Nora',
        phone: '+201001234567',
        line1: '10 Tahrir Sq',
        city: 'Cairo',
        state: 'Cairo',
        country: 'EG',
        userId: 'other-user',
      }).success,
      false
    );

    // Admin pagination query enforces bounded limit <= 100
    assert.equal(adminListUsersQuerySchema.safeParse({ limit: 500 }).success, false);
    assert.equal(adminListUsersQuerySchema.parse({}).limit, 20);

    // Admin role assignment rejects 'guest'
    assert.equal(
      adminUpdateUserRolesRequestSchema.safeParse({ roles: ['guest'] }).success,
      false
    );
    assert.equal(
      adminUpdateRolePermissionsRequestSchema.safeParse({
        permissions: ['unknown:perm'],
      }).success,
      false
    );
  });
});
