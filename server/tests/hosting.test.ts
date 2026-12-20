/** The parts used on hosts without a permanent disk or outgoing SMTP. */
import { randomBytes, randomUUID } from 'node:crypto';
import { buffer } from 'node:stream/consumers';
import type { MessageDto } from '@chat/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseEnv } from '../src/config/env';
import { createMailer, parseSender } from '../src/services/mailer';
import { DatabaseStorage } from '../src/storage/DatabaseStorage';
import { PNG } from './fixtures';
import { useTestServer } from './harness';
import { validEnv } from './helpers';

describe('files in the database', () => {
  const storage = new DatabaseStorage();
  const server = useTestServer({ storage });

  it('stores, reads ranges of, and deletes a file', async () => {
    const key = `attachments/${randomUUID()}`;
    const data = randomBytes(600_000);
    await storage.put(key, data);
    expect(await storage.size(key)).toBe(data.length);
    expect((await buffer(storage.read(key))).equals(data)).toBe(true);

    // GridFS splits files into pieces of 255 KB. This range covers the border between two.
    const part = await buffer(storage.read(key, { start: 261_000, end: 262_000 }));
    expect(part.equals(data.subarray(261_000, 262_001))).toBe(true);

    await storage.delete(key);
    expect(await storage.size(key)).toBeNull();
    await expect(storage.delete(key)).resolves.toBeUndefined();
  });

  it('serves an uploaded attachment', async () => {
    const alice = await server.user('alice');
    const chat = await server.direct(alice, await server.user('bob'));
    const res = await alice
      .prepare('post', `/conversations/${chat.id}/attachments`)
      .field({ clientId: randomUUID(), kind: 'attachment' })
      .attach('file', PNG, 'photo.png');
    expect(res.status).toBe(201);
    const opened = await alice.send('get', `/messages/${(res.body as MessageDto).id}/attachment`);
    expect((opened.body as Buffer).equals(PNG)).toBe(true);
  });
});

describe('email through Brevo', () => {
  const mailer = createMailer(parseEnv({ ...validEnv, SMTP_URL: '', BREVO_API_KEY: 'test-key' }));
  const email = { to: 'bob@example.com', subject: 'Hi', text: 'Hello', html: '<p>Hello</p>' };
  afterEach(() => vi.unstubAllGlobals());

  it('sends the message and the key', async () => {
    const fetchMock = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response('{}', { status: 201 })),
    );
    vi.stubGlobal('fetch', fetchMock);
    await mailer.send(email);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(new Headers(init?.headers).get('api-key')).toBe('test-key');
    expect(JSON.parse(init?.body as string)).toEqual({
      sender: { name: 'Chat', email: 'no-reply@example.com' },
      to: [{ email: 'bob@example.com' }],
      subject: 'Hi',
      textContent: 'Hello',
      htmlContent: '<p>Hello</p>',
    });
  });

  it('reports a refusal', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('bad sender', { status: 400 })));
    await expect(mailer.send(email)).rejects.toThrow('400): bad sender');
  });

  it('accepts a sender with or without a name', () => {
    expect(parseSender('"My Chat" <a@b.example>')).toEqual({
      name: 'My Chat',
      email: 'a@b.example',
    });
    expect(parseSender('a@b.example')).toEqual({ name: 'Chat', email: 'a@b.example' });
  });
});
