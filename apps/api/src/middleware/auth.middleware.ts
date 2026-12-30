import type { RequestHandler } from 'express';
import mongoose, { Types, type Connection } from 'mongoose';
import { createAuthContext } from '../authorization/index.js';
import type { AppEnv } from '../config/env.js';
import { UnauthorizedError } from '../errors/index.js';
import { resolveRuntimePermissionsForRoles } from '../modules/roles/role.model.js';
import { getUserModel } from '../modules/users/user.model.js';
import {
  createJwtConfigFromEnv,
  verifyAccessToken,
} from '../utils/jwt.js';

export interface AuthenticateMiddlewareDeps {
  env: Pick<AppEnv, 'jwtAccessSecret' | 'jwtAccessTtl'>;
  connection?: Connection;
}

function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (typeof authorizationHeader !== 'string') {
    return null;
  }

  const trimmed = authorizationHeader.trim();
  const spaceIndex = trimmed.indexOf(' ');
  if (spaceIndex <= 0) {
    return null;
  }

  const scheme = trimmed.slice(0, spaceIndex);
  const token = trimmed.slice(spaceIndex + 1).trim();
  if (scheme.toLowerCase() !== 'bearer' || token.length === 0 || token.includes(' ')) {
    return null;
  }

  return token;
}

/**
 * Verifies the Bearer HS256 JWT access token and validates live account state
 * directly against MongoDB (source of truth for roles, status, email verification,
 * soft deletion, and `tokenVersion`).
 *
 * Populates an immutable `req.auth` AuthContext constructed strictly from DB roles
 * and verified identity — never trusting stale JWT roles or client headers.
 */
export function createAuthenticateMiddleware(
  deps: AuthenticateMiddlewareDeps
): RequestHandler {
  const jwtConfig = createJwtConfigFromEnv(deps.env);
  const connection = deps.connection ?? mongoose.connection;

  return async (req, _res, next) => {
    const token = extractBearerToken(req.header('authorization'));
    if (token === null) {
      next(new UnauthorizedError('Authentication is required'));
      return;
    }

    try {
      const claims = await verifyAccessToken(token, jwtConfig);
      if (!Types.ObjectId.isValid(claims.sub)) {
        next(new UnauthorizedError('Invalid access token'));
        return;
      }

      const UserModel = getUserModel(connection);
      const user = await UserModel.findOne({
        _id: new Types.ObjectId(claims.sub),
        deletedAt: null,
      })
        .select('_id roles status isEmailVerified tokenVersion deletedAt')
        .lean()
        .exec();

      if (
        !user ||
        user.deletedAt !== null ||
        user.status !== 'active' ||
        user.isEmailVerified !== true ||
        user.tokenVersion !== claims.tokenVersion
      ) {
        next(new UnauthorizedError('Session is no longer valid'));
        return;
      }

      const effectivePermissions = await resolveRuntimePermissionsForRoles(
        user.roles,
        connection
      );

      const authContext = createAuthContext({
        userId: user._id.toString(),
        roles: user.roles,
        tokenVersion: user.tokenVersion,
        jti: claims.jti,
        effectivePermissions,
      });

      if (authContext === null) {
        next(new UnauthorizedError('Session is no longer valid'));
        return;
      }

      req.auth = authContext;
      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Optional authentication middleware for public endpoints that expose additional
 * privileges or enrollment/admin metadata when a valid Bearer token is present.
 * Missing tokens proceed as anonymous guests; malformed/expired tokens proceed
 * as guest rather than blocking public catalog reads.
 */
export function createOptionalAuthenticateMiddleware(
  deps: AuthenticateMiddlewareDeps
): RequestHandler {
  const strictAuth = createAuthenticateMiddleware(deps);

  return (req, res, next) => {
    const token = extractBearerToken(req.header('authorization'));
    if (token === null) {
      next();
      return;
    }

    strictAuth(req, res, (err?: unknown) => {
      if (err) {
        req.auth = undefined;
      }
      next();
    });
  };
}
