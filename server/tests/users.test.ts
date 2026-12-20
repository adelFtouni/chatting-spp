import type { AccountUser, ConversationDto, UserSearchResult } from '@chat/shared';
import { describe, expect, it } from 'vitest';
import { ReportModel } from '../src/models/Report';
import { UserModel } from '../src/models/User';
import { PNG } from './fixtures';
import { emit, errorOf, nextEvent, PASSWORD, sendText, useTestServer } from './harness';

const server = useTestServer();

describe('profile', () => {
  it('updates only the fields that were sent', async () => {
    const alice = await server.user('alice');
    const res = await alice.send('patch', '/users/me', { bio: 'Hello', email: 'x@example.com' });
    expect(res.body).toMatchObject({
      bio: 'Hello',
      displayName: 'ALICE',
      email: 'alice@example.com',
    });
  });

  it('stores, serves, replaces and removes an avatar', async () => {
    const alice = await server.user('alice');
    const upload = () =>
      alice
        .prepare('post', '/users/me/avatar')
        .attach('file', PNG, { filename: 'me.png', contentType: 'image/png' });

    const first = (await upload()).body as AccountUser;
    expect(first.avatarUrl).toMatch(/^\/api\/users\//);
    const image = await alice.send('get', (first.avatarUrl ?? '').replace('/api', ''));
    expect(image.headers['content-type']).toBe('image/png');
    expect((image.body as Buffer).equals(PNG)).toBe(true);

    const second = (await upload()).body as AccountUser;
    expect(second.avatarUrl).not.toBe(first.avatarUrl);

    const removed = (await alice.send('delete', '/users/me/avatar')).body as AccountUser;
    expect(removed.avatarUrl).toBeNull();
    expect((await alice.send('get', `/users/${alice.id}/avatar`)).status).toBe(404);
  });

  it('refuses a script that claims to be an image', async () => {
    const alice = await server.user('alice');
    const res = await alice
      .prepare('post', '/users/me/avatar')
      .attach('file', Buffer.from('<svg onload="alert(1)"/>'), {
        filename: 'me.png',
        contentType: 'image/png',
      });
    expect(res.status).toBe(400);
  });

  it('refuses an avatar over the size limit', async () => {
    const alice = await server.user('alice');
    const large = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
    const res = await alice.prepare('post', '/users/me/avatar').attach('file', large, 'me.png');
    expect(res.status).toBe(413);
  });
});

describe('search', () => {
  const search = async (client: Awaited<ReturnType<typeof server.user>>, q: string) => {
    const res = await client.send('get', `/users/search?q=${encodeURIComponent(q)}`);
    return (res.body as UserSearchResult[]).map((user) => user.username);
  };

  it('finds verified people by part of their name, without their email', async () => {
    const alice = await server.user('alice');
    await server.user('bob');
    await server.user('bobby');
    await UserModel.updateOne({ username: 'bobby' }, { $set: { emailVerifiedAt: null } });
    expect(await search(alice, 'BO')).toEqual(['bob']);
    expect(await search(alice, 'alice')).toEqual([]);
    const res = await alice.send('get', '/users/search?q=bob');
    expect(JSON.stringify(res.body)).not.toContain('example.com');
  });

  it('treats special characters as plain text', async () => {
    const alice = await server.user('alice');
    await server.user('bob');
    expect(await search(alice, '.*')).toEqual([]);
    expect(await search(alice, '(')).toEqual([]);
  });

  it('hides a person who blocked you, and shows the ones you blocked', async () => {
    const alice = await server.user('alice');
    const bob = await server.user('bob');
    await alice.send('put', `/users/${bob.id}/block`);
    expect(await search(bob, 'alice')).toEqual([]);
    const res = await alice.send('get', '/users/search?q=bob');
    expect(res.body).toMatchObject([{ username: 'bob', blockedByMe: true }]);
  });
});

describe('blocking', () => {
  it('stops direct messages both ways until it is undone', async () => {
    const alice = await server.user('alice');
    const bob = await server.user('bob');
    const chat = await server.direct(alice, bob);
    const [aliceSocket, bobSocket] = await Promise.all([alice.connect(), bob.connect()]);
    const { message } = await Promise.resolve({
      message: await sendText(aliceSocket, chat.id, 'hi'),
    });

    const hidden = nextEvent(bobSocket, 'presence:update', (event) => !event.online);
    await alice.send('put', `/users/${bob.id}/block`);
    expect(await hidden).toMatchObject({ userId: alice.id, lastSeenAt: null });

    for (const socket of [aliceSocket, bobSocket]) {
      await expect(sendText(socket, chat.id, 'blocked')).rejects.toThrow('FORBIDDEN');
      const reaction = { messageId: message.id, emoji: '👍', active: true };
      expect(await emit(socket, 'message:react', reaction)).toMatchObject({ ok: false });
    }
    const seen = (await bob.send('get', `/conversations/${chat.id}`)).body as ConversationDto;
    expect(seen.members.find((member) => member.id === alice.id)).toMatchObject({
      online: false,
      lastSeenAt: null,
    });

    await alice.send('delete', `/users/${bob.id}/block`);
    await sendText(bobSocket, chat.id, 'back again');
  });

  it('prevents opening a chat or adding the person to a group', async () => {
    const alice = await server.user('alice');
    const bob = await server.user('bob');
    await alice.send('put', `/users/${bob.id}/block`);
    const direct = await bob.send('post', '/conversations/direct', { userId: alice.id });
    const group = await bob.send('post', '/conversations/group', {
      name: 'Trap',
      memberIds: [alice.id],
    });
    expect([direct.status, group.status]).toEqual([400, 400]);
  });

  it('lists blocked people and refuses to block yourself', async () => {
    const alice = await server.user('alice');
    const bob = await server.user('bob');
    expect((await alice.send('put', `/users/${alice.id}/block`)).status).toBe(400);
    await alice.send('put', `/users/${bob.id}/block`);
    expect((await alice.send('get', '/users/blocked')).body).toMatchObject([{ username: 'bob' }]);
  });
});

describe('reports', () => {
  it('saves a report about a message the reporter can see', async () => {
    const alice = await server.user('alice');
    const bob = await server.user('bob');
    const carol = await server.user('carol');
    const chat = await server.direct(alice, bob);
    const message = await sendText(await bob.connect(), chat.id, 'rude');
    const body = { reason: 'harassment', details: 'See message', messageId: message.id };

    expect((await alice.send('post', `/users/${bob.id}/report`, body)).status).toBe(204);
    expect((await carol.send('post', `/users/${bob.id}/report`, body)).status).toBe(404);
    const invalid = await alice.send('post', `/users/${bob.id}/report`, { reason: 'boring' });
    expect(invalid.status).toBe(400);
    expect(await ReportModel.countDocuments()).toBe(1);
  });
});

describe('delete account', () => {
  it('needs the password, removes personal data and keeps other chats readable', async () => {
    const alice = await server.user('alice');
    const bob = await server.user('bob');
    const chat = await server.direct(alice, bob);
    const group = await server.group(alice, bob);
    const socket = await alice.connect();
    await sendText(socket, chat.id, 'remember me');

    const wrong = await alice.send('delete', '/users/me', { password: 'Wrong1234' });
    expect(errorOf(wrong).code).toBe('INVALID_CREDENTIALS');

    const closed = new Promise((resolve) => socket.once('disconnect', resolve));
    expect((await alice.send('delete', '/users/me', { password: PASSWORD })).status).toBe(204);
    await closed;

    expect((await server.guest().login('alice')).status).toBe(401);
    const record = await UserModel.findById(alice.id).lean();
    expect(JSON.stringify(record)).not.toMatch(/alice/i);

    const chats = (await bob.send('get', '/conversations')).body as ConversationDto[];
    const direct = chats.find((item) => item.id === chat.id);
    expect(direct?.lastMessage).toMatchObject({
      content: 'remember me',
      sender: { displayName: 'Deleted account' },
    });
    // Bob was the only one left, so the group is now his to manage.
    expect(chats.find((item) => item.id === group.id)?.adminIds).toEqual([bob.id]);
    await expect(sendText(await bob.connect(), chat.id, 'hello?')).rejects.toThrow('FORBIDDEN');

    const again = await server.guest().send('post', '/auth/register', {
      username: 'alice',
      email: 'alice@example.com',
      displayName: 'New Alice',
      password: PASSWORD,
    });
    expect(again.status).toBe(201);
  });
});
