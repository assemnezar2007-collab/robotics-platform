export const ALL_ROLES = [
  'guest',
  'student',
  'customer',
  'instructor',
  'admin',
] as const;

export type Role = (typeof ALL_ROLES)[number];

/**
 * Roles that may be persisted on a registered user account.
 * `guest` is strictly anonymous and must never be assigned to a user.
 */
export const ASSIGNABLE_ROLES = [
  'student',
  'customer',
  'instructor',
  'admin',
] as const;

export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export const DEFAULT_USER_ROLES: readonly AssignableRole[] = [
  'student',
  'customer',
] as const;

export const USER_STATUSES = [
  'active',
  'suspended',
  'pending_verification',
] as const;

export type UserStatus = (typeof USER_STATUSES)[number];

export const PREFERRED_LANGUAGES = ['ar', 'en'] as const;

export type PreferredLanguage = (typeof PREFERRED_LANGUAGES)[number];

export const PERMISSIONS = {
  // Users & Profile
  USERS_READ_OWN: 'users:read:own',
  USERS_UPDATE_OWN: 'users:update:own',
  USERS_READ_ANY: 'users:read:any',
  USERS_UPDATE_ANY: 'users:update:any',
  USERS_STATUS_UPDATE: 'users:status:update',
  USERS_ROLES_ASSIGN: 'users:roles:assign',

  // Roles
  ROLES_READ_ANY: 'roles:read:any',
  ROLES_UPDATE_ANY: 'roles:update:any',

  // Audit & Settings
  AUDIT_READ_ANY: 'audit:read:any',
  SETTINGS_READ_PUBLIC: 'settings:read:public',
  SETTINGS_READ_ANY: 'settings:read:any',
  SETTINGS_UPDATE_ANY: 'settings:update:any',

  // LMS Core
  COURSES_READ_PUBLIC: 'courses:read:public',
  COURSES_CREATE: 'courses:create',
  COURSES_UPDATE_OWN: 'courses:update:own',
  COURSES_UPDATE_ANY: 'courses:update:any',
  COURSES_PUBLISH: 'courses:publish',
  ENROLLMENTS_READ_OWN: 'enrollments:read:own',
  ENROLLMENTS_READ_ANY: 'enrollments:read:any',
  ENROLLMENTS_MANAGE_ANY: 'enrollments:manage:any',

  // Store, Orders & Payments Core
  PRODUCTS_READ_PUBLIC: 'products:read:public',
  PRODUCTS_MANAGE_ANY: 'products:manage:any',
  INVENTORY_READ_ANY: 'inventory:read:any',
  INVENTORY_ADJUST: 'inventory:adjust',
  ORDERS_READ_OWN: 'orders:read:own',
  ORDERS_READ_ANY: 'orders:read:any',
  ORDERS_UPDATE_ANY: 'orders:update:any',
  ORDERS_REFUND_ANY: 'orders:refund:any',
  PAYMENTS_MANUAL_SUBMIT_OWN: 'payments:manual:submit:own',
  PAYMENTS_RECEIPT_READ_OWN: 'payments:receipt:read:own',
  PAYMENTS_RECEIPT_READ_ANY: 'payments:receipt:read:any',
  PAYMENTS_MANUAL_VERIFY: 'payments:manual:verify',
  PAYMENTS_COD_SETTLE: 'payments:cod:settle',
  PAYMENTS_READ_ANY: 'payments:read:any',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSIONS = Object.values(PERMISSIONS) as [
  Permission,
  ...Permission[],
];

/**
 * Core administrative permissions protected against removal at the service layer.
 */
export const CORE_ADMIN_PERMISSIONS: readonly Permission[] = [
  PERMISSIONS.USERS_READ_ANY,
  PERMISSIONS.USERS_STATUS_UPDATE,
  PERMISSIONS.USERS_ROLES_ASSIGN,
  PERMISSIONS.ROLES_READ_ANY,
  PERMISSIONS.ROLES_UPDATE_ANY,
  PERMISSIONS.AUDIT_READ_ANY,
] as const;

export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  guest: [
    PERMISSIONS.SETTINGS_READ_PUBLIC,
    PERMISSIONS.COURSES_READ_PUBLIC,
    PERMISSIONS.PRODUCTS_READ_PUBLIC,
  ],
  student: [
    PERMISSIONS.SETTINGS_READ_PUBLIC,
    PERMISSIONS.COURSES_READ_PUBLIC,
    PERMISSIONS.PRODUCTS_READ_PUBLIC,
    PERMISSIONS.USERS_READ_OWN,
    PERMISSIONS.USERS_UPDATE_OWN,
    PERMISSIONS.ENROLLMENTS_READ_OWN,
    PERMISSIONS.ORDERS_READ_OWN,
    PERMISSIONS.PAYMENTS_MANUAL_SUBMIT_OWN,
    PERMISSIONS.PAYMENTS_RECEIPT_READ_OWN,
  ],
  customer: [
    PERMISSIONS.SETTINGS_READ_PUBLIC,
    PERMISSIONS.COURSES_READ_PUBLIC,
    PERMISSIONS.PRODUCTS_READ_PUBLIC,
    PERMISSIONS.USERS_READ_OWN,
    PERMISSIONS.USERS_UPDATE_OWN,
    PERMISSIONS.ORDERS_READ_OWN,
    PERMISSIONS.PAYMENTS_MANUAL_SUBMIT_OWN,
    PERMISSIONS.PAYMENTS_RECEIPT_READ_OWN,
  ],
  instructor: [
    PERMISSIONS.SETTINGS_READ_PUBLIC,
    PERMISSIONS.COURSES_READ_PUBLIC,
    PERMISSIONS.PRODUCTS_READ_PUBLIC,
    PERMISSIONS.USERS_READ_OWN,
    PERMISSIONS.USERS_UPDATE_OWN,
    PERMISSIONS.COURSES_CREATE,
    PERMISSIONS.COURSES_UPDATE_OWN,
    PERMISSIONS.ENROLLMENTS_READ_OWN,
    PERMISSIONS.ORDERS_READ_OWN,
    PERMISSIONS.PAYMENTS_MANUAL_SUBMIT_OWN,
    PERMISSIONS.PAYMENTS_RECEIPT_READ_OWN,
  ],
  admin: [...ALL_PERMISSIONS],
};

/**
 * Computes the deduplicated union of permissions across one or more roles.
 */
export function resolveEffectivePermissions(
  roles: readonly Role[]
): Permission[] {
  const permissionSet = new Set<Permission>();
  for (const role of roles) {
    for (const permission of ROLE_PERMISSIONS[role]) {
      permissionSet.add(permission);
    }
  }
  return Array.from(permissionSet);
}
