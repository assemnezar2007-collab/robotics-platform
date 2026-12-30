import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  settingsGroupSchema,
  type SettingsGroup,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import { requireAllPermissions } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { SettingsService } from './settings.service.js';

const settingsGroupParamsSchema = z.object({
  group: settingsGroupSchema,
});

export interface SettingsRouterDeps {
  settingsService: SettingsService;
  authenticate: RequestHandler;
}

export function createPublicSettingsRouter(
  settingsService: SettingsService
): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    const data = await settingsService.getPublicSettings();
    sendSuccess(res, data, 200);
  });

  return router;
}

export function createAdminSettingsRouter(deps: SettingsRouterDeps): Router {
  const router = Router();
  const { settingsService, authenticate } = deps;

  router.get(
    '/',
    authenticate,
    requireAllPermissions(PERMISSIONS.SETTINGS_READ_ANY),
    async (_req, res) => {
      const data = await settingsService.getAllSettings();
      sendSuccess(res, data, 200);
    }
  );

  router.patch(
    '/:group',
    authenticate,
    requireAllPermissions(PERMISSIONS.SETTINGS_UPDATE_ANY),
    validateRequest({ params: settingsGroupParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const group = (req.validated?.params as { group: SettingsGroup }).group;
      const updated = await settingsService.updateSettingsGroup(
        req.auth,
        group,
        req.body,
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
