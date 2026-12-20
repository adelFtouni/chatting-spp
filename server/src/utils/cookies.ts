import type { CookieOptions, Response } from 'express';
import type { Env } from '../config/env';

export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';

export const ACCESS_TOKEN_MS = 15 * 60 * 1000;
export const REFRESH_TOKEN_MS = 7 * 24 * 60 * 60 * 1000;

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

function options(env: Env, path: string): CookieOptions {
  return {
    httpOnly: true,
    // Not every browser accepts Secure cookies on http://localhost.
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    path,
  };
}

// The refresh token is only sent to the routes that use it.
const REFRESH_PATH = '/api/auth';

export function setAuthCookies(res: Response, env: Env, tokens: AuthTokens): void {
  res.cookie(ACCESS_COOKIE, tokens.accessToken, { ...options(env, '/'), maxAge: ACCESS_TOKEN_MS });
  res.cookie(REFRESH_COOKIE, tokens.refreshToken, {
    ...options(env, REFRESH_PATH),
    maxAge: REFRESH_TOKEN_MS,
  });
}

export function clearAuthCookies(res: Response, env: Env): void {
  res.clearCookie(ACCESS_COOKIE, options(env, '/'));
  res.clearCookie(REFRESH_COOKIE, options(env, REFRESH_PATH));
}
