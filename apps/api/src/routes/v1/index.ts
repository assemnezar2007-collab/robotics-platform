import { Router } from 'express';
import {
  createAuditRouter,
  type AuditRouterDeps,
} from '../../modules/audit/audit.routes.js';
import {
  createAuthRouter,
  type AuthRouterDeps,
} from '../../modules/auth/auth.routes.js';
import {
  createRolesRouter,
  type RolesRouterDeps,
} from '../../modules/roles/roles.routes.js';
import {
  createUsersRouter,
  type UsersRouterDeps,
} from '../../modules/users/users.routes.js';
import {
  createHealthRouter,
  type HealthRouterOptions,
} from './health.routes.js';

export interface V1RouterOptions {
  health?: HealthRouterOptions;
  auth?: AuthRouterDeps;
  users?: UsersRouterDeps;
  roles?: RolesRouterDeps;
  audit?: AuditRouterDeps;
}

export function createV1Router(options: V1RouterOptions = {}): Router {
  const router = Router();

  router.use('/health', createHealthRouter(options.health));

  if (options.auth) {
    router.use('/auth', createAuthRouter(options.auth));
  }

  if (options.users) {
    router.use('/users', createUsersRouter(options.users));
  }

  if (options.roles) {
    router.use('/roles', createRolesRouter(options.roles));
  }

  if (options.audit) {
    router.use('/admin/audit-logs', createAuditRouter(options.audit));
  }

  return router;
}
