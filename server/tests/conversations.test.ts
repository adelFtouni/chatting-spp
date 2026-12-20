import type { ConversationDto } from '@chat/shared';
import { describe, expect, it } from 'vitest';
import { ConversationModel } from '../src/models/Conversation';
import { MessageModel } from '../src/models/Message';
import { errorOf, nextEvent, sendText, useTestServer, type TestClient } from './harness';

const server = useTestServer();

const list = async (client: TestClient) =>
  (await client.send('get', '/conversations')).body as ConversationDto[];

describe('access', () => {
  it('needs a login and a verified email', async () => {
    expect((await server.guest().send('get', '/conversations')).status).toBe(401);
  });

  it('hides conversations from people who are not in them', async () => {
    const [alice, bob, eve] = [
      await server.user('alice'),
      await server.user('bob'),
      await server.user('eve'),
    ];
    const chat = await server.direct(alice, bob);
    for (const path of [`/conversations/${chat.id}`, `/conversations/${chat.id}/messages`]) {
      expect((await eve.send('get', path)).status).toBe(404);
    }
    await expect(sendText(await eve.connect(), chat.id, 'hi')).rejects.toThrow('NOT_FOUND');
  });
});

describe('direct conversations', () => {
  it('are shared by two people, even when both open one at once', async () => {
    const alice = await server.user('alice');
    const bob = await server.user('bob');
    const [a, b] = await Promise.all([server.direct(alice, bob), server.direct(bob, alice)]);
    expect(a.id).toBe(b.id);
    expect(await ConversationModel.countDocuments()).toBe(1);
  });

  it('appear for the other person after the first message', async () => {
    const alice = await server.user('alice');
    const bob = await server.user('bob');
    const chat = await server.direct(alice, bob);
    expect(await list(alice)).toHaveLength(1);
    expect(await list(bob)).toHaveLength(0);
    await sendText(await alice.connect(), chat.id, 'hi');
    expect(await list(bob)).toMatchObject([{ unreadCount: 1, lastMessage: { content: 'hi' } }]);
  });

  it('cannot be opened with yourself', async () => {
    const alice = await server.user('alice');
    const res = await alice.send('post', '/conversations/direct', { userId: alice.id });
    expect(res.status).toBe(400);
  });
});

describe('groups', () => {
  it('tell online members when they are added, and deliver messages at once', async () => {
    const alice = await server.user('alice');
    const bob = await server.user('bob');
    const [aliceSocket, bobSocket] = await Promise.all([alice.connect(), bob.connect()]);
    const added = nextEvent(bobSocket, 'conversation:updated');
    const group = await server.group(alice, bob);
    expect(await added).toMatchObject({ id: group.id, name: 'Team', adminIds: [alice.id] });

    const received = nextEvent(bobSocket, 'message:new');
    await sendText(aliceSocket, group.id, 'welcome');
    expect((await received).content).toBe('welcome');
  });

  it('let only admins manage them', async () => {
    const alice = await server.user('alice');
    const bob = await server.user('bob');
    const carol = await server.user('carol');
    const group = await server.group(alice, bob);
    const path = `/conversations/${group.id}`;

    const attempts = await Promise.all([
      bob.send('patch', path, { name: 'Mine' }),
      bob.send('post', `${path}/members`, { userIds: [carol.id] }),
      bob.send('delete', `${path}/members/${alice.id}`),
      bob.send('put', `${path}/admins/${bob.id}`),
    ]);
    expect(attempts.map((res) => res.status)).toEqual([403, 403, 403, 403]);

    expect((await alice.send('put', `${path}/admins/${bob.id}`)).status).toBe(204);
    expect((await bob.send('patch', path, { name: 'Ours' })).status).toBe(204);
    expect((await bob.send('post', `${path}/members`, { userIds: [carol.id] })).status).toBe(204);
    const [seen] = await list(carol);
    expect(seen).toMatchObject({ name: 'Ours', unreadCount: 0 });
    expect(seen?.members).toHaveLength(3);
  });

  it('cut off removed members at once', async () => {
    const alice = await server.user('alice');
    const bob = await server.user('bob');
    const group = await server.group(alice, bob);
    const [aliceSocket, bobSocket] = await Promise.all([alice.connect(), bob.connect()]);

    const removed = nextEvent(bobSocket, 'conversation:removed');
    await alice.send('delete', `/conversations/${group.id}/members/${bob.id}`);
    expect(await removed).toEqual({ conversationId: group.id });

    let leaked = false;
    bobSocket.on('message:new', () => (leaked = true));
    await sendText(aliceSocket, group.id, 'secret');
    await expect(sendText(bobSocket, group.id, 'still here')).rejects.toThrow('NOT_FOUND');
    expect(leaked).toBe(false);
  });

  it('always keep an admin', async () => {
    const alice = await server.user('alice');
    const bob = await server.user('bob');
    const group = await server.group(alice, bob);
    const demote = await alice.send('delete', `/conversations/${group.id}/admins/${alice.id}`);
    expect(errorOf(demote).message).toContain('at least one admin');
    await alice.send('post', `/conversations/${group.id}/leave`);
    expect((await list(bob))[0]?.adminIds).toEqual([bob.id]);
  });

  it('are deleted with their messages when the last person leaves', async () => {
    const alice = await server.user('alice');
    const bob = await server.user('bob');
    const group = await server.group(alice, bob);
    await sendText(await alice.connect(), group.id, 'bye');
    await alice.send('post', `/conversations/${group.id}/leave`);
    await bob.send('post', `/conversations/${group.id}/leave`);
    expect(await ConversationModel.countDocuments()).toBe(0);
    expect(await MessageModel.countDocuments()).toBe(0);
  });
});
