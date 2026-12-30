import { Router, type RequestHandler } from 'express';
import {
  PERMISSIONS,
  analyticsRangeQuerySchema,
  type AnalyticsRangeQueryDto,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import {
  requireAllPermissions,
  requireAnyPermission,
} from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { AnalyticsService } from './analytics.service.js';

export interface AnalyticsRouterDeps {
  analyticsService: AnalyticsService;
  authenticate: RequestHandler;
}

export function createAnalyticsRouter(deps: AnalyticsRouterDeps): Router {
  const router = Router();
  const { analyticsService, authenticate } = deps;

  router.get(
    '/admin/overview',
    authenticate,
    requireAllPermissions(PERMISSIONS.AUDIT_READ_ANY),
    validateRequest({ query: analyticsRangeQuerySchema }),
    async (req, res) => {
      const query = req.validated?.query as AnalyticsRangeQueryDto;
      const data = await analyticsService.getAdminOverview(query);
      sendSuccess(res, data, 200);
    }
  );

  router.get(
    '/admin/commerce',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.ORDERS_READ_ANY,
      PERMISSIONS.AUDIT_READ_ANY
    ),
    validateRequest({ query: analyticsRangeQuerySchema }),
    async (req, res) => {
      const query = req.validated?.query as AnalyticsRangeQueryDto;
      const data = await analyticsService.getAdminCommerce(query);
      sendSuccess(res, data, 200);
    }
  );

  router.get(
    '/admin/lms',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_PUBLISH,
      PERMISSIONS.ENROLLMENTS_READ_ANY,
      PERMISSIONS.AUDIT_READ_ANY
    ),
    async (_req, res) => {
      const data = await analyticsService.getAdminLms();
      sendSuccess(res, data, 200);
    }
  );

  router.get(
    '/instructor/overview',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_CREATE,
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const data = await analyticsService.getInstructorOverview(req.auth);
      sendSuccess(res, data, 200);
    }
  );

  return router;
}
