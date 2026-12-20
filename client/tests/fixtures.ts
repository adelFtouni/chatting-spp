import type {
  AccountUser,
  ConversationDto,
  ConversationMember,
  ErrorCode,
  MessageDto,
} from '@chat/shared';

export const ME: AccountUser = {
  id: 'a'.repeat(24),
  username: 'alice',
  displayName: 'Alice',
  bio: '',
  avatarUrl: null,
  email: 'alice@example.com',
  emailVerified: true,
  createdAt: '2026-01-01T10:00:00.000Z',
};

export const BOB: ConversationMember = {
  id: 'b'.repeat(24),
  username: 'bob',
  displayName: 'Bob',
  bio: '',
  avatarUrl: null,
  online: false,
  lastSeenAt: null,
};

let next = 1;

/** A message from Bob. Each one is a minute newer than the last. */
export function message(change: Partial<MessageDto> = {}): MessageDto {
  const n = next;
  next += 1;
  return {
    id: n.toString(16).padStart(24, '0'),
    conversationId: 'c'.repeat(24),
    clientId: `client-${n}`,
    sender: BOB,
    type: 'text',
    content: `Message ${n}`,
    attachment: null,
    replyTo: null,
    reactions: [],
    readBy: [],
    deliveredTo: [],
    createdAt: new Date(Date.UTC(2026, 0, 2, 10, n)).toISOString(),
    editedAt: null,
    deletedAt: null,
    ...change,
  };
}

export function conversation(change: Partial<ConversationDto> = {}): ConversationDto {
  return {
    id: 'c'.repeat(24),
    type: 'direct',
    name: null,
    members: [{ ...ME, online: true, lastSeenAt: null }, BOB],
    adminIds: [],
    lastMessage: null,
    unreadCount: 0,
    activeAt: '2026-01-01T10:00:00.000Z',
    ...change,
  };
}

export const json = (body: unknown, status = 200) => Response.json(body, { status });

export const failure = (
  status: number,
  code: ErrorCode,
  text = 'Failed',
  details?: { path: string; message: string }[],
) => json({ error: { code, message: text, details } }, status);
