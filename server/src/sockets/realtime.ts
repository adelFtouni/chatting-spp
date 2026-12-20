import type { ClientToServerEvents, ServerToClientEvents } from '@chat/shared';
import type { Server } from 'socket.io';
import type { AuthState } from '../services/auth.service';

export interface SocketData {
  auth: AuthState;
}

export type ChatServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

type Id = string | { toString(): string };

export const rooms = {
  user: (id: Id) => `user:${id.toString()}`,
  conversation: (id: Id) => `conversation:${id.toString()}`,
  session: (id: Id) => `session:${id.toString()}`,
};

/** Lets services reach connected clients. Does nothing until a Socket.IO server is attached. */
export class Realtime {
  private io: ChatServer | undefined;

  attach(io: ChatServer): void {
    this.io = io;
  }

  toUser(userId: Id) {
    return this.io?.to(rooms.user(userId));
  }

  toConversation(conversationId: Id) {
    return this.io?.to(rooms.conversation(conversationId));
  }

  isOnline(userId: Id): boolean {
    return this.io?.sockets.adapter.rooms.has(rooms.user(userId)) ?? false;
  }

  joinConversation(userIds: Id[], conversationId: Id): void {
    // An empty list would address every socket on the server.
    if (userIds.length === 0) return;
    this.io?.in(userIds.map(rooms.user)).socketsJoin(rooms.conversation(conversationId));
  }

  leaveConversation(userId: Id, conversationId: Id): void {
    this.io?.in(rooms.user(userId)).socketsLeave(rooms.conversation(conversationId));
  }

  disconnectSession(sessionId: Id): void {
    this.io?.in(rooms.session(sessionId)).disconnectSockets(true);
  }
}
