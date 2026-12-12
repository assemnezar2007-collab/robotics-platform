import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  adminListUsersQuerySchema,
  adminUpdateUserRequestSchema,
  adminUpdateUserRolesRequestSchema,
  adminUpdateUserStatusRequestSchema,
  changePasswordRequestSchema,
  createAddressRequestSchema,
  objectIdParamSchema,
  updateAddressRequestSchema,
  updateProfileRequestSchema,
} from '@robotics-platform/shared';
import { requireAllPermissions } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import type { UsersController } from './users.controller.js';

const userIdParamsSchema = z.object({ id: objectIdParamSchema });
const addressIdParamsSchema = z.object({ addrId: objectIdParamSchema });

export interface UsersRouterDeps {
  controller: UsersController;
  authenticate: RequestHandler;
  sensitiveRateLimiter: RequestHandler;
}

export function createUsersRouter(deps: UsersRouterDeps): Router {
  const router = Router();
  const { controller, authenticate, sensitiveRateLimiter } = deps;

  // --- Self-Service Profile & Addresses (/users/me*) ---
  router.patch(
    '/me',
    authenticate,
    requireAllPermissions(PERMISSIONS.USERS_UPDATE_OWN),
    validateRequest({ body: updateProfileRequestSchema }),
    controller.updateMe
  );

  router.patch(
    '/me/password',
    authenticate,
    sensitiveRateLimiter,
    requireAllPermissions(PERMISSIONS.USERS_UPDATE_OWN),
    validateRequest({ body: changePasswordRequestSchema }),
    controller.changeMyPassword
  );

  router.get(
    '/me/addresses',
    authenticate,
    requireAllPermissions(PERMISSIONS.USERS_READ_OWN),
    controller.listMyAddresses
  );

  router.post(
    '/me/addresses',
    authenticate,
    requireAllPermissions(PERMISSIONS.USERS_UPDATE_OWN),
    validateRequest({ body: createAddressRequestSchema }),
    controller.createMyAddress
  );

  router.get(
    '/me/addresses/:addrId',
    authenticate,
    requireAllPermissions(PERMISSIONS.USERS_READ_OWN),
    validateRequest({ params: addressIdParamsSchema }),
    controller.getMyAddress
  );

  router.patch(
    '/me/addresses/:addrId',
    authenticate,
    requireAllPermissions(PERMISSIONS.USERS_UPDATE_OWN),
    validateRequest({
      params: addressIdParamsSchema,
      body: updateAddressRequestSchema,
    }),
    controller.updateMyAddress
  );

  router.delete(
    '/me/addresses/:addrId',
    authenticate,
    requireAllPermissions(PERMISSIONS.USERS_UPDATE_OWN),
    validateRequest({ params: addressIdParamsSchema }),
    controller.deleteMyAddress
  );

  // --- Administrative User Management (/users*) ---
  router.get(
    '/',
    authenticate,
    requireAllPermissions(PERMISSIONS.USERS_READ_ANY),
    validateRequest({ query: adminListUsersQuerySchema }),
    controller.adminListUsers
  );

  router.get(
    '/:id',
    authenticate,
    requireAllPermissions(PERMISSIONS.USERS_READ_ANY),
    validateRequest({ params: userIdParamsSchema }),
    controller.adminGetUser
  );

  router.patch(
    '/:id',
    authenticate,
    requireAllPermissions(PERMISSIONS.USERS_UPDATE_ANY),
    validateRequest({
      params: userIdParamsSchema,
      body: adminUpdateUserRequestSchema,
    }),
    controller.adminUpdateUser
  );

  router.patch(
    '/:id/status',
    authenticate,
    requireAllPermissions(PERMISSIONS.USERS_STATUS_UPDATE),
    validateRequest({
      params: userIdParamsSchema,
      body: adminUpdateUserStatusRequestSchema,
    }),
    controller.adminUpdateUserStatus
  );

  router.put(
    '/:id/roles',
    authenticate,
    requireAllPermissions(PERMISSIONS.USERS_ROLES_ASSIGN),
    validateRequest({
      params: userIdParamsSchema,
      body: adminUpdateUserRolesRequestSchema,
    }),
    controller.adminUpdateUserRoles
  );

  return router;
}
