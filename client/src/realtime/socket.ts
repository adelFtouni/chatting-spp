import {
  SOCKET_UNAUTHORIZED,
  type AckResult,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@chat/shared';
import { io, type Socket } from 'socket.io-client';
import { ApiError, refreshSession } from '../api/client';

const ACK_TIMEOUT_MS = 10_000;
const RETRY_MS = 5_000;

export type ChatSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/** Signs in with the same cookies as the HTTP API. Connected while a chat screen is open. */
export const socket: ChatSocket = io({ autoConnect: false, transports: ['websocket', 'polling'] });

type Payload<E extends keyof ClientToServerEvents> = Parameters<ClientToServerEvents[E]>[0];
type Result<E extends keyof ClientToServerEvents> =
  NonNullable<Parameters<ClientToServerEvents[E]>[1]> extends (result: AckResult<infer T>) => void
    ? T
    : never;

/** Sends an event and waits for the answer. Fails with an ApiError, like an HTTP request. */
export async function request<E extends keyof ClientToServerEvents>(
  event: E,
  payload: Payload<E>,
): Promise<Result<E>> {
  const offline = () =>
    new ApiError(0, 'NETWORK_ERROR', 'You are offline. Try again once you are connected.');
  if (!socket.connected) throw offline();

  const emitter = socket.timeout(ACK_TIMEOUT_MS) as unknown as {
    emitWithAck(event: string, payload: unknown): Promise<AckResult<Result<E>>>;
  };
  const result = await emitter.emitWithAck(event, payload).catch(() => {
    throw offline();
  });
  if (!result.ok) throw new ApiError(400, result.error.code, result.error.message);
  return result.data;
}

/** For events where a lost answer does not matter, such as typing. */
export function notify<E extends keyof ClientToServerEvents>(event: E, payload: Payload<E>): void {
  request(event, payload).catch(() => undefined);
}

/** Connects, and keeps the connection alive across expired tokens. Returns a cleanup function. */
export function openSocket(): () => void {
  let retry: ReturnType<typeof setTimeout> | undefined;

  const renewAndConnect = () => {
    refreshSession()
      .then((renewed) => {
        if (renewed) socket.connect();
      })
      .catch(() => {
        retry = setTimeout(renewAndConnect, RETRY_MS);
      });
  };
  let lastRefusal = 0;
  const onConnectError = (err: Error) => {
    // Other errors are network problems, which Socket.IO retries by itself.
    if (err.message !== SOCKET_UNAUTHORIZED) return;
    const soon = Date.now() - lastRefusal < RETRY_MS;
    lastRefusal = Date.now();
    retry = setTimeout(renewAndConnect, soon ? RETRY_MS : 0);
  };
  const onDisconnect = (reason: Socket.DisconnectReason) => {
    // The server closed this session. Refreshing finds out whether it can continue.
    if (reason === 'io server disconnect') renewAndConnect();
  };

  socket.on('connect_error', onConnectError);
  socket.on('disconnect', onDisconnect);
  socket.connect();
  return () => {
    clearTimeout(retry);
    socket.off('connect_error', onConnectError);
    socket.off('disconnect', onDisconnect);
    socket.disconnect();
  };
}
