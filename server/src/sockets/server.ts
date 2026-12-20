import type { Server as HttpServer } from 'node:http';
import { SOCKET_UNAUTHORIZED } from '@chat/shared';
import { parse as parseCookies } from 'cookie';
import { Server } from 'socket.io';
import type { AppContext } from '../context';
import type { Services } from '../services';
import { AppError, EmailNotVerifiedError } from '../utils/AppError';
import { ACCESS_COOKIE } from '../utils/cookies';
import { registerCallHandlers } from './calls';
import { createBinder } from './handler';
import { registerMessageHandlers } from './messages';
import { rooms, type ChatServer } from './realtime';

const MAX_PAYLOAD_BYTES = 100 * 1024;

export function createSocketServer(
  httpServer: HttpServer,
  ctx: AppContext,
  services: Services,
): ChatServer {
  const { env, logger, realtime } = ctx;
  const { auth, sessions, conversations, messages, users, calls } = services;

  const io: ChatServer = new Server(httpServer, {
    cors: { origin: env.CLIENT_ORIGINS, credentials: true },
    maxHttpBufferSize: MAX_PAYLOAD_BYTES,
    serveClient: false,
    // Browsers do not apply CORS to WebSockets, so the origin is checked here as well.
    allowRequest: (req, callback) => {
      const { origin } = req.headers;
      callback(null, !origin || env.CLIENT_ORIGINS.includes(origin));
    },
  });
  realtime.attach(io);

  io.use((socket, next) => {
    const cookies = parseCookies(socket.request.headers.cookie ?? '');
    auth
      .authenticate(cookies[ACCESS_COOKIE])
      .then((state) => {
        if (!state.user.emailVerifiedAt) throw new EmailNotVerifiedError();
        socket.data.auth = state;
        next();
      })
      .catch((err: unknown) => {
        if (!(err instanceof AppError)) logger.error({ err }, 'Socket authentication failed');
        next(new Error(SOCKET_UNAUTHORIZED));
      });
  });

  io.on('connection', (socket) => {
    const { user, sessionId } = socket.data.auth;
    const userId = user._id;
    const log = logger.child({ socketId: socket.id, userId });

    // Handlers are attached before anything asynchronous, so no early event is lost.
    const bind = createBinder(socket, log);
    registerMessageHandlers(socket, bind, messages);
    registerCallHandlers(socket, bind, calls);

    /** Closes the socket when the session runs out, unless it was renewed in the meantime. */
    let expiryTimer: NodeJS.Timeout | undefined;
    const watchExpiry = async () => {
      const expiry = await sessions.expiry(sessionId, userId.toString());
      if (!socket.connected) return;
      if (!expiry) {
        socket.disconnect(true);
        return;
      }
      expiryTimer = setTimeout(() => {
        watchExpiry().catch((err: unknown) => {
          log.error({ err }, 'Could not check the session');
          socket.disconnect(true);
        });
      }, expiry.getTime() - Date.now());
    };

    socket.on('disconnect', () => {
      clearTimeout(expiryTimer);
      calls.socketClosed(socket.id);
      if (realtime.isOnline(userId)) return;
      users
        .announcePresence(userId, false)
        .catch((err: unknown) => log.error({ err }, 'Could not announce presence'));
    });

    const start = async () => {
      const wasOnline = realtime.isOnline(userId);
      // The personal room comes first: conversations created from now on will add this socket.
      await socket.join([rooms.user(userId), rooms.session(sessionId)]);
      await watchExpiry();
      const ids = await conversations.idsFor(userId);
      if (!socket.connected) return;
      await socket.join(ids.map(rooms.conversation));
      socket.emit('ready');
      await messages.markAllDelivered(userId);
      if (!wasOnline) await users.announcePresence(userId, true);
    };
    start().catch((err: unknown) => {
      log.error({ err }, 'Could not set up a socket');
      socket.disconnect(true);
    });
  });

  return io;
}
