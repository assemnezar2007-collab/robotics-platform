import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  objectIdParamSchema,
  updateLessonProgressSchema,
  type UpdateLessonProgressDto,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import { requireAllPermissions } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { ProgressService } from './progress.service.js';

const lessonIdParamsSchema = z.object({ lessonId: objectIdParamSchema });

export interface ProgressRouterDeps {
  progressService: ProgressService;
  authenticate: RequestHandler;
}

export function createProgressRouter(deps: ProgressRouterDeps): Router {
  const router = Router();
  const { progressService, authenticate } = deps;

  router.patch(
    '/lessons/:lessonId',
    authenticate,
    requireAllPermissions(PERMISSIONS.ENROLLMENTS_READ_OWN),
    validateRequest({
      params: lessonIdParamsSchema,
      body: updateLessonProgressSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const dto = req.body as UpdateLessonProgressDto;
      const result = await progressService.updateLessonProgress(
        req.auth,
        String(req.params.lessonId ?? ''),
        dto
      );
      sendSuccess(res, result, 200);
    }
  );

  return router;
}
