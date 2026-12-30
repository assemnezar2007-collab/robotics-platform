import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  adminUpdateCourseStatusSchema,
  createCourseRequestSchema,
  createSectionRequestSchema,
  listCoursesQuerySchema,
  objectIdParamSchema,
  reorderSectionsRequestSchema,
  slugSchema,
  updateCourseRequestSchema,
  type AdminUpdateCourseStatusDto,
  type CreateCourseRequestDto,
  type CreateSectionRequestDto,
  type ListCoursesQueryDto,
  type ReorderSectionsRequestDto,
  type UpdateCourseRequestDto,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import {
  requireAllPermissions,
  requireAnyPermission,
} from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { EnrollmentsService } from '../enrollments/enrollment.service.js';
import type { SectionsService } from '../sections/section.service.js';
import type { CoursesService } from './course.service.js';

const courseIdParamsSchema = z.object({ id: objectIdParamSchema });
const nestedCourseIdParamsSchema = z.object({ courseId: objectIdParamSchema });
const slugParamsSchema = z.object({ slug: slugSchema });

export interface CoursesRouterDeps {
  coursesService: CoursesService;
  sectionsService: SectionsService;
  enrollmentsService: EnrollmentsService;
  authenticate: RequestHandler;
  optionalAuthenticate?: RequestHandler;
}

export function createCoursesRouter(deps: CoursesRouterDeps): Router {
  const router = Router();
  const {
    coursesService,
    sectionsService,
    enrollmentsService,
    authenticate,
    optionalAuthenticate,
  } = deps;

  const optAuth: RequestHandler[] = optionalAuthenticate
    ? [optionalAuthenticate]
    : [];

  router.get(
    '/',
    ...optAuth,
    validateRequest({ query: listCoursesQuerySchema }),
    async (req, res) => {
      const query = req.validated?.query as ListCoursesQueryDto;
      const isAdmin =
        req.auth?.permissions.includes(PERMISSIONS.COURSES_UPDATE_ANY) === true ||
        req.auth?.permissions.includes(PERMISSIONS.COURSES_PUBLISH) === true;
      const { items, pagination } = await coursesService.listCourses(query, {
        isAdmin,
      });
      sendSuccess(res, items, 200, pagination);
    }
  );

  // Must come before /:slug so "instructor" is not parsed as a slug
  router.get(
    '/instructor/mine',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_CREATE,
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const items = await coursesService.listInstructorCourses(req.auth);
      sendSuccess(res, items, 200);
    }
  );

  router.get(
    '/:slug',
    ...optAuth,
    validateRequest({ params: slugParamsSchema }),
    async (req, res) => {
      const course = await coursesService.getCourseBySlug(
        String(req.params.slug ?? ''),
        req.auth
      );
      sendSuccess(res, course, 200);
    }
  );

  router.post(
    '/',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_CREATE,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({ body: createCourseRequestSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const dto = req.body as CreateCourseRequestDto;
      const created = await coursesService.createCourse(req.auth, dto, {
        ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
        ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
      });
      sendSuccess(res, created, 201);
    }
  );

  router.patch(
    '/:id',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({
      params: courseIdParamsSchema,
      body: updateCourseRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const dto = req.body as UpdateCourseRequestDto;
      const updated = await coursesService.updateCourse(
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

  router.post(
    '/:id/submit-review',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({ params: courseIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const updated = await coursesService.submitForReview(
        req.auth,
        String(req.params.id ?? ''),
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, updated, 200);
    }
  );

  router.patch(
    '/:id/status',
    authenticate,
    requireAllPermissions(PERMISSIONS.COURSES_PUBLISH),
    validateRequest({
      params: courseIdParamsSchema,
      body: adminUpdateCourseStatusSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const dto = req.body as AdminUpdateCourseStatusDto;
      const updated = await coursesService.adminUpdateStatus(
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

  router.delete(
    '/:id',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({ params: courseIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const result = await coursesService.deleteCourse(
        req.auth,
        String(req.params.id ?? ''),
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, result, 200);
    }
  );

  // Nested Sections & Free Self-Enrollment routes
  router.post(
    '/:courseId/sections',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({
      params: nestedCourseIdParamsSchema,
      body: createSectionRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const dto = req.body as CreateSectionRequestDto;
      const created = await sectionsService.createSection(
        req.auth,
        String(req.params.courseId ?? ''),
        dto
      );
      sendSuccess(res, created, 201);
    }
  );

  router.patch(
    '/:courseId/sections/reorder',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({
      params: nestedCourseIdParamsSchema,
      body: reorderSectionsRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const dto = req.body as ReorderSectionsRequestDto;
      const reordered = await sectionsService.reorderSections(
        req.auth,
        String(req.params.courseId ?? ''),
        dto
      );
      sendSuccess(res, reordered, 200);
    }
  );

  router.post(
    '/:courseId/enroll',
    authenticate,
    requireAllPermissions(PERMISSIONS.ENROLLMENTS_READ_OWN),
    validateRequest({ params: nestedCourseIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const enrollment = await enrollmentsService.selfEnrollFreeCourse(
        req.auth,
        String(req.params.courseId ?? '')
      );
      sendSuccess(res, enrollment, 201);
    }
  );

  return router;
}
