import type { ConversationDto, ConversationMember, MessageDto, MessageType } from '@chat/shared';

/** The other person in a direct conversation. */
export function otherMember(
  conversation: ConversationDto,
  myId: string,
): ConversationMember | undefined {
  if (conversation.type !== 'direct') return undefined;
  return conversation.members.find((member) => member.id !== myId);
}

export function conversationTitle(conversation: ConversationDto, myId: string): string {
  return conversation.name ?? otherMember(conversation, myId)?.displayName ?? 'Conversation';
}

const TYPE_LABELS: Record<MessageType, string> = {
  text: '',
  image: 'Photo',
  file: 'File',
  voice: 'Voice message',
};

/** One line that describes a message in lists, quotes and notifications. */
export function messageSummary(
  message: Pick<MessageDto, 'type' | 'content'> & { deleted?: boolean; deletedAt?: string | null },
): string {
  if (message.deleted || message.deletedAt) return 'Message deleted';
  return message.content || TYPE_LABELS[message.type];
}
