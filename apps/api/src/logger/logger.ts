import pino, { type DestinationStream, type Logger } from 'pino';
import type { AppEnv } from '../config/env.js';

export const REDACTED_PATHS = [
  'password',
  '*.password',
  'currentPassword',
  '*.currentPassword',
  'newPassword',
  '*.newPassword',
  'passwordHash',
  '*.passwordHash',
  'token',
  '*.token',
  'tokenHash',
  '*.tokenHash',
  'accessToken',
  '*.accessToken',
  'refreshToken',
  '*.refreshToken',
  'secret',
  '*.secret',
  'hmacSecret',
  '*.hmacSecret',
  'webhookSecret',
  '*.webhookSecret',
  'jwtAccessSecret',
  '*.jwtAccessSecret',
  'seedAdminPassword',
  '*.seedAdminPassword',
  'SEED_ADMIN_PASSWORD',
  '*.SEED_ADMIN_PASSWORD',
  'apiKey',
  '*.apiKey',
  'paymobApiKey',
  '*.paymobApiKey',
  'paymobHmacSecret',
  '*.paymobHmacSecret',
  'fawrySecurityKey',
  '*.fawrySecurityKey',
  'bunnyApiKey',
  '*.bunnyApiKey',
  'bunnyTokenAuthKey',
  '*.bunnyTokenAuthKey',
  'tokenAuthKey',
  '*.tokenAuthKey',
  's3SecretAccessKey',
  '*.s3SecretAccessKey',
  'smtpPass',
  '*.smtpPass',
  'SMTP_PASS',
  '*.SMTP_PASS',
  'authorization',
  '*.authorization',
  'cookie',
  '*.cookie',
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["set-cookie"]',
  'res.headers["set-cookie"]',
  'req.headers["x-webhook-signature"]',
  'req.headers["x-paymob-hmac"]',
  'req.headers["x-mock-payment-signature"]',
  'headers.authorization',
  'headers.cookie',
  'headers["set-cookie"]',
  'headers["x-webhook-signature"]',
  'headers["x-paymob-hmac"]',
  'headers["x-mock-payment-signature"]',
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
