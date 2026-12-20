import { Router } from 'express';
import { pino } from 'pino';
import { createApp } from '../src/app';
import { parseEnv } from '../src/config/env';
import { healthController } from '../src/controllers/health.controller';

export const CLIENT_ORIGIN = 'http://localhost:5173';

export const validEnv = {
  NODE_ENV: 'test',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/chat-test',
  CLIENT_ORIGINS: CLIENT_ORIGIN,
  LOG_LEVEL: 'silent',
  RATE_LIMIT_MAX: '10000',
  JWT_ACCESS_SECRET: 'access-secret-used-only-in-automated-tests',
  JWT_EMAIL_SECRET: 'email-secret-used-only-in-automated-tests',
  BCRYPT_COST: '4',
  SMTP_URL: 'smtp://127.0.0.1:1',
  MAIL_FROM: 'Chat <no-reply@example.com>',
};

/** An app with only the given routes, for testing middleware without a database. */
export function buildApp(options: { env?: Record<string, string>; apiRouter?: Router } = {}) {
  return createApp({
    env: parseEnv({ ...validEnv, ...options.env }),
    logger: pino({ level: 'silent' }),
    apiRouter: options.apiRouter ?? Router().get('/health', healthController),
  });
}
