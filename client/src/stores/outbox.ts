import type { MessageDto, MessageType, ReplyPreview } from '@chat/shared';
import { create } from 'zustand';
import { api, ApiError, errorMessage } from '../api/client';
import { request, socket } from '../realtime/socket';

export interface OutgoingFile {
  blob: Blob;
  name: string;
  kind: 'attachment' | 'voice';
  durationMs?: number;
  waveform?: number[];
}

/** A message that the server has not confirmed yet. */
export interface OutgoingMessage {
  clientId: string;
  conversationId: string;
  type: MessageType;
  content: string;
  replyTo: ReplyPreview | null;
  file: OutgoingFile | null;
  createdAt: string;
  status: 'sending' | 'failed';
  error: string | null;
}

export const useOutbox = create<{ messages: OutgoingMessage[] }>()(() => ({ messages: [] }));

function update(clientId: string, change: Partial<OutgoingMessage>): void {
  useOutbox.setState((state) => ({
    messages: state.messages.map((item) =>
      item.clientId === clientId ? { ...item, ...change } : item,
    ),
  }));
}

export function removeOutgoing(clientId: string): void {
  useOutbox.setState((state) => ({
    messages: state.messages.filter((item) => item.clientId !== clientId),
  }));
}

const find = (clientId: string) =>
  useOutbox.getState().messages.find((item) => item.clientId === clientId);

function upload(message: OutgoingMessage, file: OutgoingFile): Promise<MessageDto> {
  const form = new FormData();
  form.set('clientId', message.clientId);
  form.set('kind', file.kind);
  form.set('content', message.content);
  if (message.replyTo) form.set('replyTo', message.replyTo.id);
  if (file.durationMs) form.set('durationMs', String(Math.round(file.durationMs)));
  if (file.waveform) form.set('waveform', file.waveform.join(','));
  // Last, so that the server has read the other fields by the time the file arrives.
  form.set('file', file.blob, file.name);
  return api<MessageDto>(`/conversations/${message.conversationId}/attachments`, {
    method: 'POST',
    body: form,
  });
}

let onDelivered: (message: MessageDto) => void = () => undefined;
export function setDeliveredHandler(handler: (message: MessageDto) => void): void {
  onDelivered = handler;
}

async function deliver(clientId: string): Promise<void> {
  const message = find(clientId);
  if (!message || message.status === 'failed') return;
  try {
    onDelivered(
      message.file
        ? await upload(message, message.file)
        : await request('message:send', {
            conversationId: message.conversationId,
            clientId,
            content: message.content,
            replyTo: message.replyTo?.id,
          }),
    );
    removeOutgoing(clientId);
  } catch (err) {
    // While offline the message stays queued and `flushOutbox` sends it after reconnecting.
    const offline = err instanceof ApiError && err.code === 'NETWORK_ERROR' && !socket.connected;
    if (!offline) update(clientId, { status: 'failed', error: errorMessage(err) });
  }
}

const queues = new Map<string, Promise<void>>();

/** Sends one at a time to keep the order. Files wait in their own line so text is not held up. */
function enqueue({ clientId, conversationId, file }: OutgoingMessage): void {
  const key = `${conversationId}:${file ? 'files' : 'text'}`;
  const previous = queues.get(key) ?? Promise.resolve();
  queues.set(
    key,
    previous.then(() => deliver(clientId)),
  );
}

export function sendMessage(
  message: Pick<OutgoingMessage, 'conversationId' | 'type' | 'content' | 'replyTo' | 'file'>,
): void {
  const outgoing: OutgoingMessage = {
    ...message,
    clientId: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    status: 'sending',
    error: null,
  };
  useOutbox.setState((state) => ({ messages: [...state.messages, outgoing] }));
  enqueue(outgoing);
}

/** The same client id is used again, so the server stores the message at most once. */
export function retryMessage(clientId: string): void {
  update(clientId, { status: 'sending', error: null });
  const message = find(clientId);
  if (message) enqueue(message);
}

export function flushOutbox(): void {
  for (const message of useOutbox.getState().messages) {
    if (message.status === 'sending') enqueue(message);
  }
}

export function clearOutbox(): void {
  useOutbox.setState({ messages: [] });
}
