import 'dotenv/config';
import type { Logger } from 'pino';
import { connectDatabase, disconnectDatabase } from './config/database';
import { parseEnv, type Env } from './config/env';
import { createLogger } from './config/logger';
import { createChatServer } from './server';
import { SmtpMailer } from './services/mailer';
import { Realtime } from './sockets/realtime';
import { LocalStorage } from './storage/LocalStorage';

const SHUTDOWN_TIMEOUT_MS = 10_000;

function loadEnv(): Env {
  try {
    return parseEnv(process.env);
  } catch (err) {
    // The logger needs a valid configuration, so this one message goes straight to stderr.
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
}

async function start(env: Env, logger: Logger): Promise<void> {
  await connectDatabase(env.MONGODB_URI, logger);

  const { httpServer: server, io } = createChatServer({
    env,
    logger,
    mailer: new SmtpMailer(env),
    storage: new LocalStorage(env.UPLOAD_DIR),
    realtime: new Realtime(),
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(env.PORT, resolve);
  });
  logger.info({ port: env.PORT, mode: env.NODE_ENV }, 'Server listening');

  let stopping = false;
  const shutdown = (reason: string, exitCode: number) => {
    if (stopping) return;
    stopping = true;
    logger.info({ reason }, 'Shutting down');
    setTimeout(() => {
      logger.error('Shutdown timed out');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();

    // Also closes the HTTP server once open requests have finished.
    void io.close(() => {
      disconnectDatabase()
        .catch((err: unknown) => logger.error({ err }, 'Could not close MongoDB cleanly'))
        .finally(() => process.exit(exitCode));
    });
    server.closeIdleConnections();
  };

  process.on('SIGINT', () => shutdown('SIGINT', 0));
  process.on('SIGTERM', () => shutdown('SIGTERM', 0));
  // After either of these the process state is unknown, so finish open requests and exit.
  process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'Uncaught exception');
    shutdown('uncaughtException', 1);
  });
  process.on('unhandledRejection', (err) => {
    logger.fatal({ err }, 'Unhandled rejection');
    shutdown('unhandledRejection', 1);
  });
}

const env = loadEnv();
const logger = createLogger(env);

start(env, logger).catch((err: unknown) => {
  logger.fatal({ err }, 'Server failed to start');
  // Let the log transport flush before the process ends.
  process.exitCode = 1;
  void disconnectDatabase();
});
