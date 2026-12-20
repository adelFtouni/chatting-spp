import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  AccountUser,
  AckResult,
  ApiErrorBody,
  ClientToServerEvents,
  ConversationDto,
  MessageDto,
  ServerToClientEvents,
} from '@chat/shared';
import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import { pino } from 'pino';
import { io as connectSocket, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';
import { connectDatabase, disconnectDatabase } from '../src/config/database';
import { parseEnv } from '../src/config/env';
import { UserModel } from '../src/models/User';
import { createChatServer } from '../src/server';
import type { CallTiming } from '../src/services/call.service';
import type { Email, Mailer } from '../src/services/mailer';
import { Realtime } from '../src/sockets/realtime';
import { LocalStorage } from '../src/storage/LocalStorage';
import type { StorageProvider } from '../src/storage/StorageProvider';
import { CLIENT_ORIGIN, validEnv } from './helpers';

const MONGO = process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017';
export const PASSWORD = 'Password123';
const passwordHash = bcrypt.hashSync(PASSWORD, 4);

class MemoryMailer implements Mailer {
  readonly sent: Email[] = [];

  send(email: Email): Promise<void> {
    this.sent.push(email);
    return Promise.resolve();
  }

  /** The token at the end of the link in the newest email of a kind. */
  lastToken(kind: 'verify-email' | 'reset-password'): string {
    for (const email of this.sent.toReversed()) {
      const token = new RegExp(`/${kind}/(\\S+)`).exec(email.text)?.[1];
      if (token) return token;
    }
    throw new Error(`No ${kind} email was sent`);
  }
}

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
export type ChatClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/** A browser: keeps cookies and sends the CSRF header. */
export class TestClient {
  readonly cookies = new Map<string, string>([['csrf_token', 'test-csrf']]);
  readonly sockets: ChatClientSocket[] = [];
  user!: AccountUser;

  constructor(private readonly url: string) {}

  get id(): string {
    return this.user.id;
  }

  cookieHeader(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  prepare(method: Method, path: string) {
    return request(this.url)
      [method](`/api${path}`)
      .set('Cookie', this.cookieHeader())
      .set('Origin', CLIENT_ORIGIN)
      .set('X-CSRF-Token', this.cookies.get('csrf_token') ?? '');
  }

  async send(method: Method, path: string, body?: object): Promise<request.Response> {
    const prepared = this.prepare(method, path);
    const res = await (body ? prepared.send(body) : prepared);
    this.storeCookies(res);
    return res;
  }

  private storeCookies(res: request.Response): void {
    const headers = (res.headers['set-cookie'] ?? []) as unknown as string[];
    for (const header of headers) {
      const match = /^([^=]+)=([^;]*)/.exec(header);
      if (!match?.[1]) continue;
      if (match[2]) this.cookies.set(match[1], match[2]);
      else this.cookies.delete(match[1]);
    }
  }

  async login(identifier: string, password = PASSWORD): Promise<request.Response> {
    const res = await this.send('post', '/auth/login', { identifier, password });
    if (res.status === 200) this.user = res.body as AccountUser;
    return res;
  }

  openSocket(): ChatClientSocket {
    const socket: ChatClientSocket = connectSocket(this.url, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      extraHeaders: { Cookie: this.cookieHeader(), Origin: CLIENT_ORIGIN },
    });
    this.sockets.push(socket);
    return socket;
  }

  /** Connects and waits until the server has joined all rooms. */
  async connect(): Promise<ChatClientSocket> {
    const socket = this.openSocket();
    await nextEvent(socket, 'ready');
    return socket;
  }
}

/** Resolves with the payload of the next matching event. Call it before causing the event. */
export function nextEvent<E extends keyof ServerToClientEvents>(
  socket: ChatClientSocket,
  event: E,
  matches: (payload: Parameters<ServerToClientEvents[E]>[0]) => boolean = () => true,
): Promise<Parameters<ServerToClientEvents[E]>[0]> {
  return new Promise((resolve, reject) => {
    const emitter = socket as unknown as {
      on(event: string, listener: (payload: never) => void): void;
      off(event: string, listener: (payload: never) => void): void;
    };
    const listener = (payload: Parameters<ServerToClientEvents[E]>[0]) => {
      if (!matches(payload)) return;
      clearTimeout(timer);
      emitter.off(event, listener);
      resolve(payload);
    };
    const timer = setTimeout(() => reject(new Error(`No ${event} event arrived`)), 3000);
    emitter.on(event, listener);
  });
}

/** Sends an event and returns the acknowledgement. */
export function emit<T = null>(
  socket: ChatClientSocket,
  event: keyof ClientToServerEvents,
  payload: unknown,
): Promise<AckResult<T>> {
  const emitter = socket as unknown as {
    timeout(ms: number): {
      emitWithAck(event: string, payload: unknown): Promise<AckResult<T>>;
    };
  };
  return emitter.timeout(3000).emitWithAck(event, payload);
}

export function unwrap<T>(result: AckResult<T>): T {
  if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`);
  return result.data;
}

export async function sendText(
  socket: ChatClientSocket,
  conversationId: string,
  content: string,
  extra: object = {},
): Promise<MessageDto> {
  const payload = { conversationId, clientId: randomUUID(), content, ...extra };
  return unwrap(await emit<MessageDto>(socket, 'message:send', payload));
}

export const errorOf = (res: request.Response) => (res.body as ApiErrorBody).error;

/** Gives every test a fresh server and empty collections in a database of its own. */
export function useTestServer(
  options: { callTiming?: CallTiming; storage?: StorageProvider } = {},
) {
  const state = { mailer: new MemoryMailer(), url: '' };
  let clients: TestClient[] = [];
  let close: () => Promise<void> = () => Promise.resolve();

  beforeAll(async () => {
    await connectDatabase(`${MONGO}/chat-test-${randomUUID()}`, pino({ level: 'silent' }));
  });

  beforeEach(async () => {
    await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
    const uploads = await mkdtemp(join(tmpdir(), 'chat-test-'));
    state.mailer = new MemoryMailer();
    const { httpServer, io } = createChatServer(
      {
        env: parseEnv(validEnv),
        logger: pino({ level: 'silent' }),
        mailer: state.mailer,
        storage: options.storage ?? new LocalStorage(uploads),
        realtime: new Realtime(),
      },
      options,
    );
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    state.url = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
    close = async () => {
      for (const client of clients) client.sockets.forEach((socket) => socket.disconnect());
      clients = [];
      await io.close();
      await rm(uploads, { recursive: true, force: true });
    };
  });

  afterEach(() => close());

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDatabase();
  });

  const guest = () => {
    const client = new TestClient(state.url);
    clients.push(client);
    return client;
  };

  return {
    state,
    guest,

    /** Creates a verified user directly in the database and logs in. */
    async user(username: string): Promise<TestClient> {
      await UserModel.create({
        username,
        email: `${username}@example.com`,
        displayName: username.toUpperCase(),
        passwordHash,
        emailVerifiedAt: new Date(),
      });
      const client = guest();
      await client.login(username);
      return client;
    },

    async direct(a: TestClient, b: TestClient): Promise<ConversationDto> {
      const res = await a.send('post', '/conversations/direct', { userId: b.id });
      return res.body as ConversationDto;
    },

    async group(owner: TestClient, ...members: TestClient[]): Promise<ConversationDto> {
      const body = { name: 'Team', memberIds: members.map((member) => member.id) };
      return (await owner.send('post', '/conversations/group', body)).body as ConversationDto;
    },
  };
}
