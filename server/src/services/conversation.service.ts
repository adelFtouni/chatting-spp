import { LIMITS, type ConversationDto } from '@chat/shared';
import type { HydratedDocument, Types } from 'mongoose';
import type { AppContext } from '../context';
import { ConversationModel, type Conversation, type ReadState } from '../models/Conversation';
import { MessageModel } from '../models/Message';
import { UserModel, type User } from '../models/User';
import { findMessageDtos } from '../serializers/message';
import { PUBLIC_USER_FIELDS, toPublicUser, type PublicUserSource } from '../serializers/user';
import { BadRequestError, ForbiddenError, NotFoundError } from '../utils/AppError';
import { duplicateKeyField } from '../utils/mongo';

type Id = Types.ObjectId;
type Member = PublicUserSource & Pick<User, 'lastSeenAt' | 'blockedUserIds'>;

const MAX_LISTED = 200;

const has = (ids: Id[], id: Id | string) => ids.some((item) => item.toString() === id.toString());
const without = (ids: Id[], id: Id | string) =>
  ids.filter((item) => item.toString() !== id.toString());

const directKey = (a: Id | string, b: Id | string) => [a.toString(), b.toString()].sort().join(':');

/** New members start with nothing unread. */
function readStateFor(user: Id): ReadState {
  const now = new Date();
  return { user, lastReadAt: now, lastDeliveredAt: now };
}

/** True when either person has blocked the other. */
export async function isBlockedBetween(a: Id, b: Id): Promise<boolean> {
  const found = await UserModel.exists({
    $or: [
      { _id: a, blockedUserIds: b },
      { _id: b, blockedUserIds: a },
    ],
  });
  return found !== null;
}

export function createConversationService({ realtime, storage, logger }: AppContext) {
  async function countUnread(
    conversations: Conversation[],
    viewer: Id,
  ): Promise<Map<string, number>> {
    const ranges = conversations.flatMap((conversation) => {
      const state = conversation.readState.find((item) => item.user.equals(viewer));
      return state
        ? [{ conversationId: conversation._id, createdAt: { $gte: state.lastReadAt } }]
        : [];
    });
    if (ranges.length === 0) return new Map();
    const counts = await MessageModel.aggregate<{ _id: Id; count: number }>([
      {
        $match: {
          $or: ranges,
          sender: { $ne: viewer },
          'readBy.user': { $ne: viewer },
          deletedAt: null,
        },
      },
      { $group: { _id: '$conversationId', count: { $sum: 1 } } },
    ]);
    return new Map(counts.map(({ _id, count }) => [_id.toString(), count]));
  }

  async function toDtos(conversations: Conversation[], viewer: Id): Promise<ConversationDto[]> {
    const userIds = [...new Set(conversations.flatMap((c) => c.members.map(String)))];
    const lastMessageIds = conversations.flatMap((c) => c.lastMessage ?? []);
    const [users, messages, unread] = await Promise.all([
      UserModel.find({ _id: { $in: userIds } })
        .select(`${PUBLIC_USER_FIELDS} lastSeenAt blockedUserIds`)
        .lean<Member[]>(),
      findMessageDtos({ _id: { $in: lastMessageIds } }),
      countUnread(conversations, viewer),
    ]);
    const usersById = new Map(users.map((user) => [user._id.toString(), user]));
    const messagesById = new Map(messages.map((message) => [message.id, message]));
    const blockedByViewer = usersById.get(viewer.toString())?.blockedUserIds ?? [];

    return conversations.map((conversation) => ({
      id: conversation._id.toString(),
      type: conversation.type,
      name: conversation.name,
      members: conversation.members.flatMap((id) => {
        const user = usersById.get(id.toString());
        if (!user) return [];
        // Blocking hides activity in both directions.
        const hidden = has(user.blockedUserIds, viewer) || has(blockedByViewer, id);
        return [
          {
            ...toPublicUser(user),
            online: !hidden && realtime.isOnline(id),
            lastSeenAt: hidden ? null : (user.lastSeenAt?.toISOString() ?? null),
          },
        ];
      }),
      adminIds: conversation.admins.map(String),
      lastMessage: messagesById.get(conversation.lastMessage?.toString() ?? '') ?? null,
      unreadCount: unread.get(conversation._id.toString()) ?? 0,
      activeAt: conversation.activeAt.toISOString(),
    }));
  }

  async function toDto(conversation: Conversation, viewer: Id): Promise<ConversationDto> {
    const [dto] = await toDtos([conversation], viewer);
    if (!dto) throw new NotFoundError('Conversation not found');
    return dto;
  }

  /** Sends each member their own view, because unread counts and blocks differ. */
  async function broadcast(conversation: Conversation): Promise<void> {
    await Promise.all(
      conversation.members.map(async (member) => {
        if (!realtime.isOnline(member)) return;
        realtime.toUser(member)?.emit('conversation:updated', await toDto(conversation, member));
      }),
    );
  }

  /** Non-members get the same answer as for a conversation that does not exist. */
  async function requireMember(conversationId: Id | string, userId: Id): Promise<Conversation> {
    const conversation = await ConversationModel.findOne({
      _id: conversationId,
      members: userId,
    }).lean();
    if (!conversation) throw new NotFoundError('Conversation not found');
    return conversation;
  }

  async function requireGroup(
    conversationId: string,
    userId: Id,
  ): Promise<HydratedDocument<Conversation>> {
    const conversation = await ConversationModel.findOne({ _id: conversationId, members: userId });
    if (!conversation) throw new NotFoundError('Conversation not found');
    if (conversation.type !== 'group') throw new BadRequestError('This is not a group');
    return conversation;
  }

  async function requireGroupAdmin(
    conversationId: string,
    userId: Id,
  ): Promise<HydratedDocument<Conversation>> {
    const conversation = await requireGroup(conversationId, userId);
    if (!has(conversation.admins, userId)) {
      throw new ForbiddenError('Only group admins can do that');
    }
    return conversation;
  }

  /** Finds people who can be contacted: verified, not deleted, and not on either block list. */
  async function contactable(userId: Id, targetIds: string[]): Promise<Id[]> {
    const viewer = await UserModel.findById(userId).select('blockedUserIds').lean();
    const users = await UserModel.find({
      _id: { $in: targetIds, $nin: [userId, ...(viewer?.blockedUserIds ?? [])] },
      emailVerifiedAt: { $ne: null },
      deletedAt: null,
      blockedUserIds: { $ne: userId },
    })
      .select('_id')
      .lean();
    if (users.length !== targetIds.length) {
      throw new BadRequestError('Some of those people cannot be contacted');
    }
    return users.map((user) => user._id);
  }

  async function deleteConversation(conversationId: Id): Promise<void> {
    const withFiles = await MessageModel.find({ conversationId, attachment: { $ne: null } })
      .select('attachment')
      .lean();
    await MessageModel.deleteMany({ conversationId });
    await ConversationModel.deleteOne({ _id: conversationId });
    for (const { attachment } of withFiles) {
      if (!attachment) continue;
      await storage
        .delete(attachment.key)
        .catch((err: unknown) => logger.error({ err }, 'Could not delete an attachment'));
    }
  }

  async function removeFromGroup(
    conversation: HydratedDocument<Conversation>,
    userId: Id | string,
  ): Promise<void> {
    conversation.members = without(conversation.members, userId);
    conversation.admins = without(conversation.admins, userId);
    conversation.readState = conversation.readState.filter(
      (state) => state.user.toString() !== userId.toString(),
    );
    const [longestMember] = conversation.members;
    if (!longestMember) {
      await deleteConversation(conversation._id);
    } else {
      // A group always has an admin, so it can still be managed.
      if (conversation.admins.length === 0) conversation.admins = [longestMember];
      await conversation.save();
    }
    const conversationId = conversation._id.toString();
    realtime.leaveConversation(userId, conversationId);
    realtime.toUser(userId)?.emit('conversation:removed', { conversationId });
    if (longestMember) await broadcast(conversation.toObject());
  }

  return {
    requireMember,

    /** Direct messages stop when someone blocks the other or deletes their account. */
    async assertCanWrite(conversation: Conversation, userId: Id): Promise<void> {
      if (conversation.type !== 'direct') return;
      const other = conversation.members.find((id) => !id.equals(userId));
      if (
        !other ||
        !(await UserModel.exists({ _id: other, deletedAt: null })) ||
        (await isBlockedBetween(userId, other))
      ) {
        throw new ForbiddenError('You cannot message this person');
      }
    },

    async list(userId: Id): Promise<ConversationDto[]> {
      const conversations = await ConversationModel.find({
        members: userId,
        // An empty chat that someone else opened stays hidden until they write.
        $or: [{ type: 'group' }, { lastMessage: { $ne: null } }, { createdBy: userId }],
      })
        .sort({ activeAt: -1 })
        .limit(MAX_LISTED)
        .lean();
      return toDtos(conversations, userId);
    },

    async get(conversationId: string, userId: Id): Promise<ConversationDto> {
      return toDto(await requireMember(conversationId, userId), userId);
    },

    async openDirect(userId: Id, targetId: string): Promise<ConversationDto> {
      const key = directKey(userId, targetId);
      const existing = await ConversationModel.findOne({ directKey: key }).lean();
      if (existing) return toDto(existing, userId);

      const [target] = await contactable(userId, [targetId]);
      if (!target) throw new NotFoundError('Person not found');
      const members = [userId, target];
      try {
        const created = await ConversationModel.create({
          type: 'direct',
          directKey: key,
          members,
          createdBy: userId,
          activeAt: new Date(),
          readState: members.map(readStateFor),
        });
        realtime.joinConversation(members, created._id);
        return await toDto(created.toObject(), userId);
      } catch (err) {
        // Both people opened the chat at the same moment.
        if (!duplicateKeyField(err)) throw err;
        const winner = await ConversationModel.findOne({ directKey: key }).lean();
        if (!winner) throw err;
        return toDto(winner, userId);
      }
    },

    async createGroup(userId: Id, name: string, memberIds: string[]): Promise<ConversationDto> {
      const others = await contactable(
        userId,
        memberIds.filter((id) => id !== userId.toString()),
      );
      const members = [userId, ...others];
      const created = await ConversationModel.create({
        type: 'group',
        name,
        members,
        admins: [userId],
        createdBy: userId,
        activeAt: new Date(),
        readState: members.map(readStateFor),
      });
      realtime.joinConversation(members, created._id);
      const conversation = created.toObject();
      await broadcast(conversation);
      return toDto(conversation, userId);
    },

    async rename(conversationId: string, userId: Id, name: string): Promise<void> {
      const conversation = await requireGroupAdmin(conversationId, userId);
      conversation.name = name;
      await conversation.save();
      await broadcast(conversation.toObject());
    },

    async addMembers(conversationId: string, userId: Id, userIds: string[]): Promise<void> {
      const conversation = await requireGroupAdmin(conversationId, userId);
      const added = await contactable(
        userId,
        userIds.filter((id) => !has(conversation.members, id)),
      );
      if (conversation.members.length + added.length > LIMITS.groupMembersMax) {
        throw new BadRequestError(`Groups can have at most ${LIMITS.groupMembersMax} members`);
      }
      conversation.members.push(...added);
      conversation.readState.push(...added.map(readStateFor));
      await conversation.save();
      realtime.joinConversation(added, conversation._id);
      await broadcast(conversation.toObject());
    },

    async removeMember(conversationId: string, userId: Id, targetId: string): Promise<void> {
      const conversation = await requireGroupAdmin(conversationId, userId);
      if (!has(conversation.members, targetId)) {
        throw new NotFoundError('That person is not in the group');
      }
      await removeFromGroup(conversation, targetId);
    },

    async leave(conversationId: string, userId: Id): Promise<void> {
      await removeFromGroup(await requireGroup(conversationId, userId), userId);
    },

    async leaveAllGroups(userId: Id): Promise<void> {
      for (const group of await ConversationModel.find({ type: 'group', members: userId })) {
        await removeFromGroup(group, userId);
      }
    },

    async setAdmin(
      conversationId: string,
      userId: Id,
      targetId: string,
      isAdmin: boolean,
    ): Promise<void> {
      const conversation = await requireGroupAdmin(conversationId, userId);
      const target = conversation.members.find((id) => id.toString() === targetId);
      if (!target) throw new NotFoundError('That person is not in the group');
      const others = without(conversation.admins, targetId);
      if (!isAdmin && others.length === 0) {
        throw new BadRequestError('A group needs at least one admin');
      }
      conversation.admins = isAdmin ? [...others, target] : others;
      await conversation.save();
      await broadcast(conversation.toObject());
    },

    async idsFor(userId: Id): Promise<string[]> {
      const conversations = await ConversationModel.find({ members: userId }).select('_id').lean();
      return conversations.map(({ _id }) => _id.toString());
    },

    async hasDirect(a: Id, b: Id | string): Promise<boolean> {
      return (await ConversationModel.exists({ directKey: directKey(a, b) })) !== null;
    },
  };
}

export type ConversationService = ReturnType<typeof createConversationService>;
