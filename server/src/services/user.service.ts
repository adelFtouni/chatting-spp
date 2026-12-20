import type {
  AccountUser,
  PublicUser,
  reportUserSchema,
  UpdateProfileInput,
  UserSearchResult,
} from '@chat/shared';
import type { Types } from 'mongoose';
import type { z } from 'zod';
import type { AppContext } from '../context';
import { ConversationModel } from '../models/Conversation';
import { MessageModel } from '../models/Message';
import { ReportModel } from '../models/Report';
import { UserModel, type User } from '../models/User';
import { PUBLIC_USER_FIELDS, toAccountUser, toPublicUser } from '../serializers/user';
import { BadRequestError, NotFoundError, UnauthorizedError } from '../utils/AppError';
import { randomToken } from '../utils/crypto';
import type { ConversationService } from './conversation.service';
import { inspectAvatar, newStorageKey, type UploadedFile } from './file.service';
import type { SessionService } from './session.service';

type Id = Types.ObjectId;
export type ReportInput = z.output<typeof reportUserSchema>;

const SEARCH_LIMIT = 20;

export function createUserService(
  { storage, realtime, logger }: AppContext,
  sessions: SessionService,
  conversations: ConversationService,
) {
  async function requireOther(userId: Id, targetId: string): Promise<User> {
    if (userId.toString() === targetId) throw new BadRequestError('That is your own account');
    const target = await UserModel.findOne({ _id: targetId, deletedAt: null }).lean();
    if (!target) throw new NotFoundError('Person not found');
    return target;
  }

  async function setAvatar(userId: Id, avatar: User['avatar']): Promise<AccountUser> {
    const before = await UserModel.findOneAndUpdate({ _id: userId }, { $set: { avatar } }).lean();
    if (!before) throw new UnauthorizedError();
    if (before.avatar) {
      await storage
        .delete(before.avatar.key)
        .catch((err: unknown) => logger.error({ err }, 'Could not delete an old avatar'));
    }
    return toAccountUser({ ...before, avatar });
  }

  return {
    async updateProfile(userId: Id, input: UpdateProfileInput): Promise<AccountUser> {
      const user = await UserModel.findOneAndUpdate(
        { _id: userId },
        { $set: input },
        { returnDocument: 'after' },
      ).lean();
      if (!user) throw new UnauthorizedError();
      return toAccountUser(user);
    },

    async uploadAvatar(userId: Id, file: UploadedFile): Promise<AccountUser> {
      const { mimeType } = await inspectAvatar(file);
      const key = newStorageKey('avatars');
      await storage.put(key, file.buffer);
      return setAvatar(userId, { key, mimeType });
    },

    removeAvatar: (userId: Id) => setAvatar(userId, null),

    async avatar(userId: string): Promise<NonNullable<User['avatar']>> {
      const user = await UserModel.findById(userId).select('avatar').lean();
      if (!user?.avatar) throw new NotFoundError('This person has no avatar');
      return user.avatar;
    },

    /** Strips everything personal but keeps the record, so other people's chats stay readable. */
    async deleteAccount(user: User): Promise<void> {
      const id = user._id.toString();
      await sessions.revokeAll(user._id);
      await conversations.leaveAllGroups(user._id);
      await setAvatar(user._id, null);
      await UserModel.updateOne(
        { _id: user._id },
        {
          $set: {
            // Longer than the username limit, so nobody can register it.
            username: `deleted_${id}`,
            email: `${id}@deleted.invalid`,
            displayName: 'Deleted account',
            bio: '',
            passwordHash: `deleted:${randomToken()}`,
            passwordReset: null,
            blockedUserIds: [],
            lastSeenAt: null,
            deletedAt: new Date(),
          },
        },
      );
    },

    async search(user: User, query: string): Promise<UserSearchResult[]> {
      const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const users = await UserModel.find({
        _id: { $ne: user._id },
        $or: [{ username: pattern }, { displayName: pattern }],
        emailVerifiedAt: { $ne: null },
        deletedAt: null,
        blockedUserIds: { $ne: user._id },
      })
        .select(PUBLIC_USER_FIELDS)
        .sort({ username: 1 })
        .limit(SEARCH_LIMIT)
        .lean();
      const blocked = new Set(user.blockedUserIds.map(String));
      return users.map((found) => ({
        ...toPublicUser(found),
        blockedByMe: blocked.has(found._id.toString()),
      }));
    },

    async listBlocked(user: User): Promise<PublicUser[]> {
      const users = await UserModel.find({ _id: { $in: user.blockedUserIds } })
        .select(PUBLIC_USER_FIELDS)
        .sort({ username: 1 })
        .lean();
      return users.map(toPublicUser);
    },

    async block(userId: Id, targetId: string): Promise<void> {
      const target = await requireOther(userId, targetId);
      await UserModel.updateOne({ _id: userId }, { $addToSet: { blockedUserIds: target._id } });
      const hidden = { online: false, lastSeenAt: null };
      realtime
        .toUser(target._id)
        ?.emit('presence:update', { userId: userId.toString(), ...hidden });
      realtime.toUser(userId)?.emit('presence:update', { userId: targetId, ...hidden });
    },

    async unblock(userId: Id, targetId: string): Promise<void> {
      await UserModel.updateOne({ _id: userId }, { $pull: { blockedUserIds: targetId } });
    },

    async report(userId: Id, targetId: string, input: ReportInput): Promise<void> {
      const { reason, details, messageId } = input;
      const target = await requireOther(userId, targetId);
      if (messageId) {
        const message = await MessageModel.findOne({ _id: messageId, sender: target._id }).lean();
        if (!message) throw new NotFoundError('Message not found');
        await conversations.requireMember(message.conversationId, userId);
      }
      await ReportModel.create({
        reporter: userId,
        reportedUser: target._id,
        message: messageId ?? null,
        reason,
        details,
      });
    },

    /** Tells everyone who shares a conversation with the user, except across a block. */
    async announcePresence(userId: Id, online: boolean): Promise<void> {
      const lastSeenAt = new Date();
      const user = await UserModel.findOneAndUpdate(
        { _id: userId, deletedAt: null },
        { $set: { lastSeenAt } },
      ).lean();
      if (!user) return;
      const contacts = await ConversationModel.distinct('members', { members: userId });
      const visible = await UserModel.find({
        _id: { $in: contacts, $nin: [userId, ...user.blockedUserIds] },
        blockedUserIds: { $ne: userId },
      })
        .select('_id')
        .lean();
      for (const contact of visible) {
        realtime.toUser(contact._id)?.emit('presence:update', {
          userId: userId.toString(),
          online,
          lastSeenAt: lastSeenAt.toISOString(),
        });
      }
    },
  };
}

export type UserService = ReturnType<typeof createUserService>;
