import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  objectIdParamSchema,
  updateLessonRequestSchema,
  type UpdateLessonRequestDto,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { LessonsService } from './lesson.service.js';

const lessonIdParamsSchema = z.object({ lessonId: objectIdParamSchema });

export interface LessonsRouterDeps {
  lessonsService: LessonsService;
  authenticate: RequestHandler;
  optionalAuthenticate?: RequestHandler;
  videoPlaybackLimiter?: RequestHandler;
}

export function createLessonsRouter(deps: LessonsRouterDeps): Router {
  const router = Router();
  const {
    lessonsService,
    authenticate,
    optionalAuthenticate,
    videoPlaybackLimiter,
  } = deps;

  const optAuth: RequestHandler[] = optionalAuthenticate
    ? [optionalAuthenticate]
    : [];
  const playbackRateLimit: RequestHandler[] = videoPlaybackLimiter
    ? [videoPlaybackLimiter]
    : [];

  router.get(
    '/:lessonId',
    ...optAuth,
    validateRequest({ params: lessonIdParamsSchema }),
    async (req, res) => {
      const lesson = await lessonsService.getLessonDetail(
        req.auth,
        String(req.params.lessonId ?? '')
      );
      sendSuccess(res, lesson, 200);
    }
  );

  router.get(
    '/:lessonId/playback',
    ...optAuth,
    ...playbackRateLimit,
    validateRequest({ params: lessonIdParamsSchema }),
    async (req, res) => {
      const playback = await lessonsService.getLessonPlayback(
        req.auth,
        String(req.params.lessonId ?? '')
      );
      sendSuccess(res, playback, 200);
    }
  );

  router.patch(
    '/:lessonId',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({
      params: lessonIdParamsSchema,
      body: updateLessonRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const dto = req.body as UpdateLessonRequestDto;
      const updated = await lessonsService.updateLesson(
        req.auth,
        String(req.params.lessonId ?? ''),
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
    '/:lessonId',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({ params: lessonIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const result = await lessonsService.deleteLesson(
        req.auth,
        String(req.params.lessonId ?? ''),
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, result, 200);
    }
  );

  return router;
}
