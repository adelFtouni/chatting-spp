import { CircleAlert, Clock, FileText } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { formatBytes } from '../lib/format';
import { removeOutgoing, retryMessage, type OutgoingMessage } from '../stores/outbox';
import { MessageText, Quote } from './MessageContent';
import { VoicePlayer } from './VoicePlayer';

function OutgoingImage({ blob, name }: { blob: Blob; name: string }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    if (image.current) image.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return <img ref={image} alt={name} className="mb-1 max-h-80 max-w-full rounded-lg" />;
}

function OutgoingAttachment({ message }: { message: OutgoingMessage }) {
  const { file, type } = message;
  if (!file) return null;
  if (type === 'voice') {
    return (
      <VoicePlayer src={file.blob} durationMs={file.durationMs ?? 0} bars={file.waveform ?? []} />
    );
  }
  if (type === 'image') return <OutgoingImage blob={file.blob} name={file.name} />;
  return (
    <p className="my-1 flex items-center gap-3">
      <FileText aria-hidden className="size-6 shrink-0" />
      <span className="truncate">{file.name}</span>
      <span className="shrink-0 text-sm text-muted">{formatBytes(file.blob.size)}</span>
    </p>
  );
}

/** A message that is still on its way, or that could not be sent. */
export function OutgoingBubble({ message }: { message: OutgoingMessage }) {
  const failed = message.status === 'failed';
  return (
    <div className="flex flex-col items-end">
      <div className="max-w-[80%] min-w-0 rounded-2xl bg-accent-soft px-3.5 py-2 sm:max-w-[65%]">
        {message.replyTo && <Quote replyTo={message.replyTo} />}
        <OutgoingAttachment message={message} />
        {message.content && <MessageText text={message.content} />}
        {!failed && (
          <p className="mt-0.5 flex items-center justify-end gap-1 text-xs text-muted">
            <Clock aria-hidden className="size-3.5" /> Sending
          </p>
        )}
      </div>
      {failed && (
        <div role="alert" className="mt-1 flex flex-wrap items-center justify-end gap-3 text-sm">
          <span className="flex items-center gap-1 text-danger">
            <CircleAlert aria-hidden className="size-4" /> Not sent. {message.error}
          </span>
          <button
            type="button"
            className="font-medium underline"
            onClick={() => retryMessage(message.clientId)}
          >
            Try again
          </button>
          <button
            type="button"
            className="font-medium underline"
            onClick={() => removeOutgoing(message.clientId)}
          >
            Discard
          </button>
        </div>
      )}
    </div>
  );
}
