import { Router, type RequestHandler } from 'express';
import {
  PERMISSIONS,
  adminListAuditLogsQuerySchema,
  type AdminListAuditLogsQueryDto,
} from '@robotics-platform/shared';
import { requireAllPermissions } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { AuditService } from './audit.service.js';

export interface AuditRouterDeps {
  auditService: AuditService;
  authenticate: RequestHandler;
}

export function createAuditRouter(deps: AuditRouterDeps): Router {
  const router = Router();

  router.get(
    '/',
    deps.authenticate,
    requireAllPermissions(PERMISSIONS.AUDIT_READ_ANY),
    validateRequest({ query: adminListAuditLogsQuerySchema }),
    async (req, res) => {
      const query = req.validated?.query as AdminListAuditLogsQueryDto;
      const { items, pagination } = await deps.auditService.list(query);
      sendSuccess(res, items, 200, pagination);
    }
  );

  return router;
}
