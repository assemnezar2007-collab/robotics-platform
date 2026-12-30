export const ROUTES = {
  HOME: '/',
  TRACKS: '/tracks',
  ABOUT: '/about',
  CONTACT: '/contact',
  PRIVACY: '/privacy',
  TERMS: '/terms',
  COURSES: '/courses',
  COURSE_DETAIL: '/courses/:slug',
  LEARN_COURSE: '/learn/:slug',
  STORE: '/store',
  STORE_PRODUCT: '/store/:slug',
  CART: '/cart',
  CHECKOUT: '/checkout',
  ORDER_DETAIL: '/orders/:id',
  LOGIN: '/login',
  REGISTER: '/register',
  VERIFY_EMAIL: '/verify-email',
  FORGOT_PASSWORD: '/forgot-password',
  RESET_PASSWORD: '/reset-password',
  ACCOUNT: '/account',
  ACCOUNT_COURSES: '/account/courses',
  ACCOUNT_PROFILE: '/account/profile',
  ACCOUNT_ADDRESSES: '/account/addresses',
  ACCOUNT_SECURITY: '/account/security',
  ACCOUNT_ORDERS: '/account/orders',
  ACCOUNT_CERTIFICATES: '/account/certificates',
  CERTIFICATE_VERIFY: '/certificates/verify',
  CERTIFICATE_VERIFY_CODE: '/certificates/verify/:code',
  INSTRUCTOR: '/instructor',
  INSTRUCTOR_GRADING: '/instructor/grading',
  INSTRUCTOR_ANALYTICS: '/instructor/analytics',
  ADMIN: '/admin',
  ADMIN_USERS: '/admin/users',
  ADMIN_ROLES: '/admin/roles',
  ADMIN_CATEGORIES: '/admin/categories',
  ADMIN_PRODUCTS: '/admin/products',
  ADMIN_INVENTORY: '/admin/inventory',
  ADMIN_COURSES: '/admin/courses',
  ADMIN_ORDERS: '/admin/orders',
  ADMIN_PAYMENTS: '/admin/payments',
  ADMIN_COUPONS: '/admin/coupons',
  ADMIN_REPORTS: '/admin/reports',
  ADMIN_SETTINGS: '/admin/settings',
  ADMIN_AUDIT_LOGS: '/admin/audit-logs',
  FORBIDDEN: '/forbidden',
} as const;

export type AppRoutePath = (typeof ROUTES)[keyof typeof ROUTES];

const AUTH_FLOW_PATHS = new Set<string>([
  ROUTES.LOGIN,
  ROUTES.REGISTER,
  ROUTES.VERIFY_EMAIL,
  ROUTES.FORGOT_PASSWORD,
  ROUTES.RESET_PASSWORD,
]);

/**
 * Validates a post-login redirect target to strictly prevent open redirects.
 * Only relative in-app paths starting with a single `/` are accepted.
 */
export function sanitizeRedirectPath(
  candidate: unknown,
  fallback: string = ROUTES.ACCOUNT_PROFILE,
): string {
  if (typeof candidate !== 'string') {
    return fallback;
  }

  const trimmed = candidate.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.includes('\\') ||
    /[\r\n]/.test(trimmed)
  ) {
    return fallback;
  }

  try {
    const parsed = new URL(trimmed, 'http://app.local');
    if (parsed.origin !== 'http://app.local') {
      return fallback;
    }
    const normalizedPathname = parsed.pathname.replace(/\/+$/, '') || '/';
    if (AUTH_FLOW_PATHS.has(normalizedPathname)) {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
