import { LIMITS, type MessageDto } from '@chat/shared';
import { Check, FileText, Mic, Paperclip, SendHorizontal, Smile, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '../api/client';
import { IconButton } from '../components/Button';
import { Popover } from '../components/Popover';
import { messageSummary } from '../lib/conversation';
import { formatBytes, formatDuration } from '../lib/format';
import { useNow } from '../lib/hooks';
import { MicrophoneError } from '../lib/microphone';
import { notify, request } from '../realtime/socket';
import { sendMessage } from '../stores/outbox';
import { setDraft, showToast, useUi } from '../stores/ui';
import { EMOJI } from './emoji';
import { MessageInput } from './MessageInput';
import { startRecording, type VoiceRecording } from './voiceRecorder';

const TYPING_REPEAT_MS = 3000;
const SHORTEST_VOICE_MS = 700;
const FILE_TYPES = 'image/jpeg,image/png,image/gif,image/webp,.pdf,.zip,.txt,.docx,.xlsx,.pptx';
const IMAGE_TYPE = /^image\/(jpeg|png|gif|webp)$/;
const EMPTY_DRAFT = { text: '', replyTo: null };

const barClass = 'border-t border-line bg-panel px-3 py-2.5';

interface BannerProps {
  title: string;
  text: string;
  onClose: () => void;
}

function Banner({ title, text, onClose }: BannerProps) {
  return (
    <div className="flex items-center gap-2 pb-2">
      <div className="min-w-0 flex-1 border-l-3 border-accent pl-3 text-sm">
        <p className="font-medium">{title}</p>
        <p className="truncate text-muted">{text}</p>
      </div>
      <IconButton icon={X} label="Cancel" onClick={onClose} />
    </div>
  );
}

export function EditComposer({ message, onClose }: { message: MessageDto; onClose: () => void }) {
  const [text, setText] = useState(message.content);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const content = text.trim();
    if (!content || busy) return;
    if (content === message.content) {
      onClose();
      return;
    }
    setBusy(true);
    try {
      await request('message:edit', { messageId: message.id, content });
      onClose();
    } catch (err) {
      showToast(errorMessage(err), 'error');
      setBusy(false);
    }
  };

  return (
    <div className={barClass}>
      <Banner title="Edit message" text={message.content} onClose={onClose} />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
        className="flex items-end gap-1"
      >
        <MessageInput
          value={text}
          onChange={setText}
          onSubmit={() => void save()}
          onCancel={onClose}
        />
        <IconButton
          type="submit"
          icon={Check}
          label="Save"
          disabled={busy || !text.trim()}
          tone="accent"
        />
      </form>
    </div>
  );
}

interface RecorderBarProps {
  recording: VoiceRecording;
  onSend: () => void;
  onCancel: () => void;
}

function RecorderBar({ recording, onSend, onCancel }: RecorderBarProps) {
  const elapsed = useNow(true, 100) - recording.startedAt;
  const full = elapsed >= LIMITS.voiceMs;
  const send = useRef(onSend);
  useEffect(() => {
    send.current = onSend;
  });
  useEffect(() => {
    if (full) send.current();
  }, [full]);

  return (
    <div role="group" aria-label="Voice message" className="flex items-center gap-3">
      <IconButton icon={Trash2} label="Cancel recording" onClick={onCancel} tone="warning" />
      <span role="status" className="sr-only">
        Recording
      </span>
      <span aria-hidden className="size-3 animate-pulse rounded-full bg-danger" />
      <span role="timer" className="tabular-nums">
        {formatDuration(elapsed / 1000)}
      </span>
      <span aria-hidden className="h-2 flex-1 overflow-hidden rounded-full bg-canvas">
        <span
          className="block h-full rounded-full bg-accent transition-[width] duration-100"
          style={{ width: `${Math.round(Math.sqrt(recording.level()) * 100)}%` }}
        />
      </span>
      <IconButton icon={SendHorizontal} label="Send voice message" onClick={onSend} tone="accent" />
    </div>
  );
}

/** Tells the others that this user is typing, and that they stopped. */
function useTypingSignal(conversationId: string) {
  const [signal] = useState(() => {
    let lastSent = 0;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      clearTimeout(idle);
      if (lastSent === 0) return;
      lastSent = 0;
      notify('typing:stop', { conversationId });
    };
    const typed = () => {
      clearTimeout(idle);
      idle = setTimeout(stop, TYPING_REPEAT_MS);
      if (Date.now() - lastSent < TYPING_REPEAT_MS) return;
      lastSent = Date.now();
      notify('typing:start', { conversationId });
    };
    return { typed, stop };
  });
  useEffect(() => signal.stop, [signal]);
  return signal;
}

function useVoiceRecording(onDone: (recording: VoiceRecording) => Promise<void>) {
  const [recording, setRecording] = useState<VoiceRecording | null>(null);
  const [starting, setStarting] = useState(false);
  /** The recording that still has to be sent or cancelled. */
  const open = useRef<VoiceRecording | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      open.current?.cancel();
    };
  }, []);

  const start = async () => {
    setStarting(true);
    try {
      const started = await startRecording();
      if (!mounted.current) {
        started.cancel();
        return;
      }
      open.current = started;
      setRecording(started);
    } catch (err) {
      const message = err instanceof MicrophoneError ? err.message : 'Recording did not start.';
      showToast(message, 'error');
    } finally {
      setStarting(false);
    }
  };

  const cancel = () => {
    open.current?.cancel();
    open.current = null;
    setRecording(null);
  };

  const send = async () => {
    const current = open.current;
    if (!current) return;
    if (Date.now() - current.startedAt < SHORTEST_VOICE_MS) {
      cancel();
      showToast('That was too short. Record for at least a second.');
      return;
    }
    open.current = null;
    await onDone(current);
    setRecording(null);
  };

  return { recording, starting, start, cancel, send };
}

/** Writes and sends messages. Give it the conversation id as `key`. */
export function Composer({ conversationId }: { conversationId: string }) {
  const draft = useUi((state) => state.drafts[conversationId]) ?? EMPTY_DRAFT;
  const { text, replyTo } = draft;
  const [files, setFiles] = useState<File[]>([]);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const typing = useTypingSignal(conversationId);

  const voice = useVoiceRecording(async (recording) => {
    const file = await recording.finish();
    sendMessage({ conversationId, type: 'voice', content: '', replyTo, file });
    setDraft(conversationId, { replyTo: null });
  });

  const replyId = replyTo?.id;
  useEffect(() => {
    if (replyId) input.current?.focus();
  }, [replyId]);

  const addFiles = (added: File[]) => {
    const accepted = added.filter((file) => file.size <= LIMITS.attachmentBytes);
    if (accepted.length < added.length) {
      showToast(`Files can be at most ${formatBytes(LIMITS.attachmentBytes)}`, 'error');
    }
    setFiles((current) => [...current, ...accepted]);
    input.current?.focus();
  };

  const submit = () => {
    const content = text.trim();
    if (!content && files.length === 0) return;
    if (files.length === 0) {
      sendMessage({ conversationId, type: 'text', content, replyTo, file: null });
    }
    // Each file is a message of its own. The text and the reply belong to the first one.
    files.forEach((file, index) =>
      sendMessage({
        conversationId,
        type: IMAGE_TYPE.test(file.type) ? 'image' : 'file',
        content: index === 0 ? content : '',
        replyTo: index === 0 ? replyTo : null,
        file: { blob: file, name: file.name, kind: 'attachment' },
      }),
    );
    typing.stop();
    setFiles([]);
    setDraft(conversationId, EMPTY_DRAFT);
  };

  const insertEmoji = (emoji: string) => {
    const start = input.current?.selectionStart ?? text.length;
    const end = input.current?.selectionEnd ?? start;
    setDraft(conversationId, { text: text.slice(0, start) + emoji + text.slice(end) });
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  };

  return (
    <div className={barClass}>
      {replyTo && (
        <Banner
          title={`Reply to ${replyTo.senderName}`}
          text={messageSummary(replyTo)}
          onClose={() => setDraft(conversationId, { replyTo: null })}
        />
      )}
      {files.length > 0 && !voice.recording && (
        <ul aria-label="Files to send" className="flex flex-wrap gap-2 pb-2">
          {files.map((file, index) => (
            <li
              key={index}
              className="flex max-w-full items-center gap-2 rounded-lg bg-canvas pl-3 text-sm"
            >
              <FileText aria-hidden className="size-4 shrink-0" />
              <span className="truncate">{file.name}</span>
              <span className="shrink-0 text-muted">{formatBytes(file.size)}</span>
              <IconButton
                icon={X}
                label={`Remove ${file.name}`}
                onClick={() => setFiles(files.filter((item) => item !== file))}
              />
            </li>
          ))}
        </ul>
      )}
      {voice.recording ? (
        <RecorderBar
          recording={voice.recording}
          onSend={() => void voice.send()}
          onCancel={voice.cancel}
        />
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
          className="flex items-end gap-1"
        >
          <IconButton
            icon={Paperclip}
            label="Attach files"
            onClick={() => picker.current?.click()}
          />
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            aria-label="Files"
            accept={FILE_TYPES}
            onChange={(event) => {
              addFiles([...(event.target.files ?? [])]);
              event.target.value = '';
            }}
          />
          <Popover label="Emoji" icon={Smile}>
            {(close) => (
              <div className="grid grid-cols-8">
                {EMOJI.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    aria-label={emoji}
                    onClick={() => {
                      close();
                      insertEmoji(emoji);
                    }}
                    className="size-9 rounded-lg text-xl hover:bg-canvas"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </Popover>
          <MessageInput
            ref={input}
            value={text}
            onSubmit={submit}
            onChange={(value) => {
              setDraft(conversationId, { text: value });
              if (value) typing.typed();
              else typing.stop();
            }}
            onPaste={(event) => {
              const pasted = [...event.clipboardData.files];
              if (pasted.length === 0) return;
              event.preventDefault();
              addFiles(pasted);
            }}
          />
          {text.trim() || files.length > 0 ? (
            <IconButton type="submit" icon={SendHorizontal} label="Send" tone="accent" />
          ) : (
            <IconButton
              icon={Mic}
              label="Record a voice message"
              disabled={voice.starting}
              onClick={() => void voice.start()}
            />
          )}
        </form>
      )}
    </div>
  );
}
