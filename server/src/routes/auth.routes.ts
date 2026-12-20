import {
  changePasswordSchema,
  forgotPasswordSchema,
  idSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { createAuthController } from '../controllers/auth.controller';
import { createRateLimiter } from '../middleware/rateLimit';
import { validated } from '../middleware/validate';

const MINUTE = 60 * 1000;
const tokenParams = z.object({ token: z.string().min(1).max(1000) });

export function createAuthRouter(
  controller: ReturnType<typeof createAuthController>,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  const limits = {
    login: createRateLimiter({ windowMs: 15 * MINUTE, max: 20, failuresOnly: true }),
    register: createRateLimiter({ windowMs: 60 * MINUTE, max: 20 }),
    email: createRateLimiter({ windowMs: 15 * MINUTE, max: 5 }),
    reset: createRateLimiter({ windowMs: 15 * MINUTE, max: 10 }),
    refresh: createRateLimiter({ windowMs: 15 * MINUTE, max: 60 }),
  };

  router.post(
    '/register',
    limits.register,
    validated({ body: registerSchema }, controller.register),
  );
  router.post('/login', limits.login, validated({ body: loginSchema }, controller.login));
  router.post('/logout', controller.logout);
  router.post('/logout-all', requireAuth, controller.logoutAll);
  router.post('/refresh', limits.refresh, controller.refresh);
  router.get('/me', requireAuth, controller.me);

  router.get('/verify-email/:token', validated({ params: tokenParams }, controller.verifyEmail));
  router.post('/resend-verification', limits.email, requireAuth, controller.resendVerification);
  router.post(
    '/forgot-password',
    limits.email,
    validated({ body: forgotPasswordSchema }, controller.forgotPassword),
  );
  router.post(
    '/reset-password/:token',
    limits.reset,
    validated({ params: tokenParams, body: resetPasswordSchema }, controller.resetPassword),
  );
  router.patch(
    '/change-password',
    requireAuth,
    validated({ body: changePasswordSchema }, controller.changePassword),
  );

  router.get('/sessions', requireAuth, controller.listSessions);
  router.delete(
    '/sessions/:id',
    requireAuth,
    validated({ params: z.object({ id: idSchema }) }, controller.revokeSession),
  );
  return router;
}
