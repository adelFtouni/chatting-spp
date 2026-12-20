import {
  addMembersSchema,
  createDirectSchema,
  createGroupSchema,
  idSchema,
  LIMITS,
  renameGroupSchema,
  uploadFieldsSchema,
} from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { createConversationController } from '../controllers/conversation.controller';
import { requireVerified } from '../middleware/auth';
import { createRateLimiter } from '../middleware/rateLimit';
import { uploadFile } from '../middleware/upload';
import { validated } from '../middleware/validate';
import { historyQuerySchema } from '../services/message.service';

const params = z.object({ id: idSchema });
const memberParams = z.object({ id: idSchema, userId: idSchema });

export function createConversationRouter(
  controller: ReturnType<typeof createConversationController>,
  requireAuth: RequestHandler,
): Router {
  const router = Router();
  router.use(requireAuth, requireVerified);

  router.get('/', controller.list);
  router.post('/direct', validated({ body: createDirectSchema }, controller.openDirect));
  router.post('/group', validated({ body: createGroupSchema }, controller.createGroup));
  router.get('/:id', validated({ params }, controller.get));
  router.patch('/:id', validated({ params, body: renameGroupSchema }, controller.rename));

  router.post('/:id/members', validated({ params, body: addMembersSchema }, controller.addMembers));
  router.delete(
    '/:id/members/:userId',
    validated({ params: memberParams }, controller.removeMember),
  );
  router.post('/:id/leave', validated({ params }, controller.leave));
  router.put('/:id/admins/:userId', validated({ params: memberParams }, controller.addAdmin));
  router.delete('/:id/admins/:userId', validated({ params: memberParams }, controller.removeAdmin));

  router.get('/:id/messages', validated({ params, query: historyQuerySchema }, controller.history));
  router.post(
    '/:id/attachments',
    createRateLimiter({ windowMs: 60 * 1000, max: 30 }),
    uploadFile(LIMITS.attachmentBytes),
    validated({ params, body: uploadFieldsSchema }, controller.sendFile),
  );
  return router;
}
