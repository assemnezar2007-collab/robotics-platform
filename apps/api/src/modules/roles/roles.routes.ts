import { Router, type RequestHandler } from 'express';
import {
  PERMISSIONS,
  adminUpdateRolePermissionsRequestSchema,
  roleCodeParamSchema,
  type AdminUpdateRolePermissionsRequestDto,
  type Role,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import { requireAllPermissions } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { RolesService } from './roles.service.js';

export interface RolesRouterDeps {
  rolesService: RolesService;
  authenticate: RequestHandler;
}

export function createRolesRouter(deps: RolesRouterDeps): Router {
  const router = Router();
  const { rolesService, authenticate } = deps;

  router.get(
    '/',
    authenticate,
    requireAllPermissions(PERMISSIONS.ROLES_READ_ANY),
    async (_req, res) => {
      const roles = await rolesService.listRoles();
      sendSuccess(res, roles, 200);
    }
  );

  router.patch(
    '/:code/permissions',
    authenticate,
    requireAllPermissions(PERMISSIONS.ROLES_UPDATE_ANY),
    validateRequest({
      params: roleCodeParamSchema,
      body: adminUpdateRolePermissionsRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication is required');
      }
      const code = req.params.code as Role;
      const dto = req.body as AdminUpdateRolePermissionsRequestDto;
      const updated = await rolesService.updateRolePermissions(
        req.auth,
        code,
        dto,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, updated, 200);
    }
  );

  return router;
}
