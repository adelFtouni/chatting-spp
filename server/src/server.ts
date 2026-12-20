import { createServer, type Server as HttpServer } from 'node:http';
import { createApp } from './app';
import type { AppContext } from './context';
import { createApiRouter } from './routes';
import { createServices } from './services';
import type { CallTiming } from './services/call.service';
import type { ChatServer } from './sockets/realtime';
import { createSocketServer } from './sockets/server';

/** Puts the HTTP API and Socket.IO together on one server that is not listening yet. */
export function createChatServer(
  ctx: AppContext,
  options: { callTiming?: CallTiming } = {},
): { httpServer: HttpServer; io: ChatServer } {
  const services = createServices(ctx, options);
  const apiRouter = createApiRouter(ctx, services);
  const httpServer = createServer(createApp({ env: ctx.env, logger: ctx.logger, apiRouter }));
  return { httpServer, io: createSocketServer(httpServer, ctx, services) };
}
