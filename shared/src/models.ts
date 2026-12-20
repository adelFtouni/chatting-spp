/** JSON shapes sent by the server. All ids are strings and all dates are ISO 8601 strings. */

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string | null;
}

/** The signed-in user's own account. */
export interface AccountUser extends PublicUser {
  email: string;
  emailVerified: boolean;
  createdAt: string;
}

export interface UserSearchResult extends PublicUser {
  blockedByMe: boolean;
}

export interface SessionInfo {
  id: string;
  userAgent: string;
  ip: string;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}

export interface Presence {
  online: boolean;
  lastSeenAt: string | null;
}

export type ConversationMember = PublicUser & Presence;

export const CONVERSATION_TYPES = ['direct', 'group'] as const;
export type ConversationType = (typeof CONVERSATION_TYPES)[number];

export interface ConversationDto {
  id: string;
  type: ConversationType;
  /** Null for direct conversations, which are named after the other person. */
  name: string | null;
  members: ConversationMember[];
  adminIds: string[];
  lastMessage: MessageDto | null;
  unreadCount: number;
  /** When the last message was sent, or when the conversation was created. */
  activeAt: string;
}

export const MESSAGE_TYPES = ['text', 'image', 'file', 'voice'] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];

export interface AttachmentDto {
  url: string;
  name: string;
  mimeType: string;
  size: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  /** Bar heights from 0 to 100, for voice messages. */
  waveform: number[];
}

export interface ReplyPreview {
  id: string;
  senderId: string;
  senderName: string;
  type: MessageType;
  content: string;
  deleted: boolean;
}

export interface ReactionDto {
  userId: string;
  emoji: string;
}

export interface MessageDto {
  id: string;
  conversationId: string;
  /** Id chosen by the sender, used to match a sent message with its optimistic copy. */
  clientId: string;
  sender: PublicUser;
  type: MessageType;
  /** Empty when the message was deleted. */
  content: string;
  attachment: AttachmentDto | null;
  replyTo: ReplyPreview | null;
  reactions: ReactionDto[];
  readBy: string[];
  deliveredTo: string[];
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
}

export interface MessagePage {
  /** Newest first. */
  messages: MessageDto[];
  /** Pass as `cursor` to get older messages. Null at the start of the conversation. */
  nextCursor: string | null;
}

export const CALL_STATUSES = [
  'completed',
  'missed',
  'rejected',
  'busy',
  'cancelled',
  'failed',
] as const;
export type CallStatus = (typeof CALL_STATUSES)[number];

export interface CallDto {
  id: string;
  caller: PublicUser;
  callee: PublicUser;
  status: CallStatus;
  startedAt: string;
  durationSeconds: number;
}

export interface IceServer {
  urls: string[];
  username?: string;
  credential?: string;
}

export const REPORT_REASONS = ['spam', 'harassment', 'inappropriate', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
