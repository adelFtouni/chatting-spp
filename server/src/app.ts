import { resolve } from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express, type Router } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import type { Env } from './config/env';
import { csrfProtection } from './middleware/csrf';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { createRateLimiter } from './middleware/rateLimit';
import { rejectOperatorKeys } from './middleware/rejectOperatorKeys';
import { requestLogger } from './middleware/requestLogger';

interface AppOptions {
  env: Env;
  logger: Logger;
  apiRouter: Router;
}

/** Builds the Express app without opening a port or a database connection. */
export function createApp({ env, logger, apiRouter }: AppOptions): Express {
  const app = express();
  app.set('trust proxy', env.TRUST_PROXY_HOPS);

  app.use(requestLogger(logger));
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          'img-src': ["'self'", 'data:', 'blob:'],
          'media-src': ["'self'", 'blob:'],
          'font-src': ["'self'"],
          'style-src': ["'self'", "'unsafe-inline'"],
          // HTTPS is enforced by HSTS. This directive would also break http://localhost.
          'upgrade-insecure-requests': null,
        },
      },
      // Links in emails contain one-time tokens, so the address must not leave this site.
      referrerPolicy: { policy: 'same-origin' },
    }),
  );
  app.use(cors({ origin: env.CLIENT_ORIGINS, credentials: true }));
  app.use(
    '/api',
    createRateLimiter({ windowMs: env.RATE_LIMIT_WINDOW_MS, max: env.RATE_LIMIT_MAX }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(rejectOperatorKeys);
  app.use('/api', csrfProtection(env), apiRouter);

  if (env.CLIENT_DIST_DIR) {
    const root = resolve(env.CLIENT_DIST_DIR);
    app.use('/assets', express.static(`${root}/assets`, { immutable: true, maxAge: '1y' }));
    app.use(express.static(root));
    // Every other page address belongs to the client's own router.
    app.get(/^(?!\/(api|assets|socket\.io)(\/|$))/, (_req, res) => {
      res.sendFile(`${root}/index.html`);
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
