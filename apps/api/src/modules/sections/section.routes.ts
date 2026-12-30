import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  createLessonRequestSchema,
  objectIdParamSchema,
  reorderLessonsRequestSchema,
  updateSectionRequestSchema,
  type CreateLessonRequestDto,
  type ReorderLessonsRequestDto,
  type UpdateSectionRequestDto,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { LessonsService } from '../lessons/lesson.service.js';
import type { SectionsService } from './section.service.js';

const sectionIdParamsSchema = z.object({ sectionId: objectIdParamSchema });

export interface SectionsRouterDeps {
  sectionsService: SectionsService;
  lessonsService: LessonsService;
  authenticate: RequestHandler;
}

export function createSectionsRouter(deps: SectionsRouterDeps): Router {
  const router = Router();
  const { sectionsService, lessonsService, authenticate } = deps;

  router.patch(
    '/:sectionId',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({
      params: sectionIdParamsSchema,
      body: updateSectionRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const dto = req.body as UpdateSectionRequestDto;
      const updated = await sectionsService.updateSection(
        req.auth,
        String(req.params.sectionId ?? ''),
        dto
      );
      sendSuccess(res, updated, 200);
    }
  );

  router.delete(
    '/:sectionId',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({ params: sectionIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const result = await sectionsService.deleteSection(
        req.auth,
        String(req.params.sectionId ?? '')
      );
      sendSuccess(res, result, 200);
    }
  );

  router.post(
    '/:sectionId/lessons',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({
      params: sectionIdParamsSchema,
      body: createLessonRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const dto = req.body as CreateLessonRequestDto;
      const created = await lessonsService.createLesson(
        req.auth,
        String(req.params.sectionId ?? ''),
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
    '/:sectionId/lessons/reorder',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({
      params: sectionIdParamsSchema,
      body: reorderLessonsRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const dto = req.body as ReorderLessonsRequestDto;
      const reordered = await lessonsService.reorderLessons(
        req.auth,
        String(req.params.sectionId ?? ''),
        dto
      );
      sendSuccess(res, reordered, 200);
    }
  );

  return router;
}
