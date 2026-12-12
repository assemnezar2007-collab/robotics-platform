import { Router, type RequestHandler } from 'express';
import {
  forgotPasswordRequestSchema,
  loginRequestSchema,
  registerRequestSchema,
  resendVerificationRequestSchema,
  resetPasswordRequestSchema,
  verifyEmailRequestSchema,
} from '@robotics-platform/shared';
import type { AuthOperationRateLimiters } from '../../middleware/rate-limit.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import type { AuthController } from './auth.controller.js';

export interface AuthRouterDeps {
  controller: AuthController;
  authenticate: RequestHandler;
  rateLimiters: AuthOperationRateLimiters;
}

export function createAuthRouter(deps: AuthRouterDeps): Router {
  const router = Router();
  const { controller, authenticate, rateLimiters } = deps;

  router.post(
    '/register',
    ...rateLimiters.register,
    validateRequest({ body: registerRequestSchema }),
    controller.register
  );

  router.post(
    '/login',
    ...rateLimiters.login,
    validateRequest({ body: loginRequestSchema }),
    controller.login
  );

  router.post('/refresh', ...rateLimiters.refresh, controller.refresh);

  router.post('/logout', authenticate, controller.logout);

  router.post('/logout-all', authenticate, controller.logoutAll);

  router.post(
    '/verify-email',
    ...rateLimiters.verifyEmail,
    validateRequest({ body: verifyEmailRequestSchema }),
    controller.verifyEmail
  );

  router.post(
    '/resend-verification',
    ...rateLimiters.resendVerification,
    validateRequest({ body: resendVerificationRequestSchema }),
    controller.resendVerification
  );

  router.post(
    '/forgot-password',
    ...rateLimiters.forgotPassword,
    validateRequest({ body: forgotPasswordRequestSchema }),
    controller.forgotPassword
  );

  router.post(
    '/reset-password',
    ...rateLimiters.resetPassword,
    validateRequest({ body: resetPasswordRequestSchema }),
    controller.resetPassword
  );

  router.get('/me', authenticate, controller.me);

  return router;
}
