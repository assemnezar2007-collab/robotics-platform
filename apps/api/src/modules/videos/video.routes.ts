import express, { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  createVideoUploadIntentSchema,
  objectIdParamSchema,
  type CreateVideoUploadIntentDto,
} from '@robotics-platform/shared';
import { UnauthorizedError, ValidationError } from '../../errors/index.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import {
  LocalDevVideoProvider,
  type IVideoProvider,
} from '../../providers/video/index.js';
import { sendSuccess } from '../../types/api-response.js';
import type { VideosService } from './video.service.js';

const assetIdParamsSchema = z.object({ assetId: objectIdParamSchema });

export interface VideosRouterDeps {
  videosService: VideosService;
  videoProvider: IVideoProvider;
  authenticate: RequestHandler;
}

export function createVideosRouter(deps: VideosRouterDeps): Router {
  const router = Router();
  const { videosService, videoProvider, authenticate } = deps;

  router.post(
    '/upload-intent',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_CREATE,
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({ body: createVideoUploadIntentSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const dto = req.body as CreateVideoUploadIntentDto;
      const result = await videosService.createUploadIntent(req.auth, dto, {
        ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
        ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
      });
      sendSuccess(res, result, 201);
    }
  );

  router.get(
    '/:assetId/status',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_CREATE,
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({ params: assetIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const asset = await videosService.getAssetStatus(
        req.auth,
        String(req.params.assetId ?? '')
      );
      sendSuccess(res, asset, 200);
    }
  );

  router.delete(
    '/:assetId',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_CREATE,
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({ params: assetIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const result = await videosService.deleteAsset(
        req.auth,
        String(req.params.assetId ?? ''),
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, result, 200);
    }
  );

  // Local dev direct upload & signed playback streaming endpoints
  if (videoProvider instanceof LocalDevVideoProvider) {
    router.put(
      '/local/upload/:token',
      express.raw({ type: '*/*', limit: '250mb' }),
      async (req, res) => {
        const token = String(req.params.token ?? '');
        const verified = videoProvider.verifyUploadToken(token);
        const body = req.body;
        if (!Buffer.isBuffer(body) || body.length === 0) {
          throw new ValidationError(
            [{ field: 'body', issue: 'Empty video upload body' }],
            'Empty video upload body'
          );
        }
        if (body.length > verified.maxSizeBytes) {
          throw new ValidationError(
            [{ field: 'body', issue: 'Uploaded video exceeds declared size limit' }],
            'Uploaded video exceeds declared size limit'
          );
        }
        const headerType = (req.header('content-type') ?? '')
          .split(';')[0]
          ?.trim()
          .toLowerCase();
        if (!headerType || headerType !== verified.mimeType.toLowerCase()) {
          throw new ValidationError(
            [{ field: 'content-type', issue: 'Mismatched video Content-Type' }],
            'Mismatched video Content-Type'
          );
        }

        await videosService.assertLocalAssetExists(verified.providerAssetId);
        await videoProvider.writeVideoBytes(verified.providerAssetId, body);
        await videosService.markLocalUploadReady(verified.providerAssetId);

        sendSuccess(
          res,
          {
            providerAssetId: verified.providerAssetId,
            status: 'ready',
            sizeBytes: body.length,
          },
          200
        );
      }
    );

    router.get('/local/stream/:token', async (req, res) => {
      const token = String(req.params.token ?? '');
      const verified = videoProvider.verifyPlaybackToken(token);
      const [bytes, mimeType] = await Promise.all([
        videoProvider.readVideoBytes(verified.providerAssetId),
        videosService.getLocalAssetMimeType(verified.providerAssetId),
      ]);

      res.setHeader('Content-Type', mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.status(200).send(bytes);
    });
  }

  return router;
}

export function createVideoWebhookRouter(
  videosService: VideosService
): Router {
  const router = Router();
  router.post(
    '/',
    express.raw({ type: '*/*', limit: '1mb' }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body)) {
        throw new ValidationError(
          [{ field: 'body', issue: 'Raw webhook request body is required' }],
          'Raw webhook request body is required'
        );
      }
      const updated = await videosService.handleWebhook({
        rawBody: req.body,
        headers: req.headers,
      });
      sendSuccess(res, updated, 200);
    }
  );
  return router;
}
