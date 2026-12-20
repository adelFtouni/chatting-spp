import { LIMITS, type MessageDto, type MessagePage, type UploadFields } from '@chat/shared';
import type { Types } from 'mongoose';
import { z } from 'zod';
import type { AppContext } from '../context';
import { ConversationModel, type Conversation } from '../models/Conversation';
import { MessageModel, type Attachment, type Message } from '../models/Message';
import { findMessageDtos } from '../serializers/message';
import { BadRequestError, ForbiddenError, NotFoundError } from '../utils/AppError';
import { duplicateKeyField } from '../utils/mongo';
import type { ConversationService } from './conversation.service';
import { inspectAttachment, inspectVoice, newStorageKey, type UploadedFile } from './file.service';

type Id = Types.ObjectId;

interface NewMessage {
  conversationId: string;
  clientId: string;
  content: string;
  replyTo?: string | undefined;
  type?: Message['type'];
  attachment?: Attachment;
}

/** `<createdAt in ms>_<message id>`: messages sent in the same millisecond are not skipped. */
const cursorSchema = z
  .string()
  .regex(/^\d{1,15}_[0-9a-f]{24}$/)
  .transform((value) => {
    const [time, id] = value.split('_');
    return { createdAt: new Date(Number(time)), id };
  });

export const historyQuerySchema = z.object({
  cursor: cursorSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(LIMITS.messagePage),
});
export type HistoryQuery = z.output<typeof historyQuerySchema>;

const RECEIPTS = {
  read: { list: 'readBy', state: 'lastReadAt', event: 'message:read' },
  delivered: { list: 'deliveredTo', state: 'lastDeliveredAt', event: 'message:delivered' },
} as const;
type ReceiptKind = keyof typeof RECEIPTS;

export function createMessageService(
  { realtime, storage, logger }: AppContext,
  conversations: ConversationService,
) {
  async function toDto(messageId: Id): Promise<MessageDto> {
    const [dto] = await findMessageDtos({ _id: messageId });
    if (!dto) throw new NotFoundError('Message not found');
    return dto;
  }

  /** Finds a message that still exists in a conversation the user belongs to. */
  async function requireMessage(messageId: string, userId: Id) {
    const message = await MessageModel.findOne({ _id: messageId, deletedAt: null }).lean();
    if (!message) throw new NotFoundError('Message not found');
    const conversation = await conversations.requireMember(message.conversationId, userId);
    return { message, conversation };
  }

  async function deleteFile(key: string): Promise<void> {
    await storage
      .delete(key)
      .catch((err: unknown) => logger.error({ err, key }, 'Could not delete a file'));
  }

  async function create(sender: Id, input: NewMessage): Promise<MessageDto> {
    const { conversationId, clientId, replyTo, attachment } = input;
    let message: Message;
    try {
      if (replyTo && !(await MessageModel.exists({ _id: replyTo, conversationId }))) {
        throw new BadRequestError('The message you are replying to is not in this conversation');
      }
      const created = await MessageModel.create({
        conversationId,
        sender,
        clientId,
        type: input.type ?? 'text',
        content: input.content,
        attachment: attachment ?? null,
        replyTo: replyTo ?? null,
      });
      message = created.toObject();
    } catch (err) {
      // No message points to this file, so nothing else would ever remove it.
      if (attachment) await deleteFile(attachment.key);
      if (!duplicateKeyField(err)) throw err;
      // A retry of a message that did arrive. Answer as if it had just been sent.
      const original = await MessageModel.findOne({ sender, clientId, conversationId }).lean();
      if (!original) throw new BadRequestError('That message id was already used');
      return toDto(original._id);
    }

    await ConversationModel.updateOne(
      { _id: conversationId, activeAt: { $lte: message.createdAt } },
      { $set: { lastMessage: message._id, activeAt: message.createdAt } },
    );
    const dto = await toDto(message._id);
    realtime.toConversation(conversationId)?.emit('message:new', dto);
    return dto;
  }

  async function mark(
    kind: ReceiptKind,
    conversation: Conversation,
    user: Id,
    upTo: Date,
  ): Promise<void> {
    const { list, state, event } = RECEIPTS[kind];
    const previous = conversation.readState.find((item) => item.user.equals(user))?.[state];
    if (!previous || upTo < previous) return;
    const result = await MessageModel.updateMany(
      {
        conversationId: conversation._id,
        createdAt: { $gte: previous, $lte: upTo },
        sender: { $ne: user },
        [`${list}.user`]: { $ne: user },
      },
      { $push: { [list]: { user, at: new Date() } } },
    );
    await ConversationModel.updateOne(
      { _id: conversation._id, 'readState.user': user },
      { $max: { [`readState.$.${state}`]: upTo } },
    );
    if (result.modifiedCount === 0) return;
    realtime.toConversation(conversation._id)?.emit(event, {
      conversationId: conversation._id.toString(),
      userId: user.toString(),
      upTo: upTo.toISOString(),
    });
  }

  return {
    async send(sender: Id, input: NewMessage): Promise<MessageDto> {
      const conversation = await conversations.requireMember(input.conversationId, sender);
      await conversations.assertCanWrite(conversation, sender);
      return create(sender, input);
    },

    async sendFile(
      sender: Id,
      conversationId: string,
      file: UploadedFile,
      fields: UploadFields,
    ): Promise<MessageDto> {
      const conversation = await conversations.requireMember(conversationId, sender);
      await conversations.assertCanWrite(conversation, sender);
      const { type, ...details } =
        fields.kind === 'voice' ? await inspectVoice(file, fields) : await inspectAttachment(file);

      const key = newStorageKey('attachments');
      await storage.put(key, file.buffer);
      return create(sender, {
        conversationId,
        clientId: fields.clientId,
        content: type === 'voice' ? '' : fields.content,
        replyTo: fields.replyTo,
        type,
        attachment: { key, ...details },
      });
    },

    async history(
      conversationId: string,
      userId: Id,
      { cursor, limit }: HistoryQuery,
    ): Promise<MessagePage> {
      await conversations.requireMember(conversationId, userId);
      const older = cursor && {
        $or: [
          { createdAt: { $lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, _id: { $lt: cursor.id } },
        ],
      };
      // One extra message shows whether there is another page.
      const found = await findMessageDtos({ conversationId, ...older }, limit + 1);
      const messages = found.slice(0, limit);
      const last = messages.at(-1);
      const nextCursor =
        found.length > limit && last ? `${Date.parse(last.createdAt)}_${last.id}` : null;
      return { messages, nextCursor };
    },

    async edit(messageId: string, userId: Id, content: string): Promise<MessageDto> {
      const { message, conversation } = await requireMessage(messageId, userId);
      if (!message.sender.equals(userId)) {
        throw new ForbiddenError('You can only edit your own messages');
      }
      if (message.type !== 'text') throw new BadRequestError('Only text messages can be edited');
      await conversations.assertCanWrite(conversation, userId);
      await MessageModel.updateOne(
        { _id: message._id, deletedAt: null },
        { $set: { content, editedAt: new Date() } },
      );
      const dto = await toDto(message._id);
      realtime.toConversation(message.conversationId)?.emit('message:edit', dto);
      return dto;
    },

    /** Keeps the record, hides the content, and removes any file. */
    async remove(messageId: string, userId: Id): Promise<void> {
      const { message, conversation } = await requireMessage(messageId, userId);
      const isAdmin = conversation.admins.some((id) => id.equals(userId));
      if (!message.sender.equals(userId) && !isAdmin) {
        throw new ForbiddenError('You can only delete your own messages');
      }
      const deletedAt = new Date();
      await MessageModel.updateOne({ _id: message._id }, { $set: { deletedAt } });
      realtime.toConversation(message.conversationId)?.emit('message:delete', {
        conversationId: message.conversationId.toString(),
        messageId,
        deletedAt: deletedAt.toISOString(),
      });
      if (message.attachment) await deleteFile(message.attachment.key);
    },

    async react(messageId: string, userId: Id, emoji: string, active: boolean): Promise<void> {
      const { message, conversation } = await requireMessage(messageId, userId);
      await conversations.assertCanWrite(conversation, userId);
      const reactions = { user: userId, emoji };
      const updated = await MessageModel.findOneAndUpdate(
        { _id: message._id, deletedAt: null },
        active ? { $addToSet: { reactions } } : { $pull: { reactions } },
        { returnDocument: 'after' },
      ).lean();
      if (!updated) throw new NotFoundError('Message not found');
      realtime.toConversation(message.conversationId)?.emit('message:reaction', {
        conversationId: message.conversationId.toString(),
        messageId,
        reactions: updated.reactions.map((item) => ({
          userId: item.user.toString(),
          emoji: item.emoji,
        })),
      });
    },

    async markUpTo(
      kind: ReceiptKind,
      userId: Id,
      conversationId: string,
      messageId: string,
    ): Promise<void> {
      const [conversation, message] = await Promise.all([
        conversations.requireMember(conversationId, userId),
        MessageModel.findOne({ _id: messageId, conversationId }).select('createdAt').lean(),
      ]);
      if (!message) throw new NotFoundError('Message not found');
      await mark(kind, conversation, userId, message.createdAt);
    },

    /** Called when a user comes online: everything sent meanwhile has now reached them. */
    async markAllDelivered(userId: Id): Promise<void> {
      const now = new Date();
      const all = await ConversationModel.find({ members: userId }).lean();
      const waiting = all.filter((conversation) => {
        const state = conversation.readState.find((item) => item.user.equals(userId));
        return state && conversation.activeAt >= state.lastDeliveredAt;
      });
      await Promise.all(
        waiting.map((conversation) => mark('delivered', conversation, userId, now)),
      );
    },

    async attachment(messageId: string, userId: Id): Promise<Attachment> {
      const { message } = await requireMessage(messageId, userId);
      if (!message.attachment) throw new NotFoundError('File not found');
      return message.attachment;
    },
  };
}

export type MessageService = ReturnType<typeof createMessageService>;
