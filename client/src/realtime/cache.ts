import type { ConversationDto, MarkEvent, MessageDto, MessagePage, Presence } from '@chat/shared';
import type { InfiniteData } from '@tanstack/react-query';

/** Pages of messages, newest first, as kept by TanStack Query. */
export type MessageCache = InfiniteData<MessagePage, string | null>;

function mapMessages(cache: MessageCache, change: (message: MessageDto) => MessageDto) {
  return {
    ...cache,
    pages: cache.pages.map((page) => ({ ...page, messages: page.messages.map(change) })),
  };
}

export function updateMessage(
  cache: MessageCache,
  messageId: string,
  change: Partial<MessageDto>,
): MessageCache {
  return mapMessages(cache, (message) =>
    message.id === messageId ? { ...message, ...change } : message,
  );
}

/** Adds a new message, or replaces it if it is already there. */
export function addMessage(cache: MessageCache, message: MessageDto): MessageCache {
  const exists = cache.pages.some((page) => page.messages.some(({ id }) => id === message.id));
  if (exists) return updateMessage(cache, message.id, message);
  const [first, ...rest] = cache.pages;
  if (!first) return cache;
  // Two messages can arrive in a different order than they were saved.
  const messages = [message, ...first.messages].sort((a, b) =>
    b.createdAt === a.createdAt ? b.id.localeCompare(a.id) : b.createdAt.localeCompare(a.createdAt),
  );
  return { ...cache, pages: [{ ...first, messages }, ...rest] };
}

/** Clears the content, also where the message is quoted. */
export function deleteMessage(
  cache: MessageCache,
  messageId: string,
  deletedAt: string,
): MessageCache {
  return mapMessages(cache, (message) => {
    if (message.id === messageId) return asDeleted(message, deletedAt);
    if (message.replyTo?.id !== messageId) return message;
    return { ...message, replyTo: { ...message.replyTo, content: '', deleted: true } };
  });
}

export function asDeleted(message: MessageDto, deletedAt: string): MessageDto {
  return { ...message, content: '', attachment: null, reactions: [], deletedAt };
}

/** Records that someone has read or received everything up to a moment. */
export function applyMark(
  message: MessageDto,
  list: 'readBy' | 'deliveredTo',
  { userId, upTo }: MarkEvent,
): MessageDto {
  const applies =
    message.createdAt <= upTo && message.sender.id !== userId && !message[list].includes(userId);
  return applies ? { ...message, [list]: [...message[list], userId] } : message;
}

export function markMessages(
  cache: MessageCache,
  list: 'readBy' | 'deliveredTo',
  event: MarkEvent,
): MessageCache {
  return mapMessages(cache, (message) => applyMark(message, list, event));
}

export function updateConversation(
  conversations: ConversationDto[],
  id: string,
  change: (conversation: ConversationDto) => ConversationDto,
): ConversationDto[] {
  return conversations.map((item) => (item.id === id ? change(item) : item));
}

const byActivity = (a: ConversationDto, b: ConversationDto) => b.activeAt.localeCompare(a.activeAt);

export function putConversation(
  conversations: ConversationDto[],
  conversation: ConversationDto,
): ConversationDto[] {
  return [conversation, ...conversations.filter(({ id }) => id !== conversation.id)].sort(
    byActivity,
  );
}

/** Moves the conversation to the top and counts the message unless the user has seen it. */
export function receiveMessage(
  conversations: ConversationDto[],
  message: MessageDto,
  seen: boolean,
): ConversationDto[] {
  return updateConversation(conversations, message.conversationId, (conversation) => ({
    ...conversation,
    lastMessage: message,
    activeAt: message.createdAt,
    unreadCount: seen ? conversation.unreadCount : conversation.unreadCount + 1,
  })).sort(byActivity);
}

export function setPresence(
  conversations: ConversationDto[],
  userId: string,
  presence: Presence,
): ConversationDto[] {
  return conversations.map((conversation) =>
    conversation.members.some((member) => member.id === userId)
      ? {
          ...conversation,
          members: conversation.members.map((member) =>
            member.id === userId ? { ...member, ...presence } : member,
          ),
        }
      : conversation,
  );
}

export type DeliveryStatus = 'sent' | 'delivered' | 'read';

/** In a group, a status applies once it is true for everyone else. */
export function deliveryStatus(message: MessageDto, memberIds: string[]): DeliveryStatus {
  const others = memberIds.filter((id) => id !== message.sender.id);
  if (others.length === 0) return 'sent';
  if (others.every((id) => message.readBy.includes(id))) return 'read';
  const received = (id: string) => message.deliveredTo.includes(id) || message.readBy.includes(id);
  return others.every(received) ? 'delivered' : 'sent';
}
