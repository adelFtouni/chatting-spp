import { randomUUID } from 'node:crypto';
import type { ConversationDto, MessageDto, MessagePage } from '@chat/shared';
import { describe, expect, it } from 'vitest';
import { MessageModel } from '../src/models/Message';
import { PNG, webm } from './fixtures';
import {
  emit,
  errorOf,
  nextEvent,
  sendText,
  unwrap,
  useTestServer,
  type ChatClientSocket,
  type TestClient,
} from './harness';

const server = useTestServer();

async function pair() {
  const alice = await server.user('alice');
  const bob = await server.user('bob');
  const chat = await server.direct(alice, bob);
  const [aliceSocket, bobSocket] = await Promise.all([alice.connect(), bob.connect()]);
  return { alice, bob, chat, aliceSocket, bobSocket };
}

const history = async (client: TestClient, id: string, query = '') =>
  (await client.send('get', `/conversations/${id}/messages${query}`)).body as MessagePage;

const refused = (socket: ChatClientSocket) =>
  new Promise<string>((resolve) => socket.once('connect_error', (err) => resolve(err.message)));

describe('socket connections', () => {
  it('are refused without a valid access token', async () => {
    const guest = server.guest();
    expect(await refused(guest.openSocket())).toBe('unauthorized');
    guest.cookies.set('access_token', 'forged');
    expect(await refused(guest.openSocket())).toBe('unauthorized');
  });

  it('are refused for unverified accounts', async () => {
    const guest = server.guest();
    await guest.send('post', '/auth/register', {
      username: 'newbie',
      email: 'newbie@example.com',
      displayName: 'Newbie',
      password: 'Password123',
    });
    expect(await refused(guest.openSocket())).toBe('unauthorized');
  });

  it('close as soon as the session ends', async () => {
    const alice = await server.user('alice');
    const socket = await alice.connect();
    const closed = new Promise((resolve) => socket.once('disconnect', resolve));
    await alice.send('post', '/auth/logout');
    await closed;
  });
});

describe('sending', () => {
  it('reaches the other person and is saved', async () => {
    const { bob, chat, aliceSocket, bobSocket } = await pair();
    const received = nextEvent(bobSocket, 'message:new');
    const sent = await sendText(aliceSocket, chat.id, '  hello  ');
    expect(await received).toEqual(sent);
    expect(sent.content).toBe('hello');
    expect((await history(bob, chat.id)).messages).toMatchObject([{ id: sent.id }]);
  });

  it('stores a retried message once', async () => {
    const { chat, aliceSocket } = await pair();
    const clientId = randomUUID();
    const first = await sendText(aliceSocket, chat.id, 'once', { clientId });
    const second = await sendText(aliceSocket, chat.id, 'once', { clientId });
    expect(second.id).toBe(first.id);
    expect(await MessageModel.countDocuments()).toBe(1);
  });

  it.each([
    ['an empty message', { content: '   ' }],
    ['a very long message', { content: 'x'.repeat(4001) }],
    ['an operator instead of an id', { conversationId: { $ne: null } }],
  ])('refuses %s', async (_name, change) => {
    const { chat, aliceSocket } = await pair();
    const payload = { conversationId: chat.id, clientId: randomUUID(), content: 'x', ...change };
    const result = await emit<MessageDto>(aliceSocket, 'message:send', payload);
    expect(result).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
  });

  it('survives payloads that are not objects', async () => {
    const { aliceSocket, chat } = await pair();
    for (const payload of [null, 'text', 5]) {
      expect(await emit(aliceSocket, 'message:send', payload)).toMatchObject({ ok: false });
    }
    await sendText(aliceSocket, chat.id, 'still working');
  });

  it('quotes the message being answered, from the same conversation only', async () => {
    const { alice, chat, aliceSocket, bobSocket } = await pair();
    const carol = await server.user('carol');
    const other = await server.direct(alice, carol);
    const question = await sendText(aliceSocket, chat.id, 'Lunch?');
    const answer = await sendText(bobSocket, chat.id, 'Yes', { replyTo: question.id });
    expect(answer.replyTo).toMatchObject({ content: 'Lunch?', senderName: 'ALICE' });
    await expect(sendText(aliceSocket, other.id, 'leak', { replyTo: question.id })).rejects.toThrow(
      'BAD_REQUEST',
    );
  });

  it('slows down a client that floods the server', async () => {
    const { chat, aliceSocket } = await pair();
    const events = Array.from({ length: 100 }, () =>
      emit(aliceSocket, 'typing:start', { conversationId: chat.id }),
    );
    const results = await Promise.all(events);
    const limited = results.filter((result) => !result.ok && result.error.code === 'RATE_LIMITED');
    expect(limited.length).toBeGreaterThan(20);
  });
});

describe('history', () => {
  it('pages through every message once, even when times are equal', async () => {
    const { alice, chat } = await pair();
    const createdAt = new Date();
    await MessageModel.insertMany(
      Array.from({ length: 25 }, (_, i) => ({
        conversationId: chat.id,
        sender: alice.id,
        clientId: randomUUID(),
        type: 'text',
        content: String(i),
        createdAt,
      })),
    );
    const seen: string[] = [];
    let cursor: string | null = '';
    while (cursor !== null) {
      const query: string = `?limit=10${cursor && `&cursor=${cursor}`}`;
      const page = await history(alice, chat.id, query);
      seen.push(...page.messages.map((message) => message.content));
      cursor = page.nextCursor;
    }
    expect(seen).toHaveLength(25);
    expect(new Set(seen).size).toBe(25);
  });

  it('refuses a malformed cursor', async () => {
    const { alice, chat } = await pair();
    const res = await alice.send('get', `/conversations/${chat.id}/messages?cursor=nope`);
    expect(res.status).toBe(400);
  });
});

describe('editing and deleting', () => {
  it('updates a message for everyone', async () => {
    const { chat, aliceSocket, bobSocket } = await pair();
    const { id } = await sendText(aliceSocket, chat.id, 'helo');
    const edited = nextEvent(bobSocket, 'message:edit');
    unwrap(
      await emit<MessageDto>(aliceSocket, 'message:edit', { messageId: id, content: 'hello' }),
    );
    expect(await edited).toMatchObject({ id, content: 'hello' });
    expect((await edited).editedAt).not.toBeNull();
  });

  it('hides deleted content everywhere but keeps the record', async () => {
    const { bob, chat, aliceSocket, bobSocket } = await pair();
    const { id } = await sendText(aliceSocket, chat.id, 'oops');
    await sendText(bobSocket, chat.id, 'what?', { replyTo: id });
    const deleted = nextEvent(bobSocket, 'message:delete');
    unwrap(await emit(aliceSocket, 'message:delete', { messageId: id }));
    expect(await deleted).toMatchObject({ messageId: id });

    const page = await history(bob, chat.id);
    expect(JSON.stringify(page)).not.toContain('oops');
    expect(page.messages[0]?.replyTo).toMatchObject({ deleted: true, content: '' });
    expect(await MessageModel.countDocuments()).toBe(2);
    const edit = { messageId: id, content: 'undo' };
    expect(await emit(aliceSocket, 'message:edit', edit)).toMatchObject({ ok: false });
  });

  it("protects other people's messages, except from group admins", async () => {
    const alice = await server.user('alice');
    const bob = await server.user('bob');
    const group = await server.group(alice, bob);
    const [aliceSocket, bobSocket] = await Promise.all([alice.connect(), bob.connect()]);
    const fromAlice = await sendText(aliceSocket, group.id, 'mine');
    const fromBob = await sendText(bobSocket, group.id, 'his');

    const edit = { messageId: fromAlice.id, content: 'changed' };
    for (const [event, payload] of [
      ['message:edit', edit],
      ['message:delete', { messageId: fromAlice.id }],
    ] as const) {
      const result = await emit(bobSocket, event, payload);
      expect(result).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
    }
    unwrap(await emit(aliceSocket, 'message:delete', { messageId: fromBob.id }));
  });
});

describe('reactions', () => {
  it('adds each reaction once and removes it again', async () => {
    const { chat, bob, aliceSocket, bobSocket } = await pair();
    const { id } = await sendText(aliceSocket, chat.id, 'news');
    const react = (active: boolean) =>
      emit(bobSocket, 'message:react', { messageId: id, emoji: '👩🏽‍🚀', active });

    await react(true);
    const twice = nextEvent(aliceSocket, 'message:reaction');
    unwrap(await react(true));
    expect((await twice).reactions).toEqual([{ userId: bob.id, emoji: '👩🏽‍🚀' }]);
    const removed = nextEvent(aliceSocket, 'message:reaction', (e) => e.reactions.length === 0);
    unwrap(await react(false));
    await removed;
  });

  it.each(['<b>', 'lol', '👍👍', ''])('refuses %j as an emoji', async (emoji) => {
    const { chat, aliceSocket } = await pair();
    const { id } = await sendText(aliceSocket, chat.id, 'x');
    const result = await emit(aliceSocket, 'message:react', { messageId: id, emoji, active: true });
    expect(result.ok).toBe(false);
  });
});

describe('receipts, typing and presence', () => {
  it('goes from sent to delivered to read, and clears the unread count', async () => {
    const alice = await server.user('alice');
    const bob = await server.user('bob');
    const chat = await server.direct(alice, bob);
    const aliceSocket = await alice.connect();
    await sendText(aliceSocket, chat.id, 'one');
    const last = await sendText(aliceSocket, chat.id, 'two');
    expect(last).toMatchObject({ deliveredTo: [], readBy: [] });

    // Coming online counts as delivery.
    const delivered = nextEvent(aliceSocket, 'message:delivered');
    const bobSocket = await bob.connect();
    expect(await delivered).toMatchObject({ conversationId: chat.id, userId: bob.id });

    const unread = async () =>
      ((await bob.send('get', '/conversations')).body as ConversationDto[])[0]?.unreadCount;
    expect(await unread()).toBe(2);

    const read = nextEvent(aliceSocket, 'message:read');
    const mark = { conversationId: chat.id, messageId: last.id };
    unwrap(await emit(bobSocket, 'message:read', mark));
    expect(await read).toMatchObject({ userId: bob.id, upTo: last.createdAt });
    expect(await unread()).toBe(0);
    for (const message of (await history(alice, chat.id)).messages) {
      expect(message).toMatchObject({ deliveredTo: [bob.id], readBy: [bob.id] });
    }
  });

  it('shows typing to the other person but not to outsiders', async () => {
    const { alice, chat, aliceSocket, bobSocket } = await pair();
    const eve = await server.user('eve');
    const eveSocket = await eve.connect();
    const typing = nextEvent(bobSocket, 'typing:start');
    await emit(aliceSocket, 'typing:start', { conversationId: chat.id });
    expect(await typing).toEqual({ conversationId: chat.id, userId: alice.id });

    let leaked = false;
    bobSocket.on('typing:start', () => (leaked = true));
    await emit(eveSocket, 'typing:start', { conversationId: chat.id });
    await sendText(aliceSocket, chat.id, 'flush');
    expect(leaked).toBe(false);
  });

  it('stays online until the last device disconnects', async () => {
    const { alice, bob, chat, aliceSocket, bobSocket } = await pair();
    const secondDevice = await alice.connect();
    const seen: boolean[] = [];
    bobSocket.on('presence:update', (event) => seen.push(event.online));

    aliceSocket.disconnect();
    await sendText(secondDevice, chat.id, 'still here');
    // The announcement that Alice came online may still arrive here.
    expect(seen).not.toContain(false);
    const offline = nextEvent(bobSocket, 'presence:update');
    secondDevice.disconnect();
    expect(await offline).toMatchObject({ userId: alice.id, online: false });

    const [view] = (await bob.send('get', '/conversations')).body as ConversationDto[];
    const member = view?.members.find(({ id }) => id === alice.id);
    expect(member?.online).toBe(false);
    expect(member?.lastSeenAt).not.toBeNull();
  });
});

describe('attachments', () => {
  const upload = (
    client: TestClient,
    chatId: string,
    file: Buffer,
    filename: string,
    fields: Record<string, string> = {},
  ) =>
    client
      .prepare('post', `/conversations/${chatId}/attachments`)
      .field({ clientId: randomUUID(), kind: 'attachment', ...fields })
      .attach('file', file, filename);

  it('sends an image that only members can open', async () => {
    const { alice, bob, chat, bobSocket } = await pair();
    const eve = await server.user('eve');
    const received = nextEvent(bobSocket, 'message:new');
    const res = await upload(alice, chat.id, PNG, 'photo.png', { content: 'look' });
    expect(res.status).toBe(201);
    const message = await received;
    expect(message).toMatchObject({
      type: 'image',
      content: 'look',
      attachment: { name: 'photo.png', mimeType: 'image/png', width: 1, height: 1 },
    });

    const path = (message.attachment?.url ?? '').replace('/api', '');
    const opened = await bob.send('get', path);
    expect((opened.body as Buffer).equals(PNG)).toBe(true);
    expect(opened.headers['content-security-policy']).toContain('sandbox');
    expect((await eve.send('get', path)).status).toBe(404);
  });

  it('decides the type from the content and always downloads documents', async () => {
    const { alice, chat } = await pair();
    const pdf = Buffer.from('%PDF-1.4\n%%EOF');
    const res = await upload(alice, chat.id, pdf, '../../évil.html');
    const { attachment } = res.body as MessageDto;
    expect(attachment).toMatchObject({ name: 'évil.html.pdf', mimeType: 'application/pdf' });
    const opened = await alice.send('get', (attachment?.url ?? '').replace('/api', ''));
    expect(opened.headers['content-disposition']).toMatch(/^attachment/);
  });

  it.each([
    ['a program', Buffer.from('MZ\x90\x00\x03'), 'setup.exe'],
    ['a web page', Buffer.from('<script>alert(1)</script>'), 'page.html'],
    ['binary data named .txt', Buffer.from([1, 0, 2, 0]), 'notes.txt'],
    ['an empty file', Buffer.alloc(0), 'empty.txt'],
  ])('refuses %s', async (_name, file, filename) => {
    const { alice, chat } = await pair();
    expect((await upload(alice, chat.id, file, filename)).status).toBe(400);
  });

  it('refuses files over the limit', async () => {
    const { alice, chat } = await pair();
    const res = await upload(alice, chat.id, Buffer.alloc(10 * 1024 * 1024 + 1), 'big.txt');
    expect(res.status).toBe(413);
    expect(errorOf(res).code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('deletes the file together with the message', async () => {
    const { alice, chat, aliceSocket } = await pair();
    const { id } = (await upload(alice, chat.id, PNG, 'a.png')).body as MessageDto;
    unwrap(await emit(aliceSocket, 'message:delete', { messageId: id }));
    expect((await alice.send('get', `/messages/${id}/attachment`)).status).toBe(404);
  });

  it('sends a voice message and measures its real length', async () => {
    const { alice, bob, chat } = await pair();
    const fields = { kind: 'voice', durationMs: '99000', waveform: '0,50,100' };
    const recording = webm(4000);
    const res = await upload(alice, chat.id, recording, 'voice.webm', fields);
    expect(res.status).toBe(201);
    const message = res.body as MessageDto;
    expect(message.type).toBe('voice');
    expect(message.attachment).toMatchObject({
      mimeType: 'audio/webm',
      waveform: [0, 50, 100],
    });
    expect(message.attachment?.durationMs).toBeGreaterThanOrEqual(3000);
    expect(message.attachment?.durationMs).toBeLessThanOrEqual(4100);

    const part = await bob
      .prepare('get', `/messages/${message.id}/attachment`)
      .set('Range', 'bytes=10-19');
    expect(part.status).toBe(206);
    expect(part.headers['content-range']).toBe(`bytes 10-19/${recording.length}`);
    expect((part.body as Buffer).equals(recording.subarray(10, 20))).toBe(true);
  });

  it('refuses voice messages that are too long or not audio', async () => {
    const { alice, chat } = await pair();
    const fields = { kind: 'voice', durationMs: '1000' };
    const long = await upload(alice, chat.id, webm(310_000), 'voice.webm', fields);
    expect(errorOf(long).message).toContain('too long');
    expect((await upload(alice, chat.id, PNG, 'voice.webm', fields)).status).toBe(400);
  });
});
