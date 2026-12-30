import http from 'node:http';
import { createApp } from './app.js';
import {
  connectDatabaseFromEnv,
  disconnectDatabase,
  sanitizeMongoErrorMessage,
} from './config/database.js';
import { loadEnv, type AppEnv } from './config/env.js';
import {
  connectRedisFromEnv,
  disconnectRedis,
  sanitizeRedisErrorMessage,
} from './config/redis.js';
import { createLogger } from './logger/logger.js';
import type { OrdersService } from './modules/orders/order.service.js';
import { createServerLifecycle } from './server-lifecycle.js';
import {
  createReservationExpiryWorker,
  type ReservationExpiryWorker,
} from './workers/reservation-expiry.worker.js';

let env: AppEnv;
try {
  env = loadEnv();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exit(1);
}

const logger = createLogger(env);

if (env.usingDefaultJwtSecret && env.isDevelopment) {
  logger.warn(
    'JWT_ACCESS_SECRET is not set; using non-production development default. Set JWT_ACCESS_SECRET in .env before deploying.'
  );
}

let reservationWorker: ReservationExpiryWorker | null = null;

const lifecycle = createServerLifecycle({
  env,
  logger,
  connectDb: () => connectDatabaseFromEnv(env, logger),
  disconnectDb: () => disconnectDatabase(logger),
  connectRedis: () => connectRedisFromEnv(env, logger),
  disconnectRedis: () => disconnectRedis(logger),
  createHttpServer: () => {
    const app = createApp({ env, logger });
    const ordersService = app.locals.ordersService as OrdersService | undefined;
    if (ordersService) {
      reservationWorker = createReservationExpiryWorker({
        ordersService,
        logger,
      });
    }
    return http.createServer(app);
  },
  onStart: () => {
    reservationWorker?.start();
  },
  onStop: () => {
    reservationWorker?.stop();
  },
});

function handleSignal(signal: NodeJS.Signals): void {
  void lifecycle
    .shutdown(signal)
    .then((exitCode) => {
      process.exit(exitCode);
    })
    .catch(() => {
      process.exit(1);
    });
}

process.on('SIGINT', () => handleSignal('SIGINT'));
process.on('SIGTERM', () => handleSignal('SIGTERM'));

lifecycle.start().catch((error) => {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const safeMessage = sanitizeRedisErrorMessage(
    sanitizeMongoErrorMessage(rawMessage)
  );
  logger.fatal(
    {
      errorName: error instanceof Error ? error.name : 'Error',
      errorMessage: safeMessage,
    },
    'Failed to start API server'
  );
  process.exit(1);
});
