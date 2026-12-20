import type { DeleteAccountInput, UpdateProfileInput } from '@chat/shared';
import type { Request, Response } from 'express';
import type { AppContext } from '../context';
import { authOf } from '../middleware/auth';
import { fileOf } from '../middleware/upload';
import type { AuthService } from '../services/auth.service';
import type { ReportInput, UserService } from '../services/user.service';
import { clearAuthCookies } from '../utils/cookies';
import { sendStoredFile } from '../utils/sendFile';

type ById = { params: { id: string } };

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

export function createUserController(
  { env, storage }: AppContext,
  auth: AuthService,
  users: UserService,
) {
  return {
    updateMe: async ({ body }: { body: UpdateProfileInput }, req: Request, res: Response) => {
      res.json(await users.updateProfile(authOf(req).user._id, body));
    },

    deleteMe: async ({ body }: { body: DeleteAccountInput }, req: Request, res: Response) => {
      const { user } = authOf(req);
      await auth.confirmPassword(user, body.password);
      await users.deleteAccount(user);
      clearAuthCookies(res, env);
      res.status(204).end();
    },

    uploadAvatar: async (req: Request, res: Response) => {
      res.json(await users.uploadAvatar(authOf(req).user._id, fileOf(req)));
    },

    removeAvatar: async (req: Request, res: Response) => {
      res.json(await users.removeAvatar(authOf(req).user._id));
    },

    avatar: async ({ params }: ById, req: Request, res: Response) => {
      const avatar = await users.avatar(params.id);
      await sendStoredFile(req, res, storage, { ...avatar, cacheSeconds: ONE_YEAR_SECONDS });
    },

    search: async ({ query }: { query: { q: string } }, req: Request, res: Response) => {
      res.json(await users.search(authOf(req).user, query.q));
    },

    listBlocked: async (req: Request, res: Response) => {
      res.json(await users.listBlocked(authOf(req).user));
    },

    block: async ({ params }: ById, req: Request, res: Response) => {
      await users.block(authOf(req).user._id, params.id);
      res.status(204).end();
    },

    unblock: async ({ params }: ById, req: Request, res: Response) => {
      await users.unblock(authOf(req).user._id, params.id);
      res.status(204).end();
    },

    report: async ({ params, body }: ById & { body: ReportInput }, req: Request, res: Response) => {
      await users.report(authOf(req).user._id, params.id, body);
      res.status(204).end();
    },
  };
}
