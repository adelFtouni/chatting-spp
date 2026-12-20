import type { z } from 'zod';
import type { ErrorCode } from './api';
import type { ConversationDto, MessageDto, Presence, PublicUser, ReactionDto } from './models';
import type {
  callAnswerSchema,
  callEndSchema,
  callIdSchema,
  callOfferSchema,
  iceCandidateSchema,
} from './schemas/calls';
import type {
  editMessageSchema,
  markSchema,
  messageIdSchema,
  reactSchema,
  sendMessageSchema,
  typingSchema,
} from './schemas/chat';

export type AckResult<T> =
  { ok: true; data: T } | { ok: false; error: { code: ErrorCode; message: string } };

export type Ack<T> = (result: AckResult<T>) => void;

export type IceCandidate = z.infer<typeof iceCandidateSchema>['candidate'];

export interface ClientToServerEvents {
  'message:send': (payload: z.input<typeof sendMessageSchema>, ack: Ack<MessageDto>) => void;
  'message:edit': (payload: z.input<typeof editMessageSchema>, ack: Ack<MessageDto>) => void;
  'message:delete': (payload: z.input<typeof messageIdSchema>, ack: Ack<null>) => void;
  'message:react': (payload: z.input<typeof reactSchema>, ack: Ack<null>) => void;
  'message:read': (payload: z.input<typeof markSchema>, ack?: Ack<null>) => void;
  'message:delivered': (payload: z.input<typeof markSchema>, ack?: Ack<null>) => void;
  'typing:start': (payload: z.input<typeof typingSchema>, ack?: Ack<null>) => void;
  'typing:stop': (payload: z.input<typeof typingSchema>, ack?: Ack<null>) => void;
  'call:offer': (payload: z.input<typeof callOfferSchema>, ack: Ack<null>) => void;
  'call:answer': (payload: z.input<typeof callAnswerSchema>, ack: Ack<null>) => void;
  'call:ice-candidate': (payload: z.input<typeof iceCandidateSchema>, ack?: Ack<null>) => void;
  'call:reject': (payload: z.input<typeof callIdSchema>, ack?: Ack<null>) => void;
  'call:end': (payload: z.input<typeof callEndSchema>, ack?: Ack<null>) => void;
  /** Reclaims an answered call after the signaling connection dropped and came back. */
  'call:resume': (payload: z.input<typeof callIdSchema>, ack: Ack<null>) => void;
}

/** Someone has read or received everything up to `upTo`. */
export interface MarkEvent {
  conversationId: string;
  userId: string;
  upTo: string;
}

export interface TypingEvent {
  conversationId: string;
  userId: string;
}

export type CallEndReason =
  'ended' | 'cancelled' | 'timeout' | 'unavailable' | 'answered-elsewhere' | 'failed';

export interface ServerToClientEvents {
  /** All rooms are joined. Anything that happened before this must be fetched over HTTP. */
  ready: () => void;
  'message:new': (message: MessageDto) => void;
  'message:edit': (message: MessageDto) => void;
  'message:delete': (event: {
    conversationId: string;
    messageId: string;
    deletedAt: string;
  }) => void;
  'message:reaction': (event: {
    conversationId: string;
    messageId: string;
    reactions: ReactionDto[];
  }) => void;
  'message:read': (event: MarkEvent) => void;
  'message:delivered': (event: MarkEvent) => void;
  'typing:start': (event: TypingEvent) => void;
  'typing:stop': (event: TypingEvent) => void;
  'presence:update': (event: { userId: string } & Presence) => void;
  'conversation:updated': (conversation: ConversationDto) => void;
  'conversation:removed': (event: { conversationId: string }) => void;
  'call:offer': (event: { callId: string; caller: PublicUser; sdp: string }) => void;
  'call:answer': (event: { callId: string; sdp: string }) => void;
  'call:ice-candidate': (event: { callId: string; candidate: IceCandidate }) => void;
  'call:reject': (event: { callId: string }) => void;
  'call:busy': (event: { callId: string }) => void;
  'call:end': (event: { callId: string; reason: CallEndReason }) => void;
}

/** `message` of the connection error when the access token is missing, expired or revoked. */
export const SOCKET_UNAUTHORIZED = 'unauthorized';
