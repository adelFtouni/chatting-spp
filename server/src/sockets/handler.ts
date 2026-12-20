import type { Ack, ClientToServerEvents, ServerToClientEvents } from '@chat/shared';
import type { Logger } from 'pino';
import type { Socket } from 'socket.io';
import type { z } from 'zod';
import { AppError, BadRequestError, RateLimitedError } from '../utils/AppError';
import type { SocketData } from './realtime';

export type ChatSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

/** Allows bursts of 60 events, then 20 per second. */
const BUCKET_SIZE = 60;
const REFILL_PER_SECOND = 20;

function createBucket() {
  let tokens = BUCKET_SIZE;
  let updatedAt = Date.now();
  return {
    take(): boolean {
      const now = Date.now();
      tokens = Math.min(BUCKET_SIZE, tokens + ((now - updatedAt) / 1000) * REFILL_PER_SECOND);
      updatedAt = now;
      if (tokens < 1) return false;
      tokens -= 1;
      return true;
    },
  };
}

/** The payload comes from outside, so it stays unknown until a schema accepts it. */
interface UntypedEmitter {
  on(event: string, listener: (payload: unknown, ack?: unknown) => void): void;
}

type EventName = keyof ClientToServerEvents;
type AckData<E extends EventName> =
  NonNullable<Parameters<ClientToServerEvents[E]>[1]> extends Ack<infer T> ? T : never;

export type Bind = <E extends EventName, S extends z.ZodType>(
  event: E,
  schema: S,
  handler: (input: z.output<S>) => Promise<AckData<E>> | AckData<E>,
) => void;

/**
 * Listens for an event the way routes handle requests: limit the rate, validate the payload, run
 * the handler, and answer with a result or a safe error message.
 */
export function createBinder(socket: ChatSocket, logger: Logger): Bind {
  const bucket = createBucket();

  return (event, schema, handler) => {
    const listener = async (payload: unknown, ack?: unknown) => {
      const reply = typeof ack === 'function' ? (ack as Ack<unknown>) : () => undefined;
      try {
        if (!bucket.take()) throw new RateLimitedError('You are doing that too quickly');
        const parsed = schema.safeParse(payload);
        if (!parsed.success) {
          throw new BadRequestError(parsed.error.issues[0]?.message ?? 'Invalid request');
        }
        reply({ ok: true, data: await handler(parsed.data) });
      } catch (err) {
        if (err instanceof AppError) {
          reply({ ok: false, error: { code: err.code, message: err.message } });
          return;
        }
        logger.error({ err, event }, 'Socket event failed');
        reply({ ok: false, error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } });
      }
    };
    (socket as unknown as UntypedEmitter).on(event, (payload, ack) => {
      void listener(payload, ack);
    });
  };
}
