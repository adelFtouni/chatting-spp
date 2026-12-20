import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { RateLimitedError } from '../utils/AppError';

interface RateLimitOptions {
  windowMs: number;
  max: number;
  /** Count only requests that fail, so normal use never hits the limit. */
  failuresOnly?: boolean;
}

/** Counts are held in memory, so each server instance enforces its own limit. */
export function createRateLimiter({
  windowMs,
  max,
  failuresOnly = false,
}: RateLimitOptions): RequestHandler {
  return rateLimit({
    windowMs,
    limit: max,
    skipSuccessfulRequests: failuresOnly,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new RateLimitedError()),
  });
}
