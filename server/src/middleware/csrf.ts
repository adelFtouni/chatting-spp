import { CSRF_COOKIE, CSRF_HEADER } from '@chat/shared';
import type { RequestHandler } from 'express';
import type { Env } from '../config/env';
import { ForbiddenError } from '../utils/AppError';
import { randomToken, safeEqual } from '../utils/crypto';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * Double-submit CSRF protection. The browser gets a random value in a cookie that scripts can
 * read, and must repeat it in a header. Another site can make the browser send the cookie but
 * cannot read it to build the header. The Origin header, when present, is checked as well.
 */
export function csrfProtection(env: Env): RequestHandler {
  return (req, res, next) => {
    const cookies = req.cookies as Record<string, string | undefined>;
    const cookie = cookies[CSRF_COOKIE];
    if (!cookie) {
      res.cookie(CSRF_COOKIE, randomToken(), {
        sameSite: 'strict',
        secure: env.NODE_ENV === 'production',
        maxAge: ONE_YEAR_MS,
      });
    }
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }

    const origin = req.get('Origin');
    const header = req.get(CSRF_HEADER);
    const originAllowed = !origin || env.CLIENT_ORIGINS.includes(origin);
    if (!originAllowed || !cookie || !header || !safeEqual(cookie, header)) {
      next(new ForbiddenError('The request could not be verified. Reload the page and try again.'));
      return;
    }
    next();
  };
}
