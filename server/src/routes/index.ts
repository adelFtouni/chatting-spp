import { idSchema } from '@chat/shared';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context';
import { createAuthController } from '../controllers/auth.controller';
import { createConversationController } from '../controllers/conversation.controller';
import { healthController } from '../controllers/health.controller';
import { createUserController } from '../controllers/user.controller';
import { authOf, requireAuth as createRequireAuth, requireVerified } from '../middleware/auth';
import { validated } from '../middleware/validate';
import type { Services } from '../services';
import { sendStoredFile } from '../utils/sendFile';
import { createAuthRouter } from './auth.routes';
import { createConversationRouter } from './conversation.routes';
import { createUserRouter } from './user.routes';

const ONE_DAY_SECONDS = 24 * 60 * 60;

export function createApiRouter(ctx: AppContext, services: Services): Router {
  const { auth, sessions, users, conversations, messages, calls } = services;
  const requireAuth = createRequireAuth(auth);
  const router = Router();

  router.get('/health', healthController);
  router.use('/auth', createAuthRouter(createAuthController(ctx.env, auth, sessions), requireAuth));
  router.use('/users', createUserRouter(createUserController(ctx, auth, users), requireAuth));
  router.use(
    '/conversations',
    createConversationRouter(createConversationController(conversations, messages), requireAuth),
  );

  router.get(
    '/messages/:id/attachment',
    requireAuth,
    requireVerified,
    validated({ params: z.object({ id: idSchema }) }, async ({ params }, req, res) => {
      const file = await messages.attachment(params.id, authOf(req).user._id);
      await sendStoredFile(req, res, ctx.storage, { ...file, cacheSeconds: ONE_DAY_SECONDS });
    }),
  );

  router.get('/calls', requireAuth, requireVerified, async (req: Request, res: Response) => {
    res.json(await calls.history(authOf(req).user._id));
  });
  router.get('/calls/ice-servers', requireAuth, requireVerified, (_req, res) => {
    res.json(calls.iceServers());
  });
  return router;
}
