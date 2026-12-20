import type { Request, RequestHandler } from 'express';
import type { AuthService, AuthState } from '../services/auth.service';
import { EmailNotVerifiedError, UnauthorizedError } from '../utils/AppError';
import { ACCESS_COOKIE } from '../utils/cookies';

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthState;
  }
}

/** The signed-in user. Only use this behind `requireAuth`. */
export function authOf(req: Request): AuthState {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth;
}

export function requireAuth(auth: AuthService): RequestHandler {
  return async (req, _res, next) => {
    const cookies = req.cookies as Record<string, string | undefined>;
    req.auth = await auth.authenticate(cookies[ACCESS_COOKIE]);
    next();
  };
}

/** Everything to do with chatting needs a verified email address. */
export const requireVerified: RequestHandler = (req, _res, next) => {
  if (!authOf(req).user.emailVerifiedAt) throw new EmailNotVerifiedError();
  next();
};
