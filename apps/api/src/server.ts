import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createLogger } from './logger/logger.js';

let env;
try {
  env = loadEnv();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(message);
  process.exit(1);
}

const logger = createLogger(env);
const app = createApp({ env, logger });

const server = app.listen(env.port, () => {
  logger.info(
    { port: env.port, nodeEnv: env.nodeEnv },
    `API server listening on http://localhost:${env.port}`
  );
});

function shutdown(signal: NodeJS.Signals): void {
  logger.info({ signal }, 'Received shutdown signal; closing API server');
  server.close((err) => {
    if (err) {
      logger.error({ err }, 'Error while closing HTTP server');
      process.exit(1);
    }
    logger.info('API server closed cleanly');
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
