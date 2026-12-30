import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  adminGrantEnrollmentSchema,
  adminUpdateEnrollmentStatusSchema,
  objectIdParamSchema,
  type AdminGrantEnrollmentDto,
  type AdminUpdateEnrollmentStatusDto,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import { requireAllPermissions } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { ProgressService } from '../progress/progress.service.js';
import type { EnrollmentsService } from './enrollment.service.js';

const courseIdParamsSchema = z.object({ courseId: objectIdParamSchema });
const enrollmentIdParamsSchema = z.object({ id: objectIdParamSchema });

export interface EnrollmentsRouterDeps {
  enrollmentsService: EnrollmentsService;
  progressService: ProgressService;
  authenticate: RequestHandler;
}

export function createEnrollmentsRouter(deps: EnrollmentsRouterDeps): Router {
  const router = Router();
  const { enrollmentsService, progressService, authenticate } = deps;

  router.get(
    '/me',
    authenticate,
    requireAllPermissions(PERMISSIONS.ENROLLMENTS_READ_OWN),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const items = await enrollmentsService.listMyEnrollments(req.auth);
      sendSuccess(res, items, 200);
    }
  );

  router.get(
    '/me/:courseId',
    authenticate,
    requireAllPermissions(PERMISSIONS.ENROLLMENTS_READ_OWN),
    validateRequest({ params: courseIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const courseId = String(req.params.courseId ?? '');
      const enrollment = await enrollmentsService.getMyEnrollmentForCourse(
        req.auth,
        courseId
      );
      const lessonsProgress = await progressService.listMyCourseProgress(
        req.auth,
        courseId
      );
      sendSuccess(res, { enrollment, lessonsProgress }, 200);
    }
  );

  return router;
}

export function createAdminEnrollmentsRouter(deps: {
  enrollmentsService: EnrollmentsService;
  authenticate: RequestHandler;
}): Router {
  const router = Router();
  const { enrollmentsService, authenticate } = deps;

  router.post(
    '/',
    authenticate,
    requireAllPermissions(PERMISSIONS.ENROLLMENTS_MANAGE_ANY),
    validateRequest({ body: adminGrantEnrollmentSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const dto = req.body as AdminGrantEnrollmentDto;
      const created = await enrollmentsService.adminGrantEnrollment(
        req.auth,
        dto,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, created, 201);
    }
  );

  router.patch(
    '/:id/status',
    authenticate,
    requireAllPermissions(PERMISSIONS.ENROLLMENTS_MANAGE_ANY),
    validateRequest({
      params: enrollmentIdParamsSchema,
      body: adminUpdateEnrollmentStatusSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const dto = req.body as AdminUpdateEnrollmentStatusDto;
      const updated = await enrollmentsService.adminUpdateEnrollmentStatus(
        req.auth,
        String(req.params.id ?? ''),
        dto,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, updated, 200);
    }
  );

  return router;
}
