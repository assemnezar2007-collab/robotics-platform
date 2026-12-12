import dotenv from 'dotenv';
import {
  connectDatabaseFromEnv,
  disconnectDatabase,
  sanitizeMongoErrorMessage,
} from '../config/database.js';
import { parseEnv } from '../config/env.js';
import { createLogger, type AppLogger } from '../logger/logger.js';
import {
  AdminSeedError,
  parseAdminSeedConfig,
  readAdminSeedInputFromEnv,
  seedInitialAdmin,
} from './admin.seed.js';

async function run(): Promise<number> {
  dotenv.config();

  let logger: AppLogger | undefined;
  let dbConnected = false;

  try {
    const env = parseEnv(process.env);
    logger = createLogger({
      nodeEnv: env.nodeEnv,
      logLevel: env.isTest ? 'silent' : 'info',
    });

    const seedInput = readAdminSeedInputFromEnv(process.env);
    // Validate opt-in and credentials fail-fast BEFORE opening any DB connection.
    parseAdminSeedConfig(seedInput);

    await connectDatabaseFromEnv(env, logger);
    dbConnected = true;

    const result = await seedInitialAdmin(seedInput, { logger });
    logger.info(
      {
        outcome: result.outcome,
        adminUserId: result.adminUserId,
        rolesSeeded: result.rolesSeeded,
      },
      'Admin seed completed'
    );
    return 0;
  } catch (error) {
    if (error instanceof AdminSeedError) {
      if (logger) {
        logger.error(
          { code: error.code, errorMessage: error.message },
          'Admin seed rejected'
        );
      } else {
        console.error(`Admin seed rejected (${error.code}): ${error.message}`);
      }
      return 1;
    }

    const rawMsg = error instanceof Error ? error.message : String(error);
    const safeMsg = sanitizeMongoErrorMessage(rawMsg);
    if (logger) {
      logger.error(
        {
          errorName: error instanceof Error ? error.name : 'Error',
          errorMessage: safeMsg,
        },
        'Admin seed failed'
      );
    } else {
      console.error(`Admin seed failed: ${safeMsg}`);
    }
    return 1;
  } finally {
    if (dbConnected) {
      await disconnectDatabase(logger);
    }
  }
}

void run().then((exitCode) => {
  process.exit(exitCode);
});
