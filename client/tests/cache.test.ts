import { describe, expect, it } from 'vitest';
import {
  addMessage,
  deleteMessage,
  deliveryStatus,
  markMessages,
  putConversation,
  receiveMessage,
  setPresence,
  type MessageCache,
} from '../src/realtime/cache';
import { BOB, conversation, ME, message } from './fixtures';

const cacheOf = (...messages: ReturnType<typeof message>[]): MessageCache => ({
  pages: [{ messages, nextCursor: null }],
  pageParams: [null],
});
const idsIn = (cache: MessageCache) => cache.pages.flatMap((p) => p.messages.map(({ id }) => id));

describe('message cache', () => {
  it('keeps messages in order when they arrive out of order, without duplicates', () => {
    const [first, second, third] = [message(), message(), message()];
    let cache = cacheOf(first);
    for (const item of [third, second, third]) cache = addMessage(cache, item);
    expect(idsIn(cache)).toEqual([third.id, second.id, first.id]);
  });

  it('clears a deleted message and the quotes of it', () => {
    const original = message({ content: 'secret' });
    const answer = message({
      replyTo: {
        id: original.id,
        senderId: BOB.id,
        senderName: 'Bob',
        type: 'text',
        content: 'secret',
        deleted: false,
      },
    });
    const cache = deleteMessage(cacheOf(answer, original), original.id, '2026-01-03T00:00:00Z');
    expect(JSON.stringify(cache)).not.toContain('secret');
  });

  it('marks messages up to the given moment, but never for their own sender', () => {
    const older = message({ sender: ME });
    const own = message({ sender: BOB });
    const newer = message({ sender: ME });
    const { conversationId } = older;
    const cache = markMessages(cacheOf(newer, own, older), 'readBy', {
      conversationId,
      userId: BOB.id,
      upTo: own.createdAt,
    });
    expect(cache.pages[0]?.messages.map(({ readBy }) => readBy)).toEqual([[], [], [BOB.id]]);
  });

  it('shows a status only once it is true for everyone else in the chat', () => {
    const members = [ME.id, 'x', 'y'];
    const sent = message({ sender: ME, deliveredTo: ['x'] });
    expect(deliveryStatus(sent, members)).toBe('sent');
    expect(deliveryStatus({ ...sent, readBy: ['y'] }, members)).toBe('delivered');
    expect(deliveryStatus({ ...sent, readBy: ['x', 'y'] }, members)).toBe('read');
  });
});

describe('conversation cache', () => {
  it('moves a chat to the top and counts only messages that were not seen', () => {
    const quiet = conversation({ id: 'quiet' });
    const busy = conversation({ activeAt: '2026-01-01T12:00:00.000Z' });
    const incoming = message({ conversationId: 'quiet' });

    const [top] = receiveMessage([busy, quiet], incoming, false);
    expect(top).toMatchObject({ id: 'quiet', unreadCount: 1, lastMessage: { id: incoming.id } });
    expect(receiveMessage([busy, quiet], incoming, true)[0]?.unreadCount).toBe(0);
  });

  it('replaces a chat that is already listed', () => {
    const list = putConversation([conversation({ name: 'Old' })], conversation({ name: 'New' }));
    expect(list.map(({ name }) => name)).toEqual(['New']);
  });

  it('updates presence in every chat with that person', () => {
    const list = [conversation(), conversation({ id: 'group', type: 'group' })];
    const updated = setPresence(list, BOB.id, { online: true, lastSeenAt: null });
    expect(updated.map(({ members }) => members.find(({ id }) => id === BOB.id)?.online)).toEqual([
      true,
      true,
    ]);
  });
});
