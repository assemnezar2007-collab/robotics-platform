import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  communityMediaUploadUrlRequestSchema,
  createCommunityMessageRequestSchema,
  listCommunityMessagesQuerySchema,
  objectIdParamSchema,
  type CommunityMediaUploadUrlRequestDto,
  type CreateCommunityMessageRequestDto,
  type ListCommunityMessagesQueryDto,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { CommunityService } from './community.service.js';

const courseIdParamsSchema = z.object({
  courseId: objectIdParamSchema,
});

const messageParamsSchema = z.object({
  courseId: objectIdParamSchema,
  messageId: objectIdParamSchema,
});

export interface CommunityRouterDeps {
  communityService: CommunityService;
  authenticate: RequestHandler;
  messageRateLimiter?: RequestHandler;
  uploadRateLimiter?: RequestHandler;
}

export function createCourseCommunityRouter(deps: CommunityRouterDeps): Router {
  const router = Router();
  const {
    communityService,
    authenticate,
    messageRateLimiter,
    uploadRateLimiter,
  } = deps;

  const messageGuard: RequestHandler[] = messageRateLimiter
    ? [authenticate, messageRateLimiter]
    : [authenticate];

  const uploadGuard: RequestHandler[] = uploadRateLimiter
    ? [authenticate, uploadRateLimiter]
    : [authenticate];

  router.get(
    '/:courseId/community/messages',
    authenticate,
    validateRequest({
      params: courseIdParamsSchema,
      query: listCommunityMessagesQuerySchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const query = req.validated?.query as ListCommunityMessagesQueryDto;
      const result = await communityService.listMessages(
        req.auth,
        String(req.params.courseId ?? ''),
        query
      );
      sendSuccess(res, result, 200);
    }
  );

  router.post(
    '/:courseId/community/upload-url',
    ...uploadGuard,
    validateRequest({
      params: courseIdParamsSchema,
      body: communityMediaUploadUrlRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const result = await communityService.requestMediaUploadUrl(
        req.auth,
        String(req.params.courseId ?? ''),
        req.body as CommunityMediaUploadUrlRequestDto
      );
      sendSuccess(res, result, 201);
    }
  );

  router.post(
    '/:courseId/community/messages',
    ...messageGuard,
    validateRequest({
      params: courseIdParamsSchema,
      body: createCommunityMessageRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const created = await communityService.createMessage(
        req.auth,
        String(req.params.courseId ?? ''),
        req.body as CreateCommunityMessageRequestDto,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, created, 201);
    }
  );

  router.delete(
    '/:courseId/community/messages/:messageId',
    authenticate,
    validateRequest({
      params: messageParamsSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const deleted = await communityService.deleteMessage(
        req.auth,
        String(req.params.courseId ?? ''),
        String(req.params.messageId ?? ''),
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, deleted, 200);
    }
  );

  router.get(
    '/:courseId/community/members',
    authenticate,
    validateRequest({
      params: courseIdParamsSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const result = await communityService.listMembers(
        req.auth,
        String(req.params.courseId ?? '')
      );
      sendSuccess(res, result, 200);
    }
  );

  return router;
}
