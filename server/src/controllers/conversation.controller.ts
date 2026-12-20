import type { UploadFields } from '@chat/shared';
import type { Request, Response } from 'express';
import { authOf } from '../middleware/auth';
import { fileOf } from '../middleware/upload';
import type { ConversationService } from '../services/conversation.service';
import type { HistoryQuery, MessageService } from '../services/message.service';

type ById = { params: { id: string } };
type ByMember = { params: { id: string; userId: string } };

export function createConversationController(
  conversations: ConversationService,
  messages: MessageService,
) {
  const setAdmin =
    (isAdmin: boolean) =>
    async ({ params }: ByMember, req: Request, res: Response) => {
      await conversations.setAdmin(params.id, authOf(req).user._id, params.userId, isAdmin);
      res.status(204).end();
    };

  return {
    list: async (req: Request, res: Response) => {
      res.json(await conversations.list(authOf(req).user._id));
    },

    get: async ({ params }: ById, req: Request, res: Response) => {
      res.json(await conversations.get(params.id, authOf(req).user._id));
    },

    openDirect: async ({ body }: { body: { userId: string } }, req: Request, res: Response) => {
      res.json(await conversations.openDirect(authOf(req).user._id, body.userId));
    },

    createGroup: async (
      { body }: { body: { name: string; memberIds: string[] } },
      req: Request,
      res: Response,
    ) => {
      const { name, memberIds } = body;
      res.status(201).json(await conversations.createGroup(authOf(req).user._id, name, memberIds));
    },

    rename: async (
      { params, body }: ById & { body: { name: string } },
      req: Request,
      res: Response,
    ) => {
      await conversations.rename(params.id, authOf(req).user._id, body.name);
      res.status(204).end();
    },

    addMembers: async (
      { params, body }: ById & { body: { userIds: string[] } },
      req: Request,
      res: Response,
    ) => {
      await conversations.addMembers(params.id, authOf(req).user._id, body.userIds);
      res.status(204).end();
    },

    removeMember: async ({ params }: ByMember, req: Request, res: Response) => {
      await conversations.removeMember(params.id, authOf(req).user._id, params.userId);
      res.status(204).end();
    },

    leave: async ({ params }: ById, req: Request, res: Response) => {
      await conversations.leave(params.id, authOf(req).user._id);
      res.status(204).end();
    },

    addAdmin: setAdmin(true),
    removeAdmin: setAdmin(false),

    history: async (
      { params, query }: ById & { query: HistoryQuery },
      req: Request,
      res: Response,
    ) => {
      res.json(await messages.history(params.id, authOf(req).user._id, query));
    },

    sendFile: async (
      { params, body }: ById & { body: UploadFields },
      req: Request,
      res: Response,
    ) => {
      const { user } = authOf(req);
      res.status(201).json(await messages.sendFile(user._id, params.id, fileOf(req), body));
    },
  };
}
