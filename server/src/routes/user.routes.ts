import {
  deleteAccountSchema,
  idSchema,
  LIMITS,
  reportUserSchema,
  updateProfileSchema,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { createUserController } from '../controllers/user.controller';
import { requireVerified } from '../middleware/auth';
import { createRateLimiter } from '../middleware/rateLimit';
import { uploadFile } from '../middleware/upload';
import { validated } from '../middleware/validate';

const params = z.object({ id: idSchema });
const searchQuery = z.object({ q: z.string().trim().min(1).max(LIMITS.displayNameMax) });

export function createUserRouter(
  controller: ReturnType<typeof createUserController>,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth);

  router.patch('/me', validated({ body: updateProfileSchema }, controller.updateMe));
  router.delete('/me', validated({ body: deleteAccountSchema }, controller.deleteMe));
  router.post(
    '/me/avatar',
    createRateLimiter({ windowMs: 60 * 60 * 1000, max: 30 }),
    uploadFile(LIMITS.avatarBytes),
    controller.uploadAvatar,
  );
  router.delete('/me/avatar', controller.removeAvatar);
  router.get('/:id/avatar', validated({ params }, controller.avatar));

  router.use(requireVerified);
  router.get('/search', validated({ query: searchQuery }, controller.search));
  router.get('/blocked', controller.listBlocked);
  router.put('/:id/block', validated({ params }, controller.block));
  router.delete('/:id/block', validated({ params }, controller.unblock));
  router.post(
    '/:id/report',
    createRateLimiter({ windowMs: 60 * 60 * 1000, max: 20 }),
    validated({ params, body: reportUserSchema }, controller.report),
  );
  return router;
}
