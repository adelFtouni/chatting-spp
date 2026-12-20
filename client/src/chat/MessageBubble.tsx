import type { ConversationDto, MessageDto, ReactionDto } from '@chat/shared';
import { Check, CheckCheck, Copy, Ellipsis, Flag, Pencil, Reply, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '../api/client';
import { useCurrentUser } from '../api/queries';
import { Avatar } from '../components/Avatar';
import { ConfirmDialog } from '../components/Dialog';
import { Popover, PopoverItem } from '../components/Popover';
import { formatDateTime, formatTime } from '../lib/format';
import { deliveryStatus, type DeliveryStatus } from '../realtime/cache';
import { request } from '../realtime/socket';
import { showToast } from '../stores/ui';
import { REACTIONS } from './emoji';
import { Attachment, MessageText, Quote } from './MessageContent';
import { ReportDialog } from './ReportDialog';

const STATUS_LABELS: Record<DeliveryStatus, string> = {
  sent: 'Sent',
  delivered: 'Delivered',
  read: 'Read',
};

function Ticks({ status }: { status: DeliveryStatus }) {
  const Icon = status === 'sent' ? Check : CheckCheck;
  return (
    <span title={STATUS_LABELS[status]}>
      <Icon aria-hidden className={`size-4 ${status === 'read' ? 'text-accent' : 'opacity-70'}`} />
      <span className="sr-only">{STATUS_LABELS[status]}</span>
    </span>
  );
}

const toastError = (err: unknown) => showToast(errorMessage(err), 'error');

function copyText(text: string): void {
  navigator.clipboard
    .writeText(text)
    .then(() => showToast('Copied'))
    .catch(() => showToast('The text could not be copied', 'error'));
}

interface MessageBubbleProps {
  message: MessageDto;
  conversation: ConversationDto;
  mine: boolean;
  /** False when the message continues a block from the same person. */
  showSender: boolean;
  onReply: () => void;
  onEdit: () => void;
  onJumpTo: (messageId: string) => void;
}

export function MessageBubble(props: MessageBubbleProps) {
  const { message, conversation, mine, showSender, onReply, onEdit, onJumpTo } = props;
  const { id: myId } = useCurrentUser();
  const [dialog, setDialog] = useState<'delete' | 'report' | null>(null);
  const { replyTo, sender } = message;
  const deleted = message.deletedAt !== null;
  const isGroup = conversation.type === 'group';

  const react = (emoji: string) => {
    const active = !message.reactions.some((item) => item.userId === myId && item.emoji === emoji);
    request('message:react', { messageId: message.id, emoji, active }).catch(toastError);
  };

  const nameOf = (userId: string) =>
    userId === myId
      ? 'You'
      : (conversation.members.find(({ id }) => id === userId)?.displayName ?? 'Someone');

  return (
    <div className={`group flex items-end gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
      {isGroup && !mine && (
        <span className="w-8 shrink-0 self-start">
          {showSender && <Avatar size="sm" name={sender.displayName} url={sender.avatarUrl} />}
        </span>
      )}
      <div className="max-w-[80%] min-w-0 sm:max-w-[65%]">
        <div
          className={`rounded-2xl px-3.5 py-2 ${mine ? 'bg-accent-soft' : 'border border-line bg-panel'}`}
        >
          <span
            className={
              isGroup && !mine && showSender ? 'block text-sm font-semibold text-accent' : 'sr-only'
            }
          >
            {mine ? 'You' : sender.displayName}
          </span>
          {replyTo && !deleted && <Quote replyTo={replyTo} onClick={() => onJumpTo(replyTo.id)} />}
          {deleted && <p className="text-muted italic">Message deleted</p>}
          {message.attachment && <Attachment type={message.type} file={message.attachment} />}
          {message.content && <MessageText text={message.content} />}
          <div className="mt-0.5 flex items-center justify-end gap-1 text-xs text-muted">
            {message.editedAt && !deleted && <span>edited</span>}
            <time dateTime={message.createdAt} title={formatDateTime(message.createdAt)}>
              {formatTime(message.createdAt)}
            </time>
            {mine && !deleted && (
              <Ticks
                status={deliveryStatus(
                  message,
                  conversation.members.map(({ id }) => id),
                )}
              />
            )}
          </div>
        </div>
        <Reactions
          reactions={message.reactions}
          myId={myId}
          nameOf={nameOf}
          onToggle={react}
          alignEnd={mine}
        />
      </div>
      {!deleted && (
        <div className="self-center opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 has-aria-expanded:opacity-100 [@media(hover:none)]:opacity-100">
          <Popover label="Message actions" icon={Ellipsis} size="sm">
            {(close) => {
              const choose = (action: () => void) => () => {
                close();
                action();
              };
              return (
                <>
                  <div className="mb-1.5 flex gap-0.5 border-b border-line pb-1.5">
                    {REACTIONS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        aria-label={`React with ${emoji}`}
                        onClick={choose(() => react(emoji))}
                        className="size-9 rounded-lg text-xl hover:bg-canvas"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                  <PopoverItem icon={Reply} onClick={choose(onReply)}>
                    Reply
                  </PopoverItem>
                  {message.content && (
                    <PopoverItem icon={Copy} onClick={choose(() => copyText(message.content))}>
                      Copy text
                    </PopoverItem>
                  )}
                  {mine && message.type === 'text' && (
                    <PopoverItem icon={Pencil} onClick={choose(onEdit)}>
                      Edit
                    </PopoverItem>
                  )}
                  {mine ? (
                    <PopoverItem icon={Trash2} danger onClick={choose(() => setDialog('delete'))}>
                      Delete
                    </PopoverItem>
                  ) : (
                    <PopoverItem icon={Flag} danger onClick={choose(() => setDialog('report'))}>
                      Report
                    </PopoverItem>
                  )}
                </>
              );
            }}
          </Popover>
        </div>
      )}
      {dialog === 'delete' && (
        <ConfirmDialog
          title="Delete this message?"
          message="It disappears for everyone in this chat."
          action="Delete"
          onConfirm={() => request('message:delete', { messageId: message.id })}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'report' && (
        <ReportDialog user={sender} messageId={message.id} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}

interface ReactionsProps {
  reactions: ReactionDto[];
  myId: string;
  nameOf: (userId: string) => string;
  onToggle: (emoji: string) => void;
  alignEnd: boolean;
}

function Reactions({ reactions, myId, nameOf, onToggle, alignEnd }: ReactionsProps) {
  if (reactions.length === 0) return null;
  const byEmoji = new Map<string, string[]>();
  for (const { emoji, userId } of reactions) {
    byEmoji.set(emoji, [...(byEmoji.get(emoji) ?? []), userId]);
  }
  return (
    <ul
      aria-label="Reactions"
      className={`relative -mt-1 flex flex-wrap gap-1 px-2 ${alignEnd ? 'justify-end' : ''}`}
    >
      {[...byEmoji].map(([emoji, userIds]) => {
        const names = userIds.map(nameOf).join(', ');
        const active = userIds.includes(myId);
        return (
          <li key={emoji}>
            <button
              type="button"
              aria-pressed={active}
              aria-label={`${emoji} ${names}`}
              title={names}
              onClick={() => onToggle(emoji)}
              className={`flex min-h-7 items-center gap-1 rounded-full border px-2 text-sm ${active ? 'border-accent bg-accent-soft' : 'border-line bg-panel'}`}
            >
              {emoji}
              {userIds.length > 1 && <span>{userIds.length}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
