import dotenv from 'dotenv';
import { z } from 'zod';

const DEFAULT_PORT = 4000;
const DEFAULT_DEV_CORS_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
] as const;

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

export type NodeEnv = (typeof NODE_ENV_VALUES)[number];
export type LogLevel = (typeof LOG_LEVEL_VALUES)[number];

export interface AppEnv {
  nodeEnv: NodeEnv;
  port: number;
  logLevel: LogLevel;
  corsOrigins: readonly string[];
  trustProxy: boolean;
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

const rawEnvSchema = z
  .object({
    NODE_ENV: z.enum(NODE_ENV_VALUES).optional(),
    PORT: z.string().optional(),
    LOG_LEVEL: z.enum(LOG_LEVEL_VALUES).optional(),
    CORS_ORIGINS: z.string().optional(),
    TRUST_PROXY: z.enum(['true', 'false']).optional(),
  })
  .superRefine((raw, ctx) => {
    const nodeEnv: NodeEnv = raw.NODE_ENV ?? 'development';

    if (raw.PORT !== undefined && raw.PORT.trim() !== '') {
      const trimmedPort = raw.PORT.trim();
      if (!/^[1-9]\d*$/.test(trimmedPort)) {
        ctx.addIssue({
          code: 'custom',
          path: ['PORT'],
          message: `PORT must be a valid integer between 1 and 65535 (received "${raw.PORT}")`,
        });
      } else {
        const parsedPort = Number(trimmedPort);
        if (!Number.isSafeInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
          ctx.addIssue({
            code: 'custom',
            path: ['PORT'],
            message: `PORT must be between 1 and 65535 (received "${raw.PORT}")`,
          });
        }
      }
    }

    const rawOrigins = raw.CORS_ORIGINS?.trim();

    if (nodeEnv === 'production' && (!rawOrigins || rawOrigins.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGINS'],
        message: 'CORS_ORIGINS is required in production and cannot be empty',
      });
      return;
    }

    if (rawOrigins && rawOrigins.length > 0) {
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
        return;
      }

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

  return Object.freeze({
    nodeEnv,
    port,
    logLevel,
    corsOrigins: Object.freeze(corsOrigins),
    trustProxy,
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
