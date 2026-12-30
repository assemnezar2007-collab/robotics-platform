import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  objectIdParamSchema,
  revokeCertificateRequestSchema,
  type RevokeCertificateRequestDto,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import {
  requireAllPermissions,
  requireAnyPermission,
} from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { CertificatesService } from './certificate.service.js';

const courseIdParamsSchema = z.object({ courseId: objectIdParamSchema });
const certificateIdParamsSchema = z.object({ id: objectIdParamSchema });
const certificateCodeParamsSchema = z.object({
  code: z
    .string()
    .trim()
    .min(4)
    .max(64)
    .regex(/^[A-Za-z0-9-]+$/, 'Invalid certificate code format'),
});

export interface CertificatesRouterDeps {
  certificatesService: CertificatesService;
  authenticate: RequestHandler;
}

export function createCourseCertificateRouter(
  deps: CertificatesRouterDeps
): Router {
  const router = Router();
  const { certificatesService, authenticate } = deps;

  router.post(
    '/:courseId/certificate/claim',
    authenticate,
    requireAllPermissions(PERMISSIONS.ENROLLMENTS_READ_OWN),
    validateRequest({ params: courseIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const cert = await certificatesService.claimCertificate(
        req.auth,
        String(req.params.courseId ?? ''),
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, cert, 201);
    }
  );

  return router;
}

export function createCertificatesRouter(deps: CertificatesRouterDeps): Router {
  const router = Router();
  const { certificatesService, authenticate } = deps;

  router.get(
    '/me',
    authenticate,
    requireAllPermissions(PERMISSIONS.ENROLLMENTS_READ_OWN),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const certs = await certificatesService.listMyCertificates(req.auth);
      sendSuccess(res, certs, 200);
    }
  );

  // Public verification endpoint (no auth required)
  router.get(
    '/verify/:code',
    validateRequest({ params: certificateCodeParamsSchema }),
    async (req, res) => {
      const verification = await certificatesService.verifyByCode(
        String(req.params.code ?? '')
      );
      sendSuccess(res, verification, 200);
    }
  );

  return router;
}

export function createAdminCertificatesRouter(
  deps: CertificatesRouterDeps
): Router {
  const router = Router();
  const { certificatesService, authenticate } = deps;

  router.patch(
    '/:id/revoke',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.COURSES_PUBLISH,
      PERMISSIONS.ENROLLMENTS_MANAGE_ANY
    ),
    validateRequest({
      params: certificateIdParamsSchema,
      body: revokeCertificateRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const revoked = await certificatesService.adminRevokeCertificate(
        req.auth,
        String(req.params.id ?? ''),
        req.body as RevokeCertificateRequestDto,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, revoked, 200);
    }
  );

  return router;
}
