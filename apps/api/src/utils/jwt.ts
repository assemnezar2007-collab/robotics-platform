import { randomUUID } from 'node:crypto';
import { SignJWT, errors as joseErrors, jwtVerify } from 'jose';
import { z } from 'zod';
import {
  API_ERROR_CODES,
  assignableRoleSchema,
  type AssignableRole,
} from '@robotics-platform/shared';
import type { AppEnv } from '../config/env.js';
import { ApplicationError } from '../errors/application-error.js';

export const JWT_ACCESS_ALGORITHM = 'HS256' as const;
export const JWT_ACCESS_TYP = 'JWT' as const;
export const DEFAULT_JWT_ISSUER = 'robotics-platform-api' as const;
export const DEFAULT_JWT_AUDIENCE = 'robotics-platform-web' as const;
export const MAX_JWT_ACCESS_TTL_SECONDS = 86_400; // 24 hours max for short-lived access tokens

const MIN_JWT_SECRET_LENGTH = 32;
const MAX_JWT_TOKEN_LENGTH = 4_096;
const MAX_CLOCK_TOLERANCE_SECONDS = 300;
const COMPACT_JWS_REGEX = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const DURATION_REGEX = /^([1-9]\d*)([smhd])$/;

const DURATION_MULTIPLIERS_SECONDS: Readonly<Record<string, number>> = {
  s: 1,
  m: 60,
  h: 3_600,
  d: 86_400,
};

export interface JwtAccessConfig {
  secret: string;
  expiresIn: string;
  issuer?: string;
  audience?: string;
  clockToleranceSeconds?: number;
}

export interface AccessTokenPayloadInput {
  sub: string;
  roles: readonly AssignableRole[];
  tokenVersion: number;
  jti?: string;
}

export interface SignedAccessTokenResult {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  jti: string;
  issuedAt: number;
  expiresAt: number;
}

export interface VerifiedAccessTokenClaims {
  sub: string;
  roles: AssignableRole[];
  tokenVersion: number;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
  jti: string;
}

export class JwtVerificationError extends ApplicationError {
  constructor(
    message: string,
    code:
      | typeof API_ERROR_CODES.UNAUTHORIZED
      | typeof API_ERROR_CODES.TOKEN_EXPIRED = API_ERROR_CODES.UNAUTHORIZED
  ) {
    super(message, 401, code, { isOperational: true });
  }
}

const signPayloadInputSchema = z.object({
  sub: z.string().trim().min(1).max(128),
  roles: z.array(assignableRoleSchema).min(1),
  tokenVersion: z.number().int().min(0),
  jti: z.string().trim().min(1).max(128).optional(),
});

const verifiedPayloadSchema = z.object({
  sub: z.string().min(1).max(128),
  roles: z.array(assignableRoleSchema).min(1),
  tokenVersion: z.number().int().min(0),
  iss: z.string().min(1),
  aud: z.string().min(1),
  iat: z.number().int().positive(),
  exp: z.number().int().positive(),
  jti: z.string().min(1).max(128),
});

export function parseJwtDurationToSeconds(duration: string): number {
  if (typeof duration !== 'string') {
    throw new ApplicationError(
      'Invalid JWT duration configuration',
      500,
      API_ERROR_CODES.INTERNAL_SERVER_ERROR,
      { isOperational: false }
    );
  }

  const trimmed = duration.trim();
  const match = DURATION_REGEX.exec(trimmed);
  if (!match) {
    throw new ApplicationError(
      'Invalid JWT duration format (expected e.g. 15m, 900s, 1h)',
      500,
      API_ERROR_CODES.INTERNAL_SERVER_ERROR,
      { isOperational: false }
    );
  }

  const amount = Number(match[1]);
  const unit = match[2];
  const multiplier = unit ? DURATION_MULTIPLIERS_SECONDS[unit] : undefined;

  if (!Number.isSafeInteger(amount) || !multiplier) {
    throw new ApplicationError(
      'Invalid JWT duration bounds',
      500,
      API_ERROR_CODES.INTERNAL_SERVER_ERROR,
      { isOperational: false }
    );
  }

  const totalSeconds = amount * multiplier;
  if (
    !Number.isSafeInteger(totalSeconds) ||
    totalSeconds < 1 ||
    totalSeconds > MAX_JWT_ACCESS_TTL_SECONDS
  ) {
    throw new ApplicationError(
      `Invalid JWT duration bounds (must be between 1s and ${MAX_JWT_ACCESS_TTL_SECONDS}s)`,
      500,
      API_ERROR_CODES.INTERNAL_SERVER_ERROR,
      { isOperational: false }
    );
  }

  return totalSeconds;
}

function encodeJwtSecret(secret: unknown): Uint8Array {
  if (typeof secret !== 'string') {
    throw new ApplicationError(
      `JWT signing secret must be at least ${MIN_JWT_SECRET_LENGTH} characters`,
      500,
      API_ERROR_CODES.INTERNAL_SERVER_ERROR,
      { isOperational: false }
    );
  }

  const trimmed = secret.trim();
  if (trimmed.length < MIN_JWT_SECRET_LENGTH) {
    throw new ApplicationError(
      `JWT signing secret must be at least ${MIN_JWT_SECRET_LENGTH} characters`,
      500,
      API_ERROR_CODES.INTERNAL_SERVER_ERROR,
      { isOperational: false }
    );
  }

  return new TextEncoder().encode(trimmed);
}

function resolveClockToleranceSeconds(rawTolerance: number | undefined): number {
  if (rawTolerance === undefined) {
    return 0;
  }

  if (
    typeof rawTolerance !== 'number' ||
    !Number.isSafeInteger(rawTolerance) ||
    rawTolerance < 0 ||
    rawTolerance > MAX_CLOCK_TOLERANCE_SECONDS
  ) {
    throw new ApplicationError(
      `JWT clock tolerance must be an integer between 0 and ${MAX_CLOCK_TOLERANCE_SECONDS} seconds`,
      500,
      API_ERROR_CODES.INTERNAL_SERVER_ERROR,
      { isOperational: false }
    );
  }

  return rawTolerance;
}

function resolveIssuerAndAudience(config: JwtAccessConfig): {
  issuer: string;
  audience: string;
} {
  const issuer = config.issuer?.trim() || DEFAULT_JWT_ISSUER;
  const audience = config.audience?.trim() || DEFAULT_JWT_AUDIENCE;
  return { issuer, audience };
}

export function createJwtConfigFromEnv(
  env: Pick<AppEnv, 'jwtAccessSecret' | 'jwtAccessTtl'>
): Required<Pick<JwtAccessConfig, 'secret' | 'expiresIn' | 'issuer' | 'audience'>> {
  return {
    secret: env.jwtAccessSecret,
    expiresIn: env.jwtAccessTtl,
    issuer: DEFAULT_JWT_ISSUER,
    audience: DEFAULT_JWT_AUDIENCE,
  };
}

/**
 * Signs a short-lived HS256 JWT access token with strict registered & custom claims.
 * Never logs or exposes signing key material in return values or errors.
 */
export async function signAccessToken(
  payload: AccessTokenPayloadInput,
  config: JwtAccessConfig,
  options: { nowEpochSeconds?: number } = {}
): Promise<SignedAccessTokenResult> {
  const secretKey = encodeJwtSecret(config.secret);
  const expiresIn = parseJwtDurationToSeconds(config.expiresIn);
  const { issuer, audience } = resolveIssuerAndAudience(config);

  const parsedPayload = signPayloadInputSchema.safeParse(payload);
  if (!parsedPayload.success) {
    throw new ApplicationError(
      'Invalid access token payload claims',
      500,
      API_ERROR_CODES.INTERNAL_SERVER_ERROR,
      { isOperational: false }
    );
  }

  const dedupedRoles = Array.from(new Set(parsedPayload.data.roles));
  const jti = parsedPayload.data.jti ?? randomUUID();
  const issuedAt =
    options.nowEpochSeconds !== undefined
      ? Math.floor(options.nowEpochSeconds)
      : Math.floor(Date.now() / 1_000);
  const expiresAt = issuedAt + expiresIn;

  const accessToken = await new SignJWT({
    roles: dedupedRoles,
    tokenVersion: parsedPayload.data.tokenVersion,
  })
    .setProtectedHeader({
      alg: JWT_ACCESS_ALGORITHM,
      typ: JWT_ACCESS_TYP,
    })
    .setSubject(parsedPayload.data.sub)
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt(issuedAt)
    .setExpirationTime(expiresAt)
    .setJti(jti)
    .sign(secretKey);

  return {
    accessToken,
    tokenType: 'Bearer',
    expiresIn,
    jti,
    issuedAt,
    expiresAt,
  };
}

/**
 * Verifies an HS256 JWT access token against strict signing algorithm, signature,
 * issuer, audience, expiration, issued-at, and custom role/version claim rules.
 *
 * Always throws sanitized `JwtVerificationError` (HTTP 401) for untrusted token
 * failures without leaking secret material or raw token contents.
 */
export async function verifyAccessToken(
  token: string,
  config: JwtAccessConfig,
  options: { currentDate?: Date } = {}
): Promise<VerifiedAccessTokenClaims> {
  const secretKey = encodeJwtSecret(config.secret);
  const { issuer, audience } = resolveIssuerAndAudience(config);
  const clockToleranceSeconds = resolveClockToleranceSeconds(
    config.clockToleranceSeconds
  );

  if (
    typeof token !== 'string' ||
    token.length === 0 ||
    token.length > MAX_JWT_TOKEN_LENGTH ||
    !COMPACT_JWS_REGEX.test(token)
  ) {
    throw new JwtVerificationError(
      'Invalid access token',
      API_ERROR_CODES.UNAUTHORIZED
    );
  }

  try {
    const { payload, protectedHeader } = await jwtVerify(token, secretKey, {
      algorithms: [JWT_ACCESS_ALGORITHM],
      issuer,
      audience,
      typ: JWT_ACCESS_TYP,
      requiredClaims: ['sub', 'iat', 'exp', 'jti'],
      clockTolerance: clockToleranceSeconds,
      ...(options.currentDate !== undefined
        ? { currentDate: options.currentDate }
        : {}),
    });

    if (
      protectedHeader.alg !== JWT_ACCESS_ALGORITHM ||
      protectedHeader.typ !== JWT_ACCESS_TYP
    ) {
      throw new JwtVerificationError(
        'Invalid access token',
        API_ERROR_CODES.UNAUTHORIZED
      );
    }

    const validated = verifiedPayloadSchema.safeParse(payload);
    if (!validated.success) {
      throw new JwtVerificationError(
        'Invalid access token',
        API_ERROR_CODES.UNAUTHORIZED
      );
    }

    const claims = validated.data;
    const nowEpochSeconds = Math.floor(
      (options.currentDate?.getTime() ?? Date.now()) / 1_000
    );

    if (claims.exp <= claims.iat) {
      throw new JwtVerificationError(
        'Invalid access token',
        API_ERROR_CODES.UNAUTHORIZED
      );
    }

    if (claims.iat > nowEpochSeconds + clockToleranceSeconds) {
      throw new JwtVerificationError(
        'Invalid access token',
        API_ERROR_CODES.UNAUTHORIZED
      );
    }

    return {
      ...claims,
      roles: Array.from(new Set(claims.roles)),
    };
  } catch (error) {
    if (error instanceof JwtVerificationError) {
      throw error;
    }

    if (error instanceof joseErrors.JWTExpired) {
      throw new JwtVerificationError(
        'Access token has expired',
        API_ERROR_CODES.TOKEN_EXPIRED
      );
    }

    throw new JwtVerificationError(
      'Invalid access token',
      API_ERROR_CODES.UNAUTHORIZED
    );
  }
}
