import type { AttachmentDto, MessageType, ReplyPreview } from '@chat/shared';
import { FileText } from 'lucide-react';
import { messageSummary } from '../lib/conversation';
import { formatBytes } from '../lib/format';
import { VoicePlayer } from './VoicePlayer';

const URL_PATTERN = /(https?:\/\/[^\s<>"']*[^\s<>"'.,:;!?)\]])/;

/** Plain text with clickable web addresses. React escapes everything else. */
export function MessageText({ text }: { text: string }) {
  return (
    <p className="break-words whitespace-pre-wrap">
      {text.split(URL_PATTERN).map((part, index) =>
        // `split` puts the captured addresses at the odd positions.
        index % 2 === 1 ? (
          <a
            key={index}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all underline underline-offset-2"
          >
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </p>
  );
}

export function Quote({ replyTo, onClick }: { replyTo: ReplyPreview; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className="mb-1 block w-full min-w-0 rounded-md border-l-3 border-current bg-black/5 px-2 py-1 text-left text-sm disabled:cursor-auto dark:bg-white/10"
    >
      <span className="block truncate font-medium">{replyTo.senderName}</span>
      <span className="block truncate opacity-80">{messageSummary(replyTo)}</span>
    </button>
  );
}

export function Attachment({ type, file }: { type: MessageType; file: AttachmentDto }) {
  if (type === 'voice') {
    return <VoicePlayer src={file.url} durationMs={file.durationMs ?? 0} bars={file.waveform} />;
  }
  if (type === 'image') {
    // The size is known in advance, so the list does not jump when the picture arrives.
    const width = file.width ?? 320;
    const height = file.height ?? 240;
    return (
      <a
        href={file.url}
        target="_blank"
        rel="noreferrer"
        aria-label={`Open ${file.name}`}
        className="mb-1 block"
      >
        <img
          src={file.url}
          alt={file.name}
          loading="lazy"
          width={width}
          height={height}
          className="h-auto max-h-80 w-auto max-w-full rounded-lg object-contain"
        />
      </a>
    );
  }
  return (
    <a
      href={file.url}
      download={file.name}
      className="my-1 flex items-center gap-3 rounded-lg bg-black/5 px-3 py-2 dark:bg-white/10"
    >
      <FileText aria-hidden className="size-6 shrink-0" />
      <span className="min-w-0">
        <span className="block truncate font-medium">{file.name}</span>
        <span className="block text-sm opacity-80">{formatBytes(file.size)}</span>
      </span>
    </a>
  );
}
