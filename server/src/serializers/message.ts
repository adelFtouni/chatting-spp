import type { MessageDto } from '@chat/shared';
import type { PopulateOptions, QueryFilter } from 'mongoose';
import { MessageModel, type Message } from '../models/Message';
import { PUBLIC_USER_FIELDS, toPublicUser, type PublicUserSource } from './user';

const populate: PopulateOptions[] = [
  { path: 'sender', select: PUBLIC_USER_FIELDS },
  {
    path: 'replyTo',
    select: 'sender type content deletedAt',
    populate: { path: 'sender', select: PUBLIC_USER_FIELDS },
  },
];

type QuotedMessage = Pick<Message, '_id' | 'type' | 'content' | 'deletedAt'> & {
  sender: PublicUserSource;
};

type PopulatedMessage = Omit<Message, 'sender' | 'replyTo'> & {
  sender: PublicUserSource;
  replyTo: QuotedMessage | null;
};

function toMessageDto(message: PopulatedMessage): MessageDto {
  const id = message._id.toString();
  const { attachment, replyTo } = message;
  const deleted = message.deletedAt !== null;
  return {
    id,
    conversationId: message.conversationId.toString(),
    clientId: message.clientId,
    sender: toPublicUser(message.sender),
    type: message.type,
    content: deleted ? '' : message.content,
    attachment:
      attachment && !deleted
        ? {
            url: `/api/messages/${id}/attachment`,
            name: attachment.name,
            mimeType: attachment.mimeType,
            size: attachment.size,
            width: attachment.width,
            height: attachment.height,
            durationMs: attachment.durationMs,
            waveform: attachment.waveform,
          }
        : null,
    replyTo: replyTo && {
      id: replyTo._id.toString(),
      senderId: replyTo.sender._id.toString(),
      senderName: replyTo.sender.displayName,
      type: replyTo.type,
      content: replyTo.deletedAt ? '' : replyTo.content.slice(0, 200),
      deleted: replyTo.deletedAt !== null,
    },
    reactions: deleted
      ? []
      : message.reactions.map(({ user, emoji }) => ({ userId: user.toString(), emoji })),
    readBy: message.readBy.map(({ user }) => user.toString()),
    deliveredTo: message.deliveredTo.map(({ user }) => user.toString()),
    createdAt: message.createdAt.toISOString(),
    editedAt: message.editedAt?.toISOString() ?? null,
    deletedAt: message.deletedAt?.toISOString() ?? null,
  };
}

/** Loads messages with their senders and quoted messages, newest first. */
export async function findMessageDtos(
  filter: QueryFilter<Message>,
  limit = 0,
): Promise<MessageDto[]> {
  const messages = await MessageModel.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .populate(populate)
    .lean<PopulatedMessage[]>();
  return messages.map(toMessageDto);
}
