import dotenv from 'dotenv';
import { z } from 'zod';

const DEFAULT_PORT = 4000;
const DEFAULT_DEV_CORS_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
] as const;
const DEFAULT_DEV_MONGODB_URI =
  'mongodb://127.0.0.1:27017/robotics_platform?replicaSet=rs0&directConnection=true';
const DEFAULT_DEV_REDIS_URL = 'redis://127.0.0.1:6379';
const DEFAULT_DEV_APP_WEB_URL = 'http://localhost:5173';
const DEFAULT_DEV_SMTP_HOST = '127.0.0.1';
const DEFAULT_SMTP_PORT = 1025;
const DEFAULT_SMTP_FROM = 'Robotics Platform <no-reply@robotics-platform.local>';
const DEFAULT_DEV_JWT_ACCESS_SECRET =
  'dev-only-insecure-jwt-access-secret-do-not-use-in-production';
const DEFAULT_JWT_ACCESS_TTL = '15m';
const MAX_JWT_ACCESS_TTL_SECONDS = 86_400;
const JWT_TTL_DURATION_REGEX = /^([1-9]\d*)([smhd])$/;
const JWT_TTL_UNIT_SECONDS: Readonly<Record<string, number>> = {
  s: 1,
  m: 60,
  h: 3_600,
  d: 86_400,
};
const DEFAULT_REFRESH_TOKEN_TTL_DAYS = 7;
const DEFAULT_REFRESH_FAMILY_MAX_DAYS = 30;
const MIN_JWT_SECRET_LENGTH = 32;

const NODE_ENV_VALUES = ['development', 'test', 'production'] as const;
const LOG_LEVEL_VALUES = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
] as const;
const COOKIE_SAME_SITE_VALUES = ['lax', 'strict', 'none'] as const;

export type NodeEnv = (typeof NODE_ENV_VALUES)[number];
export type LogLevel = (typeof LOG_LEVEL_VALUES)[number];
export type CookieSameSite = (typeof COOKIE_SAME_SITE_VALUES)[number];

export interface AppEnv {
  nodeEnv: NodeEnv;
  port: number;
  logLevel: LogLevel;
  corsOrigins: readonly string[];
  trustProxy: boolean;
  trustProxyHops: number;
  mongodbUri: string;
  redisUrl: string;
  appWebUrl: string;
  jwtAccessSecret: string;
  jwtAccessTtl: string;
  usingDefaultJwtSecret: boolean;
  refreshTokenTtlDays: number;
  refreshFamilyMaxDays: number;
  cookieSameSite: CookieSameSite;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser?: string;
  smtpPass?: string;
  smtpFrom: string;
  isDevelopment: boolean;
  isProduction: boolean;
  isTest: boolean;
}

function normalizeAndValidateOrigin(rawOrigin: string): string | null {
  if (rawOrigin === '*') {
    return '*';
  }

  let parsed: URL;
  try {
    parsed = new URL(rawOrigin);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  if (
    parsed.pathname !== '/' ||
    parsed.search !== '' ||
    parsed.hash !== '' ||
    parsed.username !== '' ||
    parsed.password !== ''
  ) {
    return null;
  }

  return parsed.origin;
}

function isValidPortString(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    return false;
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 65535;
}

function isValidPositiveIntegerInRange(
  raw: string,
  min: number,
  max: number
): boolean {
  const trimmed = raw.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    return false;
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max;
}

function isValidMongoUri(uri: string): boolean {
  if (!uri.startsWith('mongodb://') && !uri.startsWith('mongodb+srv://')) {
    return false;
  }
  try {
    const parsed = new URL(uri);
    return parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

function isValidJwtAccessTtl(raw: string): boolean {
  const match = JWT_TTL_DURATION_REGEX.exec(raw.trim());
  if (!match) {
    return false;
  }
  const amount = Number(match[1]);
  const unit = match[2];
  const multiplier = unit ? JWT_TTL_UNIT_SECONDS[unit] : undefined;
  if (!Number.isSafeInteger(amount) || !multiplier) {
    return false;
  }
  const totalSeconds = amount * multiplier;
  return (
    Number.isSafeInteger(totalSeconds) &&
    totalSeconds >= 1 &&
    totalSeconds <= MAX_JWT_ACCESS_TTL_SECONDS
  );
}

function isValidRedisUrl(url: string): boolean {
  if (!url.startsWith('redis://') && !url.startsWith('rediss://')) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

const rawEnvSchema = z
  .object({
    NODE_ENV: z.enum(NODE_ENV_VALUES).optional(),
    PORT: z.string().optional(),
    LOG_LEVEL: z.enum(LOG_LEVEL_VALUES).optional(),
    CORS_ORIGINS: z.string().optional(),
    TRUST_PROXY: z.enum(['true', 'false']).optional(),
    TRUST_PROXY_HOPS: z.string().optional(),
    MONGODB_URI: z.string().optional(),
    REDIS_URL: z.string().optional(),
    APP_WEB_URL: z.string().optional(),
    JWT_ACCESS_SECRET: z.string().optional(),
    JWT_ACCESS_TTL: z.string().optional(),
    REFRESH_TOKEN_TTL_DAYS: z.string().optional(),
    REFRESH_FAMILY_MAX_DAYS: z.string().optional(),
    COOKIE_SAME_SITE: z.enum(COOKIE_SAME_SITE_VALUES).optional(),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.string().optional(),
    SMTP_SECURE: z.enum(['true', 'false']).optional(),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    SMTP_FROM: z.string().optional(),
  })
  .superRefine((raw, ctx) => {
    const nodeEnv: NodeEnv = raw.NODE_ENV ?? 'development';

    if (raw.PORT !== undefined && raw.PORT.trim() !== '') {
      if (!isValidPortString(raw.PORT)) {
        ctx.addIssue({
          code: 'custom',
          path: ['PORT'],
          message: `PORT must be a valid integer between 1 and 65535 (received "${raw.PORT}")`,
        });
      }
    }

    const rawOrigins = raw.CORS_ORIGINS?.trim();
    if (nodeEnv === 'production' && (!rawOrigins || rawOrigins.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGINS'],
        message: 'CORS_ORIGINS is required in production and cannot be empty',
      });
    } else if (rawOrigins && rawOrigins.length > 0) {
      const entries = rawOrigins
        .split(',')
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0);

      if (entries.length === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGINS'],
          message: 'CORS_ORIGINS must include at least one valid origin URL',
        });
      } else {
        for (const entry of entries) {
          if (entry === '*') {
            ctx.addIssue({
              code: 'custom',
              path: ['CORS_ORIGINS'],
              message:
                'Wildcard "*" is not permitted in CORS_ORIGINS; specify explicit origins',
            });
            continue;
          }

          const normalized = normalizeAndValidateOrigin(entry);
          if (!normalized) {
            ctx.addIssue({
              code: 'custom',
              path: ['CORS_ORIGINS'],
              message: `Invalid origin in CORS_ORIGINS: "${entry}" (expected http:// or https:// origin without path/query)`,
            });
          }
        }
      }
    }

    if (
      raw.TRUST_PROXY_HOPS !== undefined &&
      raw.TRUST_PROXY_HOPS.trim() !== ''
    ) {
      if (!isValidPositiveIntegerInRange(raw.TRUST_PROXY_HOPS, 1, 10)) {
        ctx.addIssue({
          code: 'custom',
          path: ['TRUST_PROXY_HOPS'],
          message: 'TRUST_PROXY_HOPS must be an integer between 1 and 10',
        });
      }
    }

    const mongoUri = raw.MONGODB_URI?.trim();
    if (nodeEnv === 'production' && (!mongoUri || mongoUri.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['MONGODB_URI'],
        message: 'MONGODB_URI is required in production',
      });
    } else if (mongoUri && mongoUri.length > 0 && !isValidMongoUri(mongoUri)) {
      ctx.addIssue({
        code: 'custom',
        path: ['MONGODB_URI'],
        message:
          'MONGODB_URI must be a valid mongodb:// or mongodb+srv:// connection URI',
      });
    }

    const redisUrl = raw.REDIS_URL?.trim();
    if (nodeEnv === 'production' && (!redisUrl || redisUrl.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['REDIS_URL'],
        message: 'REDIS_URL is required in production',
      });
    } else if (redisUrl && redisUrl.length > 0 && !isValidRedisUrl(redisUrl)) {
      ctx.addIssue({
        code: 'custom',
        path: ['REDIS_URL'],
        message: 'REDIS_URL must be a valid redis:// or rediss:// URL',
      });
    }

    const appWebUrl = raw.APP_WEB_URL?.trim();
    if (nodeEnv === 'production' && (!appWebUrl || appWebUrl.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['APP_WEB_URL'],
        message: 'APP_WEB_URL is required in production',
      });
    } else if (appWebUrl && appWebUrl.length > 0) {
      const normalized = normalizeAndValidateOrigin(appWebUrl);
      if (!normalized || normalized === '*') {
        ctx.addIssue({
          code: 'custom',
          path: ['APP_WEB_URL'],
          message:
            'APP_WEB_URL must be a valid http:// or https:// origin without path or query',
        });
      }
    }

    const jwtSecret = raw.JWT_ACCESS_SECRET?.trim();
    if (nodeEnv === 'production' && (!jwtSecret || jwtSecret.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: `JWT_ACCESS_SECRET is required in production (minimum ${MIN_JWT_SECRET_LENGTH} characters)`,
      });
    } else if (
      jwtSecret &&
      jwtSecret.length > 0 &&
      jwtSecret.length < MIN_JWT_SECRET_LENGTH
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: `JWT_ACCESS_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters long`,
      });
    }

    const jwtTtl = raw.JWT_ACCESS_TTL?.trim();
    if (raw.JWT_ACCESS_TTL !== undefined && (!jwtTtl || !isValidJwtAccessTtl(jwtTtl))) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_TTL'],
        message:
          'JWT_ACCESS_TTL must match duration format between 1s and 24h (e.g. 15m, 900s, 1h)',
      });
    }

    let refreshTtlDays = DEFAULT_REFRESH_TOKEN_TTL_DAYS;
    if (
      raw.REFRESH_TOKEN_TTL_DAYS !== undefined &&
      raw.REFRESH_TOKEN_TTL_DAYS.trim() !== ''
    ) {
      if (!isValidPositiveIntegerInRange(raw.REFRESH_TOKEN_TTL_DAYS, 1, 90)) {
        ctx.addIssue({
          code: 'custom',
          path: ['REFRESH_TOKEN_TTL_DAYS'],
          message: 'REFRESH_TOKEN_TTL_DAYS must be an integer between 1 and 90',
        });
      } else {
        refreshTtlDays = Number(raw.REFRESH_TOKEN_TTL_DAYS.trim());
      }
    }

    let refreshFamilyMaxDays = DEFAULT_REFRESH_FAMILY_MAX_DAYS;
    if (
      raw.REFRESH_FAMILY_MAX_DAYS !== undefined &&
      raw.REFRESH_FAMILY_MAX_DAYS.trim() !== ''
    ) {
      if (!isValidPositiveIntegerInRange(raw.REFRESH_FAMILY_MAX_DAYS, 1, 180)) {
        ctx.addIssue({
          code: 'custom',
          path: ['REFRESH_FAMILY_MAX_DAYS'],
          message: 'REFRESH_FAMILY_MAX_DAYS must be an integer between 1 and 180',
        });
      } else {
        refreshFamilyMaxDays = Number(raw.REFRESH_FAMILY_MAX_DAYS.trim());
      }
    }

    if (refreshFamilyMaxDays < refreshTtlDays) {
      ctx.addIssue({
        code: 'custom',
        path: ['REFRESH_FAMILY_MAX_DAYS'],
        message:
          'REFRESH_FAMILY_MAX_DAYS must be greater than or equal to REFRESH_TOKEN_TTL_DAYS',
      });
    }

    const smtpHost = raw.SMTP_HOST?.trim();
    if (nodeEnv === 'production' && (!smtpHost || smtpHost.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_HOST'],
        message: 'SMTP_HOST is required in production',
      });
    }

    if (raw.SMTP_PORT !== undefined && raw.SMTP_PORT.trim() !== '') {
      if (!isValidPortString(raw.SMTP_PORT)) {
        ctx.addIssue({
          code: 'custom',
          path: ['SMTP_PORT'],
          message: `SMTP_PORT must be a valid integer between 1 and 65535 (received "${raw.SMTP_PORT}")`,
        });
      }
    }

    const smtpUser = raw.SMTP_USER?.trim();
    const smtpPass = raw.SMTP_PASS?.trim();
    if ((smtpUser && !smtpPass) || (!smtpUser && smtpPass)) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_USER'],
        message: 'SMTP_USER and SMTP_PASS must either both be set or both be empty',
      });
    }
  });

function formatEnvErrors(error: z.ZodError): string {
  const lines = error.issues.map((issue) => {
    const key = issue.path.length > 0 ? issue.path.join('.') : 'ENV';
    return `  - ${key}: ${issue.message}`;
  });
  return `Invalid environment configuration:\n${lines.join('\n')}`;
}

export function parseEnv(rawInput: NodeJS.ProcessEnv): AppEnv {
  const result = rawEnvSchema.safeParse({
    NODE_ENV: rawInput.NODE_ENV === '' ? undefined : rawInput.NODE_ENV,
    PORT: rawInput.PORT,
    LOG_LEVEL: rawInput.LOG_LEVEL === '' ? undefined : rawInput.LOG_LEVEL,
    CORS_ORIGINS: rawInput.CORS_ORIGINS,
    TRUST_PROXY: rawInput.TRUST_PROXY === '' ? undefined : rawInput.TRUST_PROXY,
    TRUST_PROXY_HOPS: rawInput.TRUST_PROXY_HOPS,
    MONGODB_URI: rawInput.MONGODB_URI,
    REDIS_URL: rawInput.REDIS_URL,
    APP_WEB_URL: rawInput.APP_WEB_URL,
    JWT_ACCESS_SECRET: rawInput.JWT_ACCESS_SECRET,
    JWT_ACCESS_TTL:
      rawInput.JWT_ACCESS_TTL === '' ? undefined : rawInput.JWT_ACCESS_TTL,
    REFRESH_TOKEN_TTL_DAYS: rawInput.REFRESH_TOKEN_TTL_DAYS,
    REFRESH_FAMILY_MAX_DAYS: rawInput.REFRESH_FAMILY_MAX_DAYS,
    COOKIE_SAME_SITE:
      rawInput.COOKIE_SAME_SITE === '' ? undefined : rawInput.COOKIE_SAME_SITE,
    SMTP_HOST: rawInput.SMTP_HOST,
    SMTP_PORT: rawInput.SMTP_PORT,
    SMTP_SECURE: rawInput.SMTP_SECURE === '' ? undefined : rawInput.SMTP_SECURE,
    SMTP_USER: rawInput.SMTP_USER,
    SMTP_PASS: rawInput.SMTP_PASS,
    SMTP_FROM: rawInput.SMTP_FROM,
  });

  if (!result.success) {
    throw new Error(formatEnvErrors(result.error));
  }

  const nodeEnv: NodeEnv = result.data.NODE_ENV ?? 'development';
  const port =
    result.data.PORT === undefined || result.data.PORT.trim() === ''
      ? DEFAULT_PORT
      : Number(result.data.PORT.trim());

  const defaultLogLevel: LogLevel =
    nodeEnv === 'production'
      ? 'info'
      : nodeEnv === 'test'
        ? 'silent'
        : 'debug';
  const logLevel: LogLevel = result.data.LOG_LEVEL ?? defaultLogLevel;

  const rawOrigins = result.data.CORS_ORIGINS?.trim();
  const corsOrigins: readonly string[] =
    rawOrigins && rawOrigins.length > 0
      ? Array.from(
          new Set(
            rawOrigins
              .split(',')
              .map((entry) => entry.trim())
              .filter((entry) => entry.length > 0)
              .map((entry) => normalizeAndValidateOrigin(entry)!)
          )
        )
      : [...DEFAULT_DEV_CORS_ORIGINS];

  const trustProxy = result.data.TRUST_PROXY === 'true';
  const trustProxyHops = trustProxy
    ? result.data.TRUST_PROXY_HOPS && result.data.TRUST_PROXY_HOPS.trim() !== ''
      ? Number(result.data.TRUST_PROXY_HOPS.trim())
      : 1
    : 0;

  const mongodbUri =
    result.data.MONGODB_URI && result.data.MONGODB_URI.trim().length > 0
      ? result.data.MONGODB_URI.trim()
      : DEFAULT_DEV_MONGODB_URI;

  const redisUrl =
    result.data.REDIS_URL && result.data.REDIS_URL.trim().length > 0
      ? result.data.REDIS_URL.trim()
      : DEFAULT_DEV_REDIS_URL;

  const appWebUrl =
    result.data.APP_WEB_URL && result.data.APP_WEB_URL.trim().length > 0
      ? normalizeAndValidateOrigin(result.data.APP_WEB_URL.trim())!
      : DEFAULT_DEV_APP_WEB_URL;

  const explicitJwtSecret = result.data.JWT_ACCESS_SECRET?.trim();
  const usingDefaultJwtSecret = !explicitJwtSecret;
  const jwtAccessSecret = explicitJwtSecret || DEFAULT_DEV_JWT_ACCESS_SECRET;

  const jwtAccessTtl = result.data.JWT_ACCESS_TTL?.trim() || DEFAULT_JWT_ACCESS_TTL;

  const refreshTokenTtlDays =
    result.data.REFRESH_TOKEN_TTL_DAYS &&
    result.data.REFRESH_TOKEN_TTL_DAYS.trim().length > 0
      ? Number(result.data.REFRESH_TOKEN_TTL_DAYS.trim())
      : DEFAULT_REFRESH_TOKEN_TTL_DAYS;

  const refreshFamilyMaxDays =
    result.data.REFRESH_FAMILY_MAX_DAYS &&
    result.data.REFRESH_FAMILY_MAX_DAYS.trim().length > 0
      ? Number(result.data.REFRESH_FAMILY_MAX_DAYS.trim())
      : DEFAULT_REFRESH_FAMILY_MAX_DAYS;

  const cookieSameSite: CookieSameSite = result.data.COOKIE_SAME_SITE ?? 'lax';

  const smtpHost =
    result.data.SMTP_HOST && result.data.SMTP_HOST.trim().length > 0
      ? result.data.SMTP_HOST.trim()
      : DEFAULT_DEV_SMTP_HOST;

  const smtpPort =
    result.data.SMTP_PORT && result.data.SMTP_PORT.trim().length > 0
      ? Number(result.data.SMTP_PORT.trim())
      : DEFAULT_SMTP_PORT;

  const smtpSecure = result.data.SMTP_SECURE === 'true';
  const smtpUser = result.data.SMTP_USER?.trim() || undefined;
  const smtpPass = result.data.SMTP_PASS?.trim() || undefined;
  const smtpFrom =
    result.data.SMTP_FROM && result.data.SMTP_FROM.trim().length > 0
      ? result.data.SMTP_FROM.trim()
      : DEFAULT_SMTP_FROM;

  return Object.freeze({
    nodeEnv,
    port,
    logLevel,
    corsOrigins: Object.freeze(corsOrigins),
    trustProxy,
    trustProxyHops,
    mongodbUri,
    redisUrl,
    appWebUrl,
    jwtAccessSecret,
    jwtAccessTtl,
    usingDefaultJwtSecret,
    refreshTokenTtlDays,
    refreshFamilyMaxDays,
    cookieSameSite,
    smtpHost,
    smtpPort,
    smtpSecure,
    ...(smtpUser !== undefined ? { smtpUser } : {}),
    ...(smtpPass !== undefined ? { smtpPass } : {}),
    smtpFrom,
    isDevelopment: nodeEnv === 'development',
    isProduction: nodeEnv === 'production',
    isTest: nodeEnv === 'test',
  });
}

let cachedEnv: AppEnv | null = null;

export function loadEnv(): AppEnv {
  if (cachedEnv) {
    return cachedEnv;
  }

  dotenv.config();
  cachedEnv = parseEnv(process.env);
  return cachedEnv;
}
