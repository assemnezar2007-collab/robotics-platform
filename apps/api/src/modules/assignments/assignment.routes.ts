import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  assignmentUploadUrlRequestSchema,
  createAssignmentRequestSchema,
  gradeSubmissionRequestSchema,
  listInstructorSubmissionsQuerySchema,
  objectIdParamSchema,
  submitAssignmentRequestSchema,
  updateAssignmentRequestSchema,
  type AssignmentUploadUrlRequestDto,
  type CreateAssignmentRequestDto,
  type GradeSubmissionRequestDto,
  type ListInstructorSubmissionsQueryDto,
  type SubmitAssignmentRequestDto,
  type UpdateAssignmentRequestDto,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import {
  requireAllPermissions,
  requireAnyPermission,
} from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { AssignmentsService } from './assignment.service.js';

const lessonIdParamsSchema = z.object({ lessonId: objectIdParamSchema });
const assignmentIdParamsSchema = z.object({
  assignmentId: objectIdParamSchema,
});
const submissionIdParamsSchema = z.object({
  submissionId: objectIdParamSchema,
});
const submissionAttachmentParamsSchema = z.object({
  submissionId: objectIdParamSchema,
  attachmentIndex: z.coerce.number().int().min(0).max(20),
});

export interface AssignmentsRouterDeps {
  assignmentsService: AssignmentsService;
  authenticate: RequestHandler;
}

export function createLessonAssignmentRouter(
  deps: AssignmentsRouterDeps
): Router {
  const router = Router();
  const { assignmentsService, authenticate } = deps;

  router.post(
    '/:lessonId/assignment',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({
      params: lessonIdParamsSchema,
      body: createAssignmentRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const created = await assignmentsService.createOrReplaceAssignment(
        req.auth,
        String(req.params.lessonId ?? ''),
        req.body as CreateAssignmentRequestDto,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, created, 201);
    }
  );

  router.get(
    '/:lessonId/assignment',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.ENROLLMENTS_READ_OWN,
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({ params: lessonIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const assignment = await assignmentsService.getAssignmentByLesson(
        req.auth,
        String(req.params.lessonId ?? '')
      );
      sendSuccess(res, assignment, 200);
    }
  );

  return router;
}

export function createAssignmentsRouter(deps: AssignmentsRouterDeps): Router {
  const router = Router();
  const { assignmentsService, authenticate } = deps;

  router.get(
    '/:assignmentId',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.ENROLLMENTS_READ_OWN,
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({ params: assignmentIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const assignment = await assignmentsService.getAssignmentById(
        req.auth,
        String(req.params.assignmentId ?? '')
      );
      sendSuccess(res, assignment, 200);
    }
  );

  router.patch(
    '/:assignmentId',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({
      params: assignmentIdParamsSchema,
      body: updateAssignmentRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const updated = await assignmentsService.updateAssignment(
        req.auth,
        String(req.params.assignmentId ?? ''),
        req.body as UpdateAssignmentRequestDto,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, updated, 200);
    }
  );

  router.post(
    '/:assignmentId/upload-url',
    authenticate,
    requireAllPermissions(PERMISSIONS.ENROLLMENTS_READ_OWN),
    validateRequest({
      params: assignmentIdParamsSchema,
      body: assignmentUploadUrlRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const result = await assignmentsService.requestAttachmentUploadUrl(
        req.auth,
        String(req.params.assignmentId ?? ''),
        req.body as AssignmentUploadUrlRequestDto
      );
      sendSuccess(res, result, 201);
    }
  );

  router.post(
    '/:assignmentId/submissions',
    authenticate,
    requireAllPermissions(PERMISSIONS.ENROLLMENTS_READ_OWN),
    validateRequest({
      params: assignmentIdParamsSchema,
      body: submitAssignmentRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const created = await assignmentsService.submitAssignment(
        req.auth,
        String(req.params.assignmentId ?? ''),
        req.body as SubmitAssignmentRequestDto
      );
      sendSuccess(res, created, 201);
    }
  );

  router.get(
    '/:assignmentId/submissions/me',
    authenticate,
    requireAllPermissions(PERMISSIONS.ENROLLMENTS_READ_OWN),
    validateRequest({ params: assignmentIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const submissions = await assignmentsService.listMySubmissions(
        req.auth,
        String(req.params.assignmentId ?? '')
      );
      sendSuccess(res, submissions, 200);
    }
  );

  return router;
}

export function createInstructorSubmissionsRouter(
  deps: AssignmentsRouterDeps
): Router {
  const router = Router();
  const { assignmentsService, authenticate } = deps;

  router.get(
    '/submissions',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({ query: listInstructorSubmissionsQuerySchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const query = req.validated?.query as ListInstructorSubmissionsQueryDto;
      const { items, pagination } =
        await assignmentsService.listInstructorSubmissions(req.auth, query);
      sendSuccess(res, items, 200, pagination);
    }
  );

  return router;
}

export function createSubmissionsRouter(deps: AssignmentsRouterDeps): Router {
  const router = Router();
  const { assignmentsService, authenticate } = deps;

  router.patch(
    '/:submissionId/grade',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({
      params: submissionIdParamsSchema,
      body: gradeSubmissionRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const graded = await assignmentsService.gradeSubmission(
        req.auth,
        String(req.params.submissionId ?? ''),
        req.body as GradeSubmissionRequestDto,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, graded, 200);
    }
  );

  router.get(
    '/:submissionId/attachments/:attachmentIndex/download-url',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.ENROLLMENTS_READ_OWN,
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({ params: submissionAttachmentParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const params = req.validated?.params as {
        submissionId: string;
        attachmentIndex: number;
      };
      const signed =
        await assignmentsService.getSubmissionAttachmentDownloadUrl(
          req.auth,
          params.submissionId,
          params.attachmentIndex
        );
      sendSuccess(res, signed, 200);
    }
  );

  return router;
}
