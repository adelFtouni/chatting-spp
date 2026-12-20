import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';

/** Removes one-time tokens that are part of the path. */
export function redactUrl(url: string): string {
  return url.replace(/(\/(?:verify-email|reset-password)\/)[^/?]+/, '$1[redacted]');
}

/** Gives each request an id, returns it as `X-Request-Id`, and logs the outcome. */
export function requestLogger(logger: Logger) {
  return pinoHttp({
    logger,
    // A short list of fields instead of every header keeps personal data out of the logs.
    wrapSerializers: false,
    serializers: {
      req: (req: IncomingMessage) => ({
        id: req.id,
        method: req.method,
        url: redactUrl(('originalUrl' in req ? String(req.originalUrl) : req.url) ?? ''),
        ip: req.socket.remoteAddress,
      }),
      res: (res: ServerResponse) => ({ statusCode: res.statusCode }),
    },
    // Always generated here: a client-supplied id could forge or confuse log entries.
    genReqId: (_req, res) => {
      const id = randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    customLogLevel: (_req, res, err) => {
      if (err || res.statusCode >= 500) return 'error';
      return res.statusCode >= 400 ? 'warn' : 'info';
    },
    autoLogging: { ignore: (req) => req.url?.startsWith('/api/health') ?? false },
  });
}
