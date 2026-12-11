import pino, { type DestinationStream, type Logger } from 'pino';
import type { AppEnv } from '../config/env.js';

const REDACTED_PATHS = [
  'password',
  '*.password',
  'passwordHash',
  '*.passwordHash',
  'token',
  '*.token',
  'accessToken',
  '*.accessToken',
  'refreshToken',
  '*.refreshToken',
  'secret',
  '*.secret',
  'apiKey',
  '*.apiKey',
  'authorization',
  '*.authorization',
  'cookie',
  '*.cookie',
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
  'headers["set-cookie"]',
];

export type AppLogger = Logger;

export function createLogger(
  env: Pick<AppEnv, 'nodeEnv' | 'logLevel'>,
  destination?: DestinationStream
): AppLogger {
  const options: pino.LoggerOptions = {
    level: env.logLevel,
    timestamp: pino.stdTimeFunctions.isoTime,
    base: {
      service: 'api',
      env: env.nodeEnv,
    },
    redact: {
      paths: REDACTED_PATHS,
      censor: '[REDACTED]',
    },
  };

  return destination ? pino(options, destination) : pino(options);
}
