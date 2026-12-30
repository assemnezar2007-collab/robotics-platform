import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  createQuizRequestSchema,
  objectIdParamSchema,
  submitQuizAttemptRequestSchema,
  updateQuizRequestSchema,
  type CreateQuizRequestDto,
  type SubmitQuizAttemptRequestDto,
  type UpdateQuizRequestDto,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import {
  requireAllPermissions,
  requireAnyPermission,
} from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { QuizzesService } from './quiz.service.js';

const lessonIdParamsSchema = z.object({ lessonId: objectIdParamSchema });
const quizIdParamsSchema = z.object({ quizId: objectIdParamSchema });
const attemptIdParamsSchema = z.object({ attemptId: objectIdParamSchema });

export interface QuizzesRouterDeps {
  quizzesService: QuizzesService;
  authenticate: RequestHandler;
}

export function createLessonQuizRouter(deps: QuizzesRouterDeps): Router {
  const router = Router();
  const { quizzesService, authenticate } = deps;

  router.post(
    '/:lessonId/quiz',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({
      params: lessonIdParamsSchema,
      body: createQuizRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const created = await quizzesService.createOrReplaceQuiz(
        req.auth,
        String(req.params.lessonId ?? ''),
        req.body as CreateQuizRequestDto,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, created, 201);
    }
  );

  router.get(
    '/:lessonId/quiz/manage',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({ params: lessonIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const quiz = await quizzesService.getQuizForInstructorByLesson(
        req.auth,
        String(req.params.lessonId ?? '')
      );
      sendSuccess(res, quiz, 200);
    }
  );

  router.get(
    '/:lessonId/quiz',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.ENROLLMENTS_READ_OWN,
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({ params: lessonIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const quiz = await quizzesService.getQuizForStudentByLesson(
        req.auth,
        String(req.params.lessonId ?? '')
      );
      sendSuccess(res, quiz, 200);
    }
  );

  return router;
}

export function createQuizzesRouter(deps: QuizzesRouterDeps): Router {
  const router = Router();
  const { quizzesService, authenticate } = deps;

  router.patch(
    '/:quizId',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({
      params: quizIdParamsSchema,
      body: updateQuizRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const updated = await quizzesService.updateQuiz(
        req.auth,
        String(req.params.quizId ?? ''),
        req.body as UpdateQuizRequestDto,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, updated, 200);
    }
  );

  router.get(
    '/:quizId/take',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.ENROLLMENTS_READ_OWN,
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({ params: quizIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const quiz = await quizzesService.getQuizForStudent(
        req.auth,
        String(req.params.quizId ?? '')
      );
      sendSuccess(res, quiz, 200);
    }
  );

  router.post(
    '/:quizId/attempts',
    authenticate,
    requireAllPermissions(PERMISSIONS.ENROLLMENTS_READ_OWN),
    validateRequest({ params: quizIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const attempt = await quizzesService.startAttempt(
        req.auth,
        String(req.params.quizId ?? '')
      );
      sendSuccess(res, attempt, 201);
    }
  );

  router.get(
    '/:quizId/attempts/me',
    authenticate,
    requireAllPermissions(PERMISSIONS.ENROLLMENTS_READ_OWN),
    validateRequest({ params: quizIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const attempts = await quizzesService.listMyAttempts(
        req.auth,
        String(req.params.quizId ?? '')
      );
      sendSuccess(res, attempts, 200);
    }
  );

  return router;
}

export function createQuizAttemptsRouter(deps: QuizzesRouterDeps): Router {
  const router = Router();
  const { quizzesService, authenticate } = deps;

  router.post(
    '/:attemptId/submit',
    authenticate,
    requireAllPermissions(PERMISSIONS.ENROLLMENTS_READ_OWN),
    validateRequest({
      params: attemptIdParamsSchema,
      body: submitQuizAttemptRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const result = await quizzesService.submitAttempt(
        req.auth,
        String(req.params.attemptId ?? ''),
        req.body as SubmitQuizAttemptRequestDto
      );
      sendSuccess(res, result, 200);
    }
  );

  return router;
}
