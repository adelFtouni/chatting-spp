import type {
  ConversationDto,
  MarkEvent,
  MessageDto,
  Presence,
  ServerToClientEvents,
} from '@chat/shared';
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { currentUserId, keys, queryClient } from '../api/queries';
import { bindCallEvents } from '../calls/callManager';
import { conversationTitle, messageSummary } from '../lib/conversation';
import { flushOutbox, removeOutgoing, setDeliveredHandler } from '../stores/outbox';
import { usePreferences } from '../stores/preferences';
import { setTyping, showToast, useUi } from '../stores/ui';
import {
  addMessage,
  applyMark,
  asDeleted,
  deleteMessage,
  markMessages,
  putConversation,
  receiveMessage,
  setPresence,
  updateConversation,
  updateMessage,
  type MessageCache,
} from './cache';
import { notify, openSocket, socket } from './socket';

function editMessages(conversationId: string, change: (cache: MessageCache) => MessageCache) {
  const key = keys.messages(conversationId);
  // A response already on its way was read before this change and would undo it.
  if (queryClient.getQueryState(key)?.fetchStatus === 'fetching') {
    void queryClient.invalidateQueries({ queryKey: key });
  }
  queryClient.setQueryData<MessageCache>(key, (cache) => cache && change(cache));
}

function editConversations(change: (conversations: ConversationDto[]) => ConversationDto[]) {
  queryClient.setQueryData<ConversationDto[]>(keys.conversations, (list) => list && change(list));
}

const reloadConversations = () => queryClient.invalidateQueries({ queryKey: keys.conversations });

const findConversation = (id: string) =>
  queryClient.getQueryData<ConversationDto[]>(keys.conversations)?.find((item) => item.id === id);

/** True when the user is looking at the conversation right now. */
export function isWatching(conversationId: string): boolean {
  return (
    useUi.getState().activeConversationId === conversationId &&
    document.visibilityState === 'visible' &&
    document.hasFocus()
  );
}

function store(message: MessageDto): void {
  const { conversationId, sender } = message;
  // This event and the answer to `message:send` both bring the message; count it once.
  const known = queryClient
    .getQueryData<MessageCache>(keys.messages(conversationId))
    ?.pages.some((page) => page.messages.some(({ id }) => id === message.id));
  const alreadyLast = findConversation(conversationId)?.lastMessage?.id === message.id;
  editMessages(conversationId, (cache) => addMessage(cache, message));
  if (known || alreadyLast) return;
  if (!findConversation(conversationId)) {
    void reloadConversations();
    return;
  }
  const seen = sender.id === currentUserId() || isWatching(conversationId);
  editConversations((list) => receiveMessage(list, message, seen));
}

function showNotification(message: MessageDto, open: () => void): void {
  if (
    !usePreferences.getState().notifications ||
    !('Notification' in window) ||
    Notification.permission !== 'granted'
  ) {
    return;
  }
  const conversation = findConversation(message.conversationId);
  const isGroup = conversation?.type === 'group';
  const title = isGroup
    ? conversationTitle(conversation, currentUserId() ?? '')
    : message.sender.displayName;
  const summary = messageSummary(message);
  try {
    const notification = new Notification(title, {
      body: isGroup ? `${message.sender.displayName}: ${summary}` : summary,
      tag: message.conversationId,
      icon: message.sender.avatarUrl ?? undefined,
    });
    notification.onclick = () => {
      window.focus();
      open();
      notification.close();
    };
  } catch {
    // Chrome on Android only allows notifications from a service worker.
  }
}

/** Keeps the cached data in step with the server for as long as the component is mounted. */
export function useRealtime(): void {
  const navigate = useNavigate();

  useEffect(() => {
    const mark = (list: 'readBy' | 'deliveredTo', event: MarkEvent) => {
      const { conversationId, userId, upTo } = event;
      editMessages(conversationId, (cache) => markMessages(cache, list, event));
      editConversations((conversations) =>
        updateConversation(conversations, conversationId, (conversation) => {
          const { lastMessage } = conversation;
          // Reading on another device also clears the count here.
          const caughtUp =
            list === 'readBy' &&
            userId === currentUserId() &&
            (!lastMessage || lastMessage.createdAt <= upTo);
          return {
            ...conversation,
            lastMessage: lastMessage && applyMark(lastMessage, list, event),
            unreadCount: caughtUp ? 0 : conversation.unreadCount,
          };
        }),
      );
    };

    const editLast = (conversationId: string, messageId: string, change: Partial<MessageDto>) =>
      editConversations((list) =>
        updateConversation(list, conversationId, (conversation) =>
          conversation.lastMessage?.id === messageId
            ? { ...conversation, lastMessage: { ...conversation.lastMessage, ...change } }
            : conversation,
        ),
      );

    const handlers: Partial<ServerToClientEvents> = {
      // Fetch whatever happened while this device was not connected.
      ready: () => {
        useUi.setState({ connected: true });
        void reloadConversations();
        void queryClient.invalidateQueries({ queryKey: ['messages'] });
        flushOutbox();
      },
      'message:new': (message) => {
        const { conversationId, sender } = message;
        store(message);
        removeOutgoing(message.clientId);
        setTyping(conversationId, sender.id, false);
        if (sender.id === currentUserId()) return;
        notify('message:delivered', { conversationId, messageId: message.id });
        if (!isWatching(conversationId)) {
          showNotification(message, () => void navigate(`/c/${conversationId}`));
        }
      },
      'message:edit': (message) => {
        editMessages(message.conversationId, (cache) => updateMessage(cache, message.id, message));
        editLast(message.conversationId, message.id, message);
      },
      'message:delete': ({ conversationId, messageId, deletedAt }) => {
        editMessages(conversationId, (cache) => deleteMessage(cache, messageId, deletedAt));
        const last = findConversation(conversationId)?.lastMessage;
        if (last) editLast(conversationId, messageId, asDeleted(last, deletedAt));
      },
      'message:reaction': ({ conversationId, messageId, reactions }) => {
        editMessages(conversationId, (cache) => updateMessage(cache, messageId, { reactions }));
      },
      'message:read': (event) => mark('readBy', event),
      'message:delivered': (event) => mark('deliveredTo', event),
      'typing:start': ({ conversationId, userId }) => setTyping(conversationId, userId, true),
      'typing:stop': ({ conversationId, userId }) => setTyping(conversationId, userId, false),
      'presence:update': ({ userId, ...presence }: { userId: string } & Presence) => {
        editConversations((list) => setPresence(list, userId, presence));
      },
      'conversation:updated': (conversation) => {
        editConversations((list) => putConversation(list, conversation));
      },
      'conversation:removed': ({ conversationId }) => {
        const removed = findConversation(conversationId);
        editConversations((list) => list.filter(({ id }) => id !== conversationId));
        queryClient.removeQueries({ queryKey: keys.messages(conversationId) });
        if (useUi.getState().activeConversationId === conversationId) {
          if (removed) showToast(`You are no longer in ${removed.name ?? 'this group'}`);
          void navigate('/', { replace: true });
        }
      },
    };

    const onDisconnect = () => useUi.setState({ connected: false });
    const emitter = socket as unknown as {
      on(event: string, handler: unknown): void;
      off(event: string, handler: unknown): void;
    };
    for (const [event, handler] of Object.entries(handlers)) emitter.on(event, handler);
    socket.on('disconnect', onDisconnect);
    const unbindCalls = bindCallEvents();
    setDeliveredHandler(store);
    const close = openSocket();

    return () => {
      close();
      unbindCalls();
      socket.off('disconnect', onDisconnect);
      for (const [event, handler] of Object.entries(handlers)) emitter.off(event, handler);
    };
  }, [navigate]);
}
