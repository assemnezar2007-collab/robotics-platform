import type { CookieOptions, Request, Response } from 'express';
import type { AppEnv } from '../../config/env.js';
import { ForbiddenError } from '../../errors/index.js';

export const REFRESH_COOKIE_NAME = 'rp_refresh_token' as const;
export const REFRESH_COOKIE_PATH = '/api/v1/auth' as const;

export function buildRefreshCookieOptions(
  env: Pick<AppEnv, 'isProduction' | 'cookieSameSite'>,
  maxAgeMs?: number
): CookieOptions {
  return {
    httpOnly: true,
    secure: env.isProduction || env.cookieSameSite === 'none',
    sameSite: env.cookieSameSite,
    path: REFRESH_COOKIE_PATH,
    ...(maxAgeMs !== undefined ? { maxAge: maxAgeMs } : {}),
  };
}

export function setRefreshCookie(
  res: Response,
  rawRefreshToken: string,
  env: Pick<AppEnv, 'isProduction' | 'cookieSameSite'>,
  maxAgeMs: number
): void {
  res.cookie(
    REFRESH_COOKIE_NAME,
    rawRefreshToken,
    buildRefreshCookieOptions(env, maxAgeMs)
  );
}

export function clearRefreshCookie(
  res: Response,
  env: Pick<AppEnv, 'isProduction' | 'cookieSameSite'>
): void {
  res.clearCookie(REFRESH_COOKIE_NAME, buildRefreshCookieOptions(env));
}

export function readRefreshCookie(req: Request): string | null {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const raw = cookies?.[REFRESH_COOKIE_NAME];
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return null;
  }
  return raw;
}

function parseStrictOrigin(rawOrigin: string): string | null {
  const trimmed = rawOrigin.trim();
  if (trimmed.length === 0 || trimmed.toLowerCase() === 'null') {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.pathname !== '/' ||
      parsed.search !== '' ||
      parsed.hash !== '' ||
      parsed.username !== '' ||
      parsed.password !== ''
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function parseRefererOrigin(rawReferer: string): string | null {
  const trimmed = rawReferer.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.username !== '' ||
      parsed.password !== ''
    ) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Fail-closed CSRF defense-in-depth for cookie-authenticated endpoints (`/auth/refresh`, `/auth/logout`):
 * 1. If `Origin` is present, it must strictly parse and match `env.corsOrigins` (rejects `Origin: null` and malformed values).
 * 2. If `Origin` is absent and `Referer` is present, its origin must strictly match `env.corsOrigins`.
 * 3. If both `Origin` and `Referer` are absent:
 *    - ALWAYS rejected with HTTP 403 in production (`env.isProduction`) or when `COOKIE_SAME_SITE=none`.
 *    - Permitted only in non-production (`development`/`test`) with `SameSite=lax|strict` for CLI/test clients.
 */
export function assertTrustedCookieOrigin(
  req: Request,
  env: Pick<AppEnv, 'corsOrigins' | 'isProduction' | 'cookieSameSite'>
): void {
  const rawOrigin = req.header('origin');
  if (rawOrigin !== undefined) {
    const parsedOrigin = parseStrictOrigin(rawOrigin);
    if (parsedOrigin === null || !env.corsOrigins.includes(parsedOrigin)) {
      throw new ForbiddenError('Cross-site request origin is not permitted');
    }
    return;
  }

  const rawReferer = req.header('referer');
  if (rawReferer !== undefined) {
    const refererOrigin = parseRefererOrigin(rawReferer);
    if (refererOrigin === null || !env.corsOrigins.includes(refererOrigin)) {
      throw new ForbiddenError('Cross-site request origin is not permitted');
    }
    return;
  }

  if (env.isProduction || env.cookieSameSite === 'none') {
    throw new ForbiddenError('Cross-site request origin is not permitted');
  }
}
