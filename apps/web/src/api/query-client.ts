import { QueryClient, type QueryClientConfig } from '@tanstack/react-query';
import {
  isApiClientError,
  isAuthSessionError,
  isRequestAbortedError,
  isValidationApiError,
} from './errors';

/**
 * Canonical query key namespaces.
 * Authenticated queries live under the `['auth', ...]` and `['account', ...]`
 * prefixes so session invalidation deterministically removes all user-scoped cache data.
 */
export const QUERY_KEYS = {
  auth: {
    all: ['auth'] as const,
    me: () => ['auth', 'me'] as const,
  },
  account: {
    all: ['account'] as const,
    profile: () => ['account', 'profile'] as const,
    addresses: () => ['account', 'addresses'] as const,
  },
  catalog: {
    all: ['catalog'] as const,
    categories: (params?: Record<string, unknown>) =>
      ['catalog', 'categories', params ?? {}] as const,
    products: (params?: Record<string, unknown>) =>
      ['catalog', 'products', params ?? {}] as const,
    productBySlug: (slug: string) => ['catalog', 'product', slug] as const,
  },
  admin: {
    all: ['admin'] as const,
    categories: (params?: Record<string, unknown>) =>
      ['admin', 'categories', params ?? {}] as const,
    products: (params?: Record<string, unknown>) =>
      ['admin', 'products', params ?? {}] as const,
    productById: (id: string) => ['admin', 'product', id] as const,
    courses: (params?: Record<string, unknown>) =>
      ['admin', 'courses', params ?? {}] as const,
    orders: (params?: Record<string, unknown>) =>
      ['admin', 'orders', params ?? {}] as const,
    manualReviews: (params?: Record<string, unknown>) =>
      ['admin', 'manual-reviews', params ?? {}] as const,
    coupons: () => ['admin', 'coupons'] as const,
    couponAnalytics: () => ['admin', 'coupon-analytics'] as const,
  },
  cart: {
    all: ['cart'] as const,
    current: () => ['cart', 'current'] as const,
  },
  orders: {
    all: ['orders'] as const,
    mine: () => ['orders', 'mine'] as const,
    detail: (orderId: string) => ['orders', 'detail', orderId] as const,
    paymentStatus: (orderId: string) =>
      ['orders', 'payment-status', orderId] as const,
  },
  lms: {
    all: ['lms'] as const,
    courses: (params?: Record<string, unknown>) =>
      ['lms', 'courses', params ?? {}] as const,
    courseBySlug: (slug: string) => ['lms', 'course', slug] as const,
  },
  learning: {
    all: ['learning'] as const,
    myEnrollments: () => ['learning', 'enrollments'] as const,
    courseEnrollment: (courseId: string) =>
      ['learning', 'enrollment', courseId] as const,
    lessonDetail: (lessonId: string) => ['learning', 'lesson', lessonId] as const,
    lessonPlayback: (lessonId: string) =>
      ['learning', 'playback', lessonId] as const,
    instructorCourses: () => ['learning', 'instructor-courses'] as const,
  },
  inventory: {
    all: ['inventory'] as const,
    list: (params?: Record<string, unknown>) =>
      ['inventory', 'list', params ?? {}] as const,
    movements: (variantId: string, params?: Record<string, unknown>) =>
      ['inventory', 'movements', variantId, params ?? {}] as const,
  },
  assessments: {
    all: ['assessments'] as const,
    lessonQuiz: (lessonId: string) =>
      ['assessments', 'lesson-quiz', lessonId] as const,
    lessonQuizManage: (lessonId: string) =>
      ['assessments', 'lesson-quiz-manage', lessonId] as const,
    quizAttempts: (quizId: string) =>
      ['assessments', 'quiz-attempts', quizId] as const,
    lessonAssignment: (lessonId: string) =>
      ['assessments', 'lesson-assignment', lessonId] as const,
    assignmentById: (assignmentId: string) =>
      ['assessments', 'assignment', assignmentId] as const,
    assignmentSubmissions: (assignmentId: string) =>
      ['assessments', 'assignment-submissions', assignmentId] as const,
    instructorSubmissions: (params?: Record<string, unknown>) =>
      ['assessments', 'instructor-submissions', params ?? {}] as const,
  },
  certificates: {
    all: ['certificates'] as const,
    mine: () => ['certificates', 'mine'] as const,
    verify: (code: string) => ['certificates', 'verify', code] as const,
  },
  reviews: {
    all: ['reviews'] as const,
    course: (courseId: string, page?: number) =>
      ['reviews', 'course', courseId, page ?? 1] as const,
    product: (productId: string, page?: number) =>
      ['reviews', 'product', productId, page ?? 1] as const,
  },
  community: {
    all: ['community'] as const,
    messages: (courseId: string) =>
      ['community', 'messages', courseId] as const,
    members: (courseId: string) => ['community', 'members', courseId] as const,
  },
  adminOps: {
    all: ['admin-ops'] as const,
    publicSettings: () => ['admin-ops', 'public-settings'] as const,
    settings: () => ['admin-ops', 'settings'] as const,
    overview: (days: number) => ['admin-ops', 'overview', days] as const,
    commerce: (days: number) => ['admin-ops', 'commerce', days] as const,
    lms: () => ['admin-ops', 'lms'] as const,
    instructorOverview: () => ['admin-ops', 'instructor-overview'] as const,
    report: (type: string, days: number, limit: number) =>
      ['admin-ops', 'report', type, days, limit] as const,
    reportExports: () => ['admin-ops', 'report-exports'] as const,
    auditLogs: (params?: Record<string, unknown>) =>
      ['admin-ops', 'audit-logs', params ?? {}] as const,
    users: (params?: Record<string, unknown>) =>
      ['admin-ops', 'users', params ?? {}] as const,
    userById: (id: string) => ['admin-ops', 'user', id] as const,
    roles: () => ['admin-ops', 'roles'] as const,
  },
} as const;

const NON_RETRYABLE_STATUSES = new Set([400, 401, 403, 404, 409, 422, 429]);

/**
 * Prevents uncontrolled retries for authentication failures, client errors,
 * validation errors, and cancelled requests. Allows at most 1 retry for
 * transient server/network faults on queries.
 */
export function shouldRetryApiQuery(
  failureCount: number,
  error: unknown,
): boolean {
  if (failureCount >= 1) {
    return false;
  }

  if (
    isAuthSessionError(error) ||
    isValidationApiError(error) ||
    isRequestAbortedError(error)
  ) {
    return false;
  }

  if (
    isApiClientError(error) &&
    error.status !== undefined &&
    NON_RETRYABLE_STATUSES.has(error.status)
  ) {
    return false;
  }

  return true;
}

export function createAppQueryClient(
  overrides: QueryClientConfig = {},
): QueryClient {
  return new QueryClient({
    ...overrides,
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
        retry: shouldRetryApiQuery,
        ...overrides.defaultOptions?.queries,
      },
      mutations: {
        retry: false,
        ...overrides.defaultOptions?.mutations,
      },
    },
  });
}

/**
 * Cancels in-flight authenticated queries and removes all authenticated query data
 * from cache so stale private data can never survive logout, password change, or
 * session invalidation.
 */
export function clearAuthenticatedQueryCache(queryClient: QueryClient): void {
  void queryClient.cancelQueries({ queryKey: QUERY_KEYS.auth.all });
  void queryClient.cancelQueries({ queryKey: QUERY_KEYS.account.all });
  void queryClient.cancelQueries({ queryKey: QUERY_KEYS.inventory.all });
  void queryClient.cancelQueries({ queryKey: QUERY_KEYS.admin.all });
  void queryClient.cancelQueries({ queryKey: QUERY_KEYS.learning.all });
  void queryClient.cancelQueries({ queryKey: QUERY_KEYS.lms.all });
  void queryClient.cancelQueries({ queryKey: QUERY_KEYS.cart.all });
  void queryClient.cancelQueries({ queryKey: QUERY_KEYS.orders.all });
  void queryClient.cancelQueries({ queryKey: QUERY_KEYS.assessments.all });
  void queryClient.cancelQueries({ queryKey: QUERY_KEYS.certificates.mine() });
  void queryClient.cancelQueries({ queryKey: QUERY_KEYS.adminOps.all });
  void queryClient.cancelQueries({ queryKey: QUERY_KEYS.community.all });
  queryClient.removeQueries({ queryKey: QUERY_KEYS.auth.all });
  queryClient.removeQueries({ queryKey: QUERY_KEYS.account.all });
  queryClient.removeQueries({ queryKey: QUERY_KEYS.inventory.all });
  queryClient.removeQueries({ queryKey: QUERY_KEYS.admin.all });
  queryClient.removeQueries({ queryKey: QUERY_KEYS.learning.all });
  queryClient.removeQueries({ queryKey: QUERY_KEYS.lms.all });
  queryClient.removeQueries({ queryKey: QUERY_KEYS.cart.all });
  queryClient.removeQueries({ queryKey: QUERY_KEYS.orders.all });
  queryClient.removeQueries({ queryKey: QUERY_KEYS.assessments.all });
  queryClient.removeQueries({ queryKey: QUERY_KEYS.certificates.mine() });
  queryClient.removeQueries({ queryKey: QUERY_KEYS.adminOps.all });
  queryClient.removeQueries({ queryKey: QUERY_KEYS.community.all });
}
