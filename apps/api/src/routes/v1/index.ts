import { Router } from 'express';
import {
  createAnalyticsRouter,
  type AnalyticsRouterDeps,
} from '../../modules/analytics/analytics.routes.js';
import {
  createAssignmentsRouter,
  createInstructorSubmissionsRouter,
  createLessonAssignmentRouter,
  createSubmissionsRouter,
  type AssignmentsRouterDeps,
} from '../../modules/assignments/assignment.routes.js';
import {
  createAuditRouter,
  type AuditRouterDeps,
} from '../../modules/audit/audit.routes.js';
import {
  createAuthRouter,
  type AuthRouterDeps,
} from '../../modules/auth/auth.routes.js';
import {
  createCartRouter,
  type CartRouterDeps,
} from '../../modules/cart/cart.routes.js';
import {
  createCategoriesRouter,
  type CategoriesRouterDeps,
} from '../../modules/categories/category.routes.js';
import {
  createAdminCertificatesRouter,
  createCertificatesRouter,
  createCourseCertificateRouter,
  type CertificatesRouterDeps,
} from '../../modules/certificates/certificate.routes.js';
import {
  createAdminCouponsRouter,
  type AdminCouponsRouterDeps,
} from '../../modules/coupons/coupon.routes.js';
import {
  createCourseCommunityRouter,
  type CommunityRouterDeps,
} from '../../modules/community/community.routes.js';
import {
  createCoursesRouter,
  type CoursesRouterDeps,
} from '../../modules/courses/course.routes.js';
import {
  createAdminEnrollmentsRouter,
  createEnrollmentsRouter,
  type EnrollmentsRouterDeps,
} from '../../modules/enrollments/enrollment.routes.js';
import {
  createInventoryRouter,
  type InventoryRouterDeps,
} from '../../modules/inventory/inventory.routes.js';
import {
  createLessonsRouter,
  type LessonsRouterDeps,
} from '../../modules/lessons/lesson.routes.js';
import {
  createAdminOrdersRouter,
  createCheckoutRouter,
  createOrdersRouter,
  type OrdersRouterDeps,
} from '../../modules/orders/order.routes.js';
import {
  createAdminPaymentsRouter,
  createPaymentWebhookRouter,
  createPaymentsRouter,
  type PaymentsRouterDeps,
} from '../../modules/payments/payment.routes.js';
import {
  createProductsRouter,
  type ProductsRouterDeps,
} from '../../modules/products/product.routes.js';
import {
  createProgressRouter,
  type ProgressRouterDeps,
} from '../../modules/progress/progress.routes.js';
import {
  createLessonQuizRouter,
  createQuizAttemptsRouter,
  createQuizzesRouter,
  type QuizzesRouterDeps,
} from '../../modules/quizzes/quiz.routes.js';
import {
  createReportsRouter,
  type ReportsRouterDeps,
} from '../../modules/reports/reports.routes.js';
import {
  createCourseReviewsRouter,
  createProductReviewsRouter,
  type ReviewsRouterDeps,
} from '../../modules/reviews/review.routes.js';
import {
  createRolesRouter,
  type RolesRouterDeps,
} from '../../modules/roles/roles.routes.js';
import {
  createSectionsRouter,
  type SectionsRouterDeps,
} from '../../modules/sections/section.routes.js';
import {
  createAdminSettingsRouter,
  createPublicSettingsRouter,
  type SettingsRouterDeps,
} from '../../modules/settings/settings.routes.js';
import {
  createStorageRouter,
  type StorageRouterDeps,
} from '../../modules/storage/storage.routes.js';
import {
  createUsersRouter,
  type UsersRouterDeps,
} from '../../modules/users/users.routes.js';
import {
  createVariantsRouter,
  type VariantsRouterDeps,
} from '../../modules/variants/variant.routes.js';
import {
  createVideoWebhookRouter,
  createVideosRouter,
  type VideosRouterDeps,
} from '../../modules/videos/video.routes.js';
import {
  createHealthRouter,
  type HealthRouterOptions,
} from './health.routes.js';

export interface V1RouterOptions {
  health?: HealthRouterOptions;
  auth?: AuthRouterDeps;
  users?: UsersRouterDeps;
  roles?: RolesRouterDeps;
  audit?: AuditRouterDeps;
  categories?: CategoriesRouterDeps;
  products?: ProductsRouterDeps;
  variants?: VariantsRouterDeps;
  inventory?: InventoryRouterDeps;
  storage?: StorageRouterDeps;
  courses?: CoursesRouterDeps;
  community?: CommunityRouterDeps;
  sections?: SectionsRouterDeps;
  lessons?: LessonsRouterDeps;
  videos?: VideosRouterDeps;
  enrollments?: EnrollmentsRouterDeps;
  progress?: ProgressRouterDeps;
  cart?: CartRouterDeps;
  coupons?: AdminCouponsRouterDeps;
  orders?: OrdersRouterDeps;
  payments?: PaymentsRouterDeps;
  quizzes?: QuizzesRouterDeps;
  assignments?: AssignmentsRouterDeps;
  certificates?: CertificatesRouterDeps;
  reviews?: ReviewsRouterDeps;
  settings?: SettingsRouterDeps;
  analytics?: AnalyticsRouterDeps;
  reports?: ReportsRouterDeps;
}

export function createV1Router(options: V1RouterOptions = {}): Router {
  const router = Router();

  router.use('/health', createHealthRouter(options.health));

  if (options.auth) {
    router.use('/auth', createAuthRouter(options.auth));
  }

  if (options.users) {
    router.use('/users', createUsersRouter(options.users));
  }

  if (options.roles) {
    router.use('/roles', createRolesRouter(options.roles));
  }

  if (options.audit) {
    router.use('/admin/audit-logs', createAuditRouter(options.audit));
  }

  if (options.categories) {
    router.use('/categories', createCategoriesRouter(options.categories));
  }

  if (options.products) {
    router.use('/products', createProductsRouter(options.products));
  }

  if (options.variants) {
    router.use('/variants', createVariantsRouter(options.variants));
  }

  if (options.inventory) {
    router.use('/inventory', createInventoryRouter(options.inventory));
  }

  if (options.storage) {
    router.use('/storage', createStorageRouter(options.storage));
  }

  if (options.courses) {
    router.use('/courses', createCoursesRouter(options.courses));
  }

  if (options.community) {
    router.use('/courses', createCourseCommunityRouter(options.community));
  }

  if (options.sections) {
    router.use('/sections', createSectionsRouter(options.sections));
  }

  if (options.lessons) {
    router.use('/lessons', createLessonsRouter(options.lessons));
  }

  if (options.videos) {
    router.use('/videos', createVideosRouter(options.videos));
    router.use(
      '/webhooks/video',
      createVideoWebhookRouter(options.videos.videosService)
    );
  }

  if (options.enrollments) {
    router.use('/enrollments', createEnrollmentsRouter(options.enrollments));
    router.use(
      '/admin/enrollments',
      createAdminEnrollmentsRouter({
        enrollmentsService: options.enrollments.enrollmentsService,
        authenticate: options.enrollments.authenticate,
      })
    );
  }

  if (options.progress) {
    router.use('/progress', createProgressRouter(options.progress));
  }

  if (options.cart) {
    router.use('/cart', createCartRouter(options.cart));
  }

  if (options.coupons) {
    router.use('/admin/coupons', createAdminCouponsRouter(options.coupons));
  }

  if (options.orders) {
    router.use('/checkout', createCheckoutRouter(options.orders));
    router.use('/orders', createOrdersRouter(options.orders));
    router.use('/admin/orders', createAdminOrdersRouter(options.orders));
  }

  if (options.payments) {
    router.use('/payments', createPaymentsRouter(options.payments));
    router.use(
      '/admin/payments',
      createAdminPaymentsRouter({
        paymentsService: options.payments.paymentsService,
        authenticate: options.payments.authenticate,
      })
    );
    router.use(
      '/webhooks/payments',
      createPaymentWebhookRouter(options.payments.paymentsService)
    );
  }

  if (options.quizzes) {
    router.use('/lessons', createLessonQuizRouter(options.quizzes));
    router.use('/quizzes', createQuizzesRouter(options.quizzes));
    router.use('/quiz-attempts', createQuizAttemptsRouter(options.quizzes));
  }

  if (options.assignments) {
    router.use('/lessons', createLessonAssignmentRouter(options.assignments));
    router.use('/assignments', createAssignmentsRouter(options.assignments));
    router.use(
      '/instructor',
      createInstructorSubmissionsRouter(options.assignments)
    );
    router.use('/submissions', createSubmissionsRouter(options.assignments));
  }

  if (options.certificates) {
    router.use('/courses', createCourseCertificateRouter(options.certificates));
    router.use('/certificates', createCertificatesRouter(options.certificates));
    router.use(
      '/admin/certificates',
      createAdminCertificatesRouter(options.certificates)
    );
  }

  if (options.reviews) {
    router.use('/courses', createCourseReviewsRouter(options.reviews));
    router.use('/products', createProductReviewsRouter(options.reviews));
  }

  if (options.settings) {
    router.use(
      '/settings/public',
      createPublicSettingsRouter(options.settings.settingsService)
    );
    router.use('/admin/settings', createAdminSettingsRouter(options.settings));
  }

  if (options.analytics) {
    router.use('/analytics', createAnalyticsRouter(options.analytics));
  }

  if (options.reports) {
    router.use('/reports', createReportsRouter(options.reports));
  }

  return router;
}
