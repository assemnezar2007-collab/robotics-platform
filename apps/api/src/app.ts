import crypto from 'node:crypto';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Connection } from 'mongoose';
import { createCorsOptions } from './config/cors.js';
import { loadEnv, type AppEnv } from './config/env.js';
import { createLogger, type AppLogger } from './logger/logger.js';
import {
  createAuthenticateMiddleware,
  createOptionalAuthenticateMiddleware,
} from './middleware/auth.middleware.js';
import { createErrorHandler } from './middleware/error-handler.middleware.js';
import { notFoundMiddleware } from './middleware/not-found.middleware.js';
import {
  createAuthOperationRateLimiters,
  createGeneralApiRateLimiter,
  createRateLimiter,
  type AuthOperationRateLimitDeps,
  type CreateRateLimiterOptions,
} from './middleware/rate-limit.middleware.js';
import { requestIdMiddleware } from './middleware/request-id.middleware.js';
import { createRequestLoggerMiddleware } from './middleware/request-logger.middleware.js';
import { AnalyticsService } from './modules/analytics/analytics.service.js';
import { AssignmentsService } from './modules/assignments/assignment.service.js';
import { AuditService } from './modules/audit/audit.service.js';
import { AuthController } from './modules/auth/auth.controller.js';
import { AuthService } from './modules/auth/auth.service.js';
import { CartService } from './modules/cart/cart.service.js';
import { CategoriesController } from './modules/categories/category.controller.js';
import { CategoriesService } from './modules/categories/category.service.js';
import { CertificatesService } from './modules/certificates/certificate.service.js';
import { CommunityService } from './modules/community/community.service.js';
import { CouponsService } from './modules/coupons/coupon.service.js';
import { CoursesService } from './modules/courses/course.service.js';
import { EnrollmentsService } from './modules/enrollments/enrollment.service.js';
import { InventoryController } from './modules/inventory/inventory.controller.js';
import { InventoryService } from './modules/inventory/inventory.service.js';
import { LessonsService } from './modules/lessons/lesson.service.js';
import { OrdersService } from './modules/orders/order.service.js';
import { PaymentsService } from './modules/payments/payment.service.js';
import { ProductsController } from './modules/products/product.controller.js';
import { ProductsService } from './modules/products/product.service.js';
import { ProgressService } from './modules/progress/progress.service.js';
import { QuizzesService } from './modules/quizzes/quiz.service.js';
import { ReportsService } from './modules/reports/reports.service.js';
import { ReviewsService } from './modules/reviews/review.service.js';
import { RolesService } from './modules/roles/roles.service.js';
import { SectionsService } from './modules/sections/section.service.js';
import { SettingsService } from './modules/settings/settings.service.js';
import { UsersController } from './modules/users/users.controller.js';
import {
  UsersService,
  type UsersServiceTestHooks,
} from './modules/users/users.service.js';
import { VariantsController } from './modules/variants/variant.controller.js';
import { VariantsService } from './modules/variants/variant.service.js';
import { VideosService } from './modules/videos/video.service.js';
import type { IEmailProvider } from './providers/email/email.interface.js';
import { SmtpEmailProvider } from './providers/email/smtp.provider.js';
import { PaymentProviderRegistry } from './providers/payments/index.js';
import {
  LocalStorageProvider,
  S3StorageProvider,
  type IStorageProvider,
} from './providers/storage/index.js';
import {
  BunnyStreamVideoProvider,
  LocalDevVideoProvider,
  type IVideoProvider,
} from './providers/video/index.js';
import { createApiRouter } from './routes/index.js';
import type { HealthRouterOptions } from './routes/v1/health.routes.js';

export type AppRateLimitOptions = Partial<
  Omit<CreateRateLimiterOptions, 'env' | 'logger'>
>;

export type AppAuthRateLimitOptions = Partial<
  Omit<AuthOperationRateLimitDeps, 'env' | 'logger'>
> & {
  namespace?: string;
};

export interface CreateAppOptions {
  env?: AppEnv;
  logger?: AppLogger;
  connection?: Connection;
  emailProvider?: IEmailProvider;
  storageProvider?: IStorageProvider;
  videoProvider?: IVideoProvider;
  paymentRegistry?: PaymentProviderRegistry;
  healthChecks?: Omit<HealthRouterOptions, 'logger'>;
  rateLimit?: AppRateLimitOptions;
  authRateLimit?: AppAuthRateLimitOptions;
  operationalRateLimit?: {
    checkoutLimit?: number;
    playbackLimit?: number;
    reportExportLimit?: number;
  };
  usersTestHooks?: UsersServiceTestHooks;
  registerRoutes?: (app: Express) => void;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const env = options.env ?? loadEnv();
  const logger = options.logger ?? createLogger(env);

  const app = express();

  app.disable('x-powered-by');

  // Must be configured BEFORE rate-limiting middleware so `req.ip` reflects
  // the approved reverse-proxy hop count only when TRUST_PROXY=true.
  if (env.trustProxy) {
    app.set('trust proxy', env.trustProxyHops);
  }

  app.use(requestIdMiddleware);
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'none'"],
        },
      },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      crossOriginResourcePolicy: { policy: 'same-site' },
      hsts: env.isProduction
        ? { maxAge: 31_536_000, includeSubDomains: true, preload: true }
        : false,
    })
  );
  app.use((_req, res, next) => {
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=()'
    );
    next();
  });
  app.use(cors(createCorsOptions(env)));
  app.use(createRequestLoggerMiddleware(logger));

  // General API rate limiter mounted on /api before body parsing and routers.
  // Health endpoints (/api/health, /api/v1/health/live, /api/v1/health/ready)
  // are explicitly skipped inside the limiter.
  const generalApiLimiter =
    options.rateLimit?.namespace !== undefined ||
    options.rateLimit?.windowMs !== undefined ||
    options.rateLimit?.limit !== undefined ||
    options.rateLimit?.keyGenerator !== undefined ||
    options.rateLimit?.message !== undefined ||
    options.rateLimit?.skipHealthChecks !== undefined ||
    options.rateLimit?.maxMemoryFallbackEntries !== undefined
      ? createRateLimiter({
          namespace: options.rateLimit.namespace ?? 'api:general',
          windowMs: options.rateLimit.windowMs ?? 15 * 60 * 1_000,
          limit: options.rateLimit.limit ?? 100,
          env,
          logger,
          ...(options.rateLimit.onRedisUnavailable !== undefined
            ? { onRedisUnavailable: options.rateLimit.onRedisUnavailable }
            : {}),
          ...(options.rateLimit.getRedisClient !== undefined
            ? { getRedisClient: options.rateLimit.getRedisClient }
            : {}),
          ...(options.rateLimit.keyGenerator !== undefined
            ? { keyGenerator: options.rateLimit.keyGenerator }
            : {}),
          ...(options.rateLimit.message !== undefined
            ? { message: options.rateLimit.message }
            : {}),
          ...(options.rateLimit.skipHealthChecks !== undefined
            ? { skipHealthChecks: options.rateLimit.skipHealthChecks }
            : {}),
          skip: (req) => {
            const p = (req.originalUrl.split('?')[0] ?? req.path).trim();
            return (
              p.startsWith('/api/v1/webhooks/') ||
              p.startsWith('/api/v1/storage/local/download/')
            );
          },
          ...(options.rateLimit.maxMemoryFallbackEntries !== undefined
            ? {
                maxMemoryFallbackEntries:
                  options.rateLimit.maxMemoryFallbackEntries,
              }
            : {}),
        })
      : createGeneralApiRateLimiter({
          env,
          logger,
          ...(options.rateLimit?.onRedisUnavailable !== undefined
            ? { onRedisUnavailable: options.rateLimit.onRedisUnavailable }
            : {}),
          ...(options.rateLimit?.getRedisClient !== undefined
            ? { getRedisClient: options.rateLimit.getRedisClient }
            : {}),
        });

  const authRateLimitOpts = options.authRateLimit;
  const sharedRedisOverride =
    authRateLimitOpts?.getRedisClient ?? options.rateLimit?.getRedisClient;
  const sharedFailurePolicy =
    authRateLimitOpts?.onRedisUnavailable ??
    options.rateLimit?.onRedisUnavailable;
  const authNamespacePrefix =
    authRateLimitOpts?.namespacePrefix ?? authRateLimitOpts?.namespace;

  // Dedicated generous limiter for cryptographically signed media downloads
  // (images, voice notes, and HTTP 206 video range chunks) so playback never
  // trips the 100 req / 15 min general API limiter while remaining DoS-bounded.
  const signedMediaDownloadLimiter = createRateLimiter({
    namespace: 'storage:signed-download',
    windowMs: 15 * 60 * 1_000,
    limit: 600,
    env,
    logger,
    ...(sharedFailurePolicy !== undefined
      ? { onRedisUnavailable: sharedFailurePolicy }
      : {}),
    ...(sharedRedisOverride !== undefined
      ? { getRedisClient: sharedRedisOverride }
      : {}),
  });

  app.use('/api/v1/storage/local/download', signedMediaDownloadLimiter);

  const authRateLimiters = createAuthOperationRateLimiters({
    env,
    logger,
    ...(authNamespacePrefix !== undefined
      ? { namespacePrefix: authNamespacePrefix }
      : {}),
    ...(authRateLimitOpts?.windowMs !== undefined
      ? { windowMs: authRateLimitOpts.windowMs }
      : {}),
    ...(authRateLimitOpts?.limit !== undefined
      ? { limit: authRateLimitOpts.limit }
      : {}),
    ...(authRateLimitOpts?.accountLimit !== undefined
      ? { accountLimit: authRateLimitOpts.accountLimit }
      : {}),
    ...(authRateLimitOpts?.maxMemoryFallbackEntries !== undefined
      ? {
          maxMemoryFallbackEntries:
            authRateLimitOpts.maxMemoryFallbackEntries,
        }
      : {}),
    ...(sharedFailurePolicy !== undefined
      ? { onRedisUnavailable: sharedFailurePolicy }
      : {}),
    ...(sharedRedisOverride !== undefined
      ? { getRedisClient: sharedRedisOverride }
      : {}),
  });

  app.use('/api', generalApiLimiter);

  // Dedicated high-risk operational rate limiters (mounted AFTER authenticate/optionalAuthenticate
  // inside each router so authenticated requests are keyed strictly by `user:<userId>`).
  const checkoutSessionLimiter = createRateLimiter({
    namespace: 'api:checkout:session',
    windowMs: 15 * 60 * 1_000,
    limit: options.operationalRateLimit?.checkoutLimit ?? 20,
    env,
    logger,
    skipHealthChecks: false,
    ...(sharedFailurePolicy !== undefined
      ? { onRedisUnavailable: sharedFailurePolicy }
      : {}),
    ...(sharedRedisOverride !== undefined
      ? { getRedisClient: sharedRedisOverride }
      : {}),
  });

  const videoPlaybackLimiter = createRateLimiter({
    namespace: 'api:lms:playback',
    windowMs: 5 * 60 * 1_000,
    limit: options.operationalRateLimit?.playbackLimit ?? 60,
    env,
    logger,
    skipHealthChecks: false,
    ...(sharedFailurePolicy !== undefined
      ? { onRedisUnavailable: sharedFailurePolicy }
      : {}),
    ...(sharedRedisOverride !== undefined
      ? { getRedisClient: sharedRedisOverride }
      : {}),
  });

  const reportExportLimiter = createRateLimiter({
    namespace: 'api:reports:export',
    windowMs: 15 * 60 * 1_000,
    limit: options.operationalRateLimit?.reportExportLimit ?? 20,
    env,
    logger,
    skipHealthChecks: false,
    ...(sharedFailurePolicy !== undefined
      ? { onRedisUnavailable: sharedFailurePolicy }
      : {}),
    ...(sharedRedisOverride !== undefined
      ? { getRedisClient: sharedRedisOverride }
      : {}),
  });

  const communityMessageLimiter = createRateLimiter({
    namespace: 'api:community:message',
    windowMs: 60 * 1_000,
    limit: 30,
    env,
    logger,
    skipHealthChecks: false,
    ...(sharedFailurePolicy !== undefined
      ? { onRedisUnavailable: sharedFailurePolicy }
      : {}),
    ...(sharedRedisOverride !== undefined
      ? { getRedisClient: sharedRedisOverride }
      : {}),
  });

  const communityUploadLimiter = createRateLimiter({
    namespace: 'api:community:upload',
    windowMs: 5 * 60 * 1_000,
    limit: 30,
    env,
    logger,
    skipHealthChecks: false,
    ...(sharedFailurePolicy !== undefined
      ? { onRedisUnavailable: sharedFailurePolicy }
      : {}),
    ...(sharedRedisOverride !== undefined
      ? { getRedisClient: sharedRedisOverride }
      : {}),
  });
  const jsonBodyParser = express.json({ limit: '100kb' });
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/v1/webhooks/')) {
      next();
      return;
    }
    jsonBodyParser(req, res, next);
  });
  app.use(cookieParser());

  // IAM services & routers (wired with optional test DI for isolated DB/email)
  const emailProvider =
    options.emailProvider ?? new SmtpEmailProvider(env, logger);
  const auditService = new AuditService({
    logger,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });
  const authenticate = createAuthenticateMiddleware({
    env,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });
  const optionalAuthenticate = createOptionalAuthenticateMiddleware({
    env,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });

  const storageSigningSecret = crypto
    .createHmac('sha256', env.jwtAccessSecret)
    .update('local-storage-signing-v1')
    .digest('hex');

  const storageProvider: IStorageProvider =
    options.storageProvider ??
    (env.isProduction
      ? new S3StorageProvider({
          bucket: process.env.S3_BUCKET,
          region: process.env.S3_REGION,
          endpoint: process.env.S3_ENDPOINT,
          accessKeyId: process.env.S3_ACCESS_KEY_ID,
          secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
          publicBaseUrl: process.env.S3_PUBLIC_BASE_URL,
        })
      : new LocalStorageProvider({
          rootDir: path.resolve(process.cwd(), '.local-storage'),
          signingSecret: storageSigningSecret,
        }));

  const authService = new AuthService({
    env,
    emailProvider,
    auditService,
    logger,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });
  const authController = new AuthController(authService, env);

  const usersService = new UsersService({
    auditService,
    isTest: env.isTest,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
    ...(env.isTest && options.usersTestHooks !== undefined
      ? { testHooks: options.usersTestHooks }
      : {}),
  });
  const usersController = new UsersController(usersService, env);

  const rolesService = new RolesService({
    auditService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });

  // Phase 2 E-Commerce Catalog, Variants & Inventory modules
  const categoriesService = new CategoriesService({
    auditService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });
  const categoriesController = new CategoriesController(categoriesService);

  const inventoryService = new InventoryService({
    auditService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });
  const inventoryController = new InventoryController(inventoryService);

  const variantsService = new VariantsService({
    inventoryService,
    auditService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });
  const variantsController = new VariantsController(variantsService);

  const productsService = new ProductsService({
    categoriesService,
    variantsService,
    inventoryService,
    auditService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });
  const productsController = new ProductsController(productsService);

  const videoSigningSecret = crypto
    .createHmac('sha256', env.jwtAccessSecret)
    .update('local-video-signing-v1')
    .digest('hex');
  const videoWebhookSecret = crypto
    .createHmac('sha256', env.jwtAccessSecret)
    .update('local-video-webhook-v1')
    .digest('hex');

  const videoProvider: IVideoProvider =
    options.videoProvider ??
    (env.isProduction
      ? new BunnyStreamVideoProvider({
          libraryId: process.env.BUNNY_STREAM_LIBRARY_ID,
          apiKey: process.env.BUNNY_STREAM_API_KEY,
          cdnHostname: process.env.BUNNY_STREAM_CDN_HOSTNAME,
          tokenAuthKey: process.env.BUNNY_STREAM_TOKEN_AUTH_KEY,
          webhookSecret: process.env.BUNNY_STREAM_WEBHOOK_SECRET,
        })
      : new LocalDevVideoProvider({
          rootDir: path.resolve(process.cwd(), '.local-videos'),
          signingSecret: videoSigningSecret,
          webhookSecret: videoWebhookSecret,
        }));

  // Phase 3 LMS Core, Video Hosting, Enrollments & Progress modules
  const videosService = new VideosService({
    videoProvider,
    auditService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });
  const enrollmentsService = new EnrollmentsService({
    auditService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });
  const progressService = new ProgressService({
    enrollmentsService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });
  const lessonsService = new LessonsService({
    videosService,
    enrollmentsService,
    progressService,
    auditService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });
  const sectionsService = new SectionsService({
    lessonsService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });
  const coursesService = new CoursesService({
    categoriesService,
    sectionsService,
    lessonsService,
    videosService,
    enrollmentsService,
    auditService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });

  // Phase 4 Unified Cart, Coupons, Checkout, Orders & Payments modules
  const mockPaymentWebhookSecret = crypto
    .createHmac('sha256', env.jwtAccessSecret)
    .update('mock-payment-webhook-v1')
    .digest('hex');

  const paymentRegistry =
    options.paymentRegistry ??
    new PaymentProviderRegistry({
      isProduction: env.isProduction,
      mockWebhookSecret: mockPaymentWebhookSecret,
      enableMockInNonProd: !env.isProduction,
    });

  const couponsService = new CouponsService({
    auditService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });

  const cartService = new CartService({
    productsService,
    variantsService,
    inventoryService,
    coursesService,
    enrollmentsService,
    couponsService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });

  const paymentsService = new PaymentsService({
    paymentRegistry,
    storageProvider,
    auditService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });

  const ordersService = new OrdersService({
    cartService,
    inventoryService,
    enrollmentsService,
    couponsService,
    paymentsService,
    paymentRegistry,
    usersService,
    auditService,
    emailProvider,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });

  // Phase 5 LMS Assessments, Lab Assignments, Certificates & Reviews modules
  const quizzesService = new QuizzesService({
    coursesService,
    lessonsService,
    enrollmentsService,
    progressService,
    auditService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });

  const assignmentsService = new AssignmentsService({
    coursesService,
    lessonsService,
    enrollmentsService,
    progressService,
    storageProvider,
    auditService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });

  const certificatesService = new CertificatesService({
    coursesService,
    enrollmentsService,
    quizzesService,
    assignmentsService,
    usersService,
    auditService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });

  ordersService.setCertificatesRevoker(certificatesService);

  const reviewsService = new ReviewsService({
    coursesService,
    enrollmentsService,
    productsService,
    ordersService,
    usersService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });

  // Phase 7 Unified Admin Dashboard, Analytics, Reports & Platform Settings
  const settingsService = new SettingsService({
    auditService,
    isProduction: env.isProduction,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });

  const analyticsService = new AnalyticsService({
    ordersService,
    usersService,
    inventoryService,
    paymentsService,
    coursesService,
    enrollmentsService,
    certificatesService,
    couponsService,
    assignmentsService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });

  const reportsService = new ReportsService({
    ordersService,
    inventoryService,
    enrollmentsService,
    certificatesService,
    couponsService,
    coursesService,
    auditService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });

  const communityService = new CommunityService({
    coursesService,
    enrollmentsService,
    storageProvider,
    auditService,
    ...(options.connection !== undefined
      ? { connection: options.connection }
      : {}),
  });

  app.locals.ordersService = ordersService;
  app.locals.analyticsService = analyticsService;
  app.locals.settingsService = settingsService;

  app.use(
    '/api',
    createApiRouter({
      v1: {
        health: {
          logger,
          ...options.healthChecks,
        },
        auth: {
          controller: authController,
          authenticate,
          rateLimiters: authRateLimiters,
        },
        users: {
          controller: usersController,
          authenticate,
          sensitiveRateLimiter: authRateLimiters.changePassword,
        },
        roles: {
          rolesService,
          authenticate,
        },
        audit: {
          auditService,
          authenticate,
        },
        categories: {
          controller: categoriesController,
          authenticate,
          optionalAuthenticate,
        },
        products: {
          controller: productsController,
          variantsController,
          authenticate,
          optionalAuthenticate,
        },
        variants: {
          controller: variantsController,
          authenticate,
        },
        inventory: {
          controller: inventoryController,
          authenticate,
        },
        storage: {
          storageProvider,
          authenticate,
        },
        courses: {
          coursesService,
          sectionsService,
          enrollmentsService,
          authenticate,
          optionalAuthenticate,
        },
        community: {
          communityService,
          authenticate,
          messageRateLimiter: communityMessageLimiter,
          uploadRateLimiter: communityUploadLimiter,
        },
        sections: {
          sectionsService,
          lessonsService,
          authenticate,
        },
        lessons: {
          lessonsService,
          authenticate,
          optionalAuthenticate,
          videoPlaybackLimiter,
        },
        videos: {
          videosService,
          videoProvider,
          authenticate,
        },
        enrollments: {
          enrollmentsService,
          progressService,
          authenticate,
        },
        progress: {
          progressService,
          authenticate,
        },
        cart: {
          cartService,
          authenticate,
          optionalAuthenticate,
        },
        coupons: {
          couponsService,
          authenticate,
        },
        orders: {
          ordersService,
          authenticate,
          checkoutSessionLimiter,
        },
        payments: {
          paymentsService,
          cartService,
          authenticate,
          optionalAuthenticate,
        },
        quizzes: {
          quizzesService,
          authenticate,
        },
        assignments: {
          assignmentsService,
          authenticate,
        },
        certificates: {
          certificatesService,
          authenticate,
        },
        reviews: {
          reviewsService,
          authenticate,
        },
        settings: {
          settingsService,
          authenticate,
        },
        analytics: {
          analyticsService,
          authenticate,
        },
        reports: {
          reportsService,
          authenticate,
          reportExportLimiter,
        },
      },
    })
  );

  // Optional hook for mounting isolated infrastructure/middleware test routes
  if (options.registerRoutes) {
    options.registerRoutes(app);
  }

  app.use(notFoundMiddleware);
  app.use(createErrorHandler(env, logger));

  return app;
}
