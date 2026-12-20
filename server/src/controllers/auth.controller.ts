import type {
  ChangePasswordInput,
  ForgotPasswordInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
} from '@chat/shared';
import type { Request, Response } from 'express';
import type { Env } from '../config/env';
import { authOf } from '../middleware/auth';
import { toAccountUser } from '../serializers/user';
import type { AuthService } from '../services/auth.service';
import type { ClientInfo, SessionService } from '../services/session.service';
import { UnauthorizedError } from '../utils/AppError';
import { clearAuthCookies, REFRESH_COOKIE, setAuthCookies } from '../utils/cookies';

function clientInfo(req: Request): ClientInfo {
  return {
    userAgent: (req.get('User-Agent') ?? '').slice(0, 400),
    // Node writes IPv4 addresses as ::ffff:127.0.0.1 when it listens on IPv6 as well.
    ip: (req.ip ?? '').replace(/^::ffff:/, ''),
  };
}

function refreshTokenOf(req: Request): string | undefined {
  return (req.cookies as Record<string, string | undefined>)[REFRESH_COOKIE];
}

export function createAuthController(env: Env, auth: AuthService, sessions: SessionService) {
  return {
    register: async ({ body }: { body: RegisterInput }, req: Request, res: Response) => {
      const { user, tokens } = await auth.register(body, clientInfo(req));
      setAuthCookies(res, env, tokens);
      res.status(201).json(user);
    },

    login: async ({ body }: { body: LoginInput }, req: Request, res: Response) => {
      const { user, tokens } = await auth.login(body, clientInfo(req));
      setAuthCookies(res, env, tokens);
      res.json(user);
    },

    /** Works with an expired access token, so it relies on the refresh token alone. */
    logout: async (req: Request, res: Response) => {
      const token = refreshTokenOf(req);
      if (token) await sessions.revokeByToken(token);
      clearAuthCookies(res, env);
      res.status(204).end();
    },

    logoutAll: async (req: Request, res: Response) => {
      await sessions.revokeAll(authOf(req).user._id);
      clearAuthCookies(res, env);
      res.status(204).end();
    },

    refresh: async (req: Request, res: Response) => {
      const token = refreshTokenOf(req);
      if (!token) throw new UnauthorizedError();
      try {
        setAuthCookies(res, env, await sessions.rotate(token, clientInfo(req)));
      } catch (err) {
        if (err instanceof UnauthorizedError) clearAuthCookies(res, env);
        throw err;
      }
      res.status(204).end();
    },

    me: (req: Request, res: Response) => {
      res.json(toAccountUser(authOf(req).user));
    },

    verifyEmail: async (
      { params }: { params: { token: string } },
      _req: Request,
      res: Response,
    ) => {
      await auth.verifyEmail(params.token);
      res.status(204).end();
    },

    resendVerification: async (req: Request, res: Response) => {
      await auth.resendVerification(authOf(req).user);
      res.status(204).end();
    },

    forgotPassword: ({ body }: { body: ForgotPasswordInput }, _req: Request, res: Response) => {
      auth.forgotPassword(body.email);
      res.status(204).end();
    },

    resetPassword: async (
      { params, body }: { params: { token: string }; body: ResetPasswordInput },
      _req: Request,
      res: Response,
    ) => {
      await auth.resetPassword(params.token, body);
      clearAuthCookies(res, env);
      res.status(204).end();
    },

    changePassword: async (
      { body }: { body: ChangePasswordInput },
      req: Request,
      res: Response,
    ) => {
      await auth.changePassword(authOf(req), body);
      res.status(204).end();
    },

    listSessions: async (req: Request, res: Response) => {
      const { user, sessionId } = authOf(req);
      res.json(await sessions.list(user._id.toString(), sessionId));
    },

    revokeSession: async ({ params }: { params: { id: string } }, req: Request, res: Response) => {
      const { user, sessionId } = authOf(req);
      await sessions.revoke(params.id, user._id.toString());
      if (params.id === sessionId) clearAuthCookies(res, env);
      res.status(204).end();
    },
  };
}
