import {
  editMessageSchema,
  markSchema,
  messageIdSchema,
  reactSchema,
  sendMessageSchema,
  typingSchema,
} from '@chat/shared';
import type { MessageService } from '../services/message.service';
import type { Bind, ChatSocket } from './handler';
import { rooms } from './realtime';

export function registerMessageHandlers(
  socket: ChatSocket,
  bind: Bind,
  messages: MessageService,
): void {
  const userId = socket.data.auth.user._id;

  bind('message:send', sendMessageSchema, (input) => messages.send(userId, input));
  bind('message:edit', editMessageSchema, ({ messageId, content }) =>
    messages.edit(messageId, userId, content),
  );
  bind('message:delete', messageIdSchema, async ({ messageId }) => {
    await messages.remove(messageId, userId);
    return null;
  });
  bind('message:react', reactSchema, async ({ messageId, emoji, active }) => {
    await messages.react(messageId, userId, emoji, active);
    return null;
  });
  bind('message:read', markSchema, async ({ conversationId, messageId }) => {
    await messages.markUpTo('read', userId, conversationId, messageId);
    return null;
  });
  bind('message:delivered', markSchema, async ({ conversationId, messageId }) => {
    await messages.markUpTo('delivered', userId, conversationId, messageId);
    return null;
  });

  for (const event of ['typing:start', 'typing:stop'] as const) {
    bind(event, typingSchema, ({ conversationId }) => {
      // Being in the room means being a member, which avoids a query for every key press.
      const room = rooms.conversation(conversationId);
      if (socket.rooms.has(room)) {
        socket.to(room).emit(event, { conversationId, userId: userId.toString() });
      }
      return null;
    });
  }
}
