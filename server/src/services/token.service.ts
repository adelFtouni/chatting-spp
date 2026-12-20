import jwt from 'jsonwebtoken';
import { z } from 'zod';
import type { Env } from '../config/env';
import { ACCESS_TOKEN_MS } from '../utils/cookies';

const ALGORITHM = 'HS256';
const EMAIL_TOKEN_SECONDS = 24 * 60 * 60;

const accessClaims = z.object({ sub: z.string(), sid: z.string() });
const emailClaims = z.object({ sub: z.string(), email: z.string() });

/** Signs and checks JWTs. Each purpose has its own secret, so one cannot stand in for another. */
export function createTokenService(env: Pick<Env, 'JWT_ACCESS_SECRET' | 'JWT_EMAIL_SECRET'>) {
  function verify<T>(token: string, secret: string, schema: z.ZodType<T>): T | null {
    try {
      const result = schema.safeParse(jwt.verify(token, secret, { algorithms: [ALGORITHM] }));
      return result.success ? result.data : null;
    } catch {
      return null;
    }
  }

  return {
    signAccess(userId: string, sessionId: string): string {
      return jwt.sign({ sid: sessionId }, env.JWT_ACCESS_SECRET, {
        algorithm: ALGORITHM,
        subject: userId,
        expiresIn: ACCESS_TOKEN_MS / 1000,
      });
    },
    verifyAccess: (token: string) => verify(token, env.JWT_ACCESS_SECRET, accessClaims),

    signEmail(userId: string, email: string): string {
      return jwt.sign({ email }, env.JWT_EMAIL_SECRET, {
        algorithm: ALGORITHM,
        subject: userId,
        expiresIn: EMAIL_TOKEN_SECONDS,
      });
    },
    verifyEmail: (token: string) => verify(token, env.JWT_EMAIL_SECRET, emailClaims),
  };
}

export type TokenService = ReturnType<typeof createTokenService>;
