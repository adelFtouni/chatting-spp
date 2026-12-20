import type { ConversationDto, MessageDto } from '@chat/shared';
import { ArrowDown } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useCurrentUser } from '../api/queries';
import { IconButton } from '../components/Button';
import { Loading } from '../components/States';
import { formatDay, isSameDay } from '../lib/format';
import { useOutbox } from '../stores/outbox';
import { MessageBubble } from './MessageBubble';
import { OutgoingBubble } from './OutgoingBubble';

const GROUP_MS = 5 * 60 * 1000;
/** Start loading older messages this far before the top is reached. */
const PRELOAD_MARGIN = '400px';
const HIGHLIGHT_MS = 1500;

/** Messages in quick succession from one person are shown as one block. */
function continues(previous: MessageDto | undefined, message: MessageDto): boolean {
  return (
    previous !== undefined &&
    previous.sender.id === message.sender.id &&
    isSameDay(previous.createdAt, message.createdAt) &&
    Date.parse(message.createdAt) - Date.parse(previous.createdAt) < GROUP_MS
  );
}

interface MessageListProps {
  conversation: ConversationDto;
  /** Newest first. */
  messages: MessageDto[];
  hasOlder: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  onReply: (message: MessageDto) => void;
  onEdit: (message: MessageDto) => void;
}

export function MessageList(props: MessageListProps) {
  const { conversation, messages, hasOlder, loadingOlder, onLoadOlder, onReply, onEdit } = props;
  const { id: myId } = useCurrentUser();
  const outbox = useOutbox((state) => state.messages);
  const scroller = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [highlighted, setHighlighted] = useState<string | null>(null);

  const loadOlder = useRef(onLoadOlder);
  useEffect(() => {
    loadOlder.current = onLoadOlder;
  });

  // Observing again after each page also loads the next one when the screen is not full yet.
  const count = messages.length;
  useEffect(() => {
    if (!top.current || !hasOlder || loadingOlder) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadOlder.current();
      },
      { root: scroller.current, rootMargin: PRELOAD_MARGIN },
    );
    observer.observe(top.current);
    return () => observer.disconnect();
  }, [hasOlder, loadingOlder, count]);

  // In a reversed column older messages never move the view. Newer ones do, so someone who is
  // reading further up is moved along with them.
  const newestId = messages[0]?.id;
  const previousNewestId = useRef(newestId);
  useLayoutEffect(() => {
    const previous = document.getElementById(`message-${previousNewestId.current ?? ''}`);
    previousNewestId.current = newestId;
    const container = scroller.current;
    const last = list.current?.lastElementChild;
    if (!container || !previous || !last || container.scrollTop > -1) return;
    container.scrollTop -=
      last.getBoundingClientRect().bottom - previous.getBoundingClientRect().bottom;
  }, [newestId]);

  const toBottom = () => scroller.current?.scrollTo({ top: 0 });

  // The server's copy can arrive just before the local one is removed.
  const stored = new Set(messages.map((message) => message.clientId));
  const pending = outbox.filter(
    (item) => item.conversationId === conversation.id && !stored.has(item.clientId),
  );
  // Someone who sends a message wants to see it, wherever they had scrolled to.
  const lastPending = pending.at(-1)?.clientId;
  useEffect(() => {
    if (lastPending) toBottom();
  }, [lastPending]);

  const jumpTo = (messageId: string) => {
    const element = document.getElementById(`message-${messageId}`);
    if (!element) return;
    element.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setHighlighted(messageId);
    setTimeout(() => setHighlighted((id) => (id === messageId ? null : id)), HIGHLIGHT_MS);
  };

  const ordered = [...messages].reverse();
  return (
    <div className="relative min-h-0 flex-1">
      {/* A reversed column stays at the bottom by itself when messages are added. */}
      <div
        ref={scroller}
        tabIndex={0}
        role="region"
        aria-label="Messages"
        onScroll={(event) => setAtBottom(event.currentTarget.scrollTop > -120)}
        className="flex h-full flex-col-reverse [overflow-anchor:none] overflow-x-hidden overflow-y-auto px-3 py-4 sm:px-5"
      >
        <div>
          <div ref={top} />
          {loadingOlder && <Loading label="Loading older messages" />}
          {!hasOlder && messages.length === 0 && pending.length === 0 && (
            <p className="py-10 text-center text-muted">No messages yet. Say hello!</p>
          )}
          <ol ref={list} role="log" aria-label="Conversation">
            {ordered.map((message, index) => {
              const previous = ordered[index - 1];
              const newDay = !previous || !isSameDay(previous.createdAt, message.createdAt);
              const follows = continues(previous, message);
              return (
                <Fragment key={message.id}>
                  {newDay && (
                    <li className="my-4 text-center text-sm text-muted">
                      {formatDay(message.createdAt)}
                    </li>
                  )}
                  <li
                    id={`message-${message.id}`}
                    className={`rounded-xl transition-colors duration-500 ${follows ? 'mt-0.5' : 'mt-3'} ${highlighted === message.id ? 'bg-accent-soft' : ''}`}
                  >
                    <MessageBubble
                      message={message}
                      conversation={conversation}
                      mine={message.sender.id === myId}
                      showSender={!follows}
                      onReply={() => onReply(message)}
                      onEdit={() => onEdit(message)}
                      onJumpTo={jumpTo}
                    />
                  </li>
                </Fragment>
              );
            })}
            {pending.map((item) => (
              <li key={item.clientId} className="mt-3">
                <OutgoingBubble message={item} />
              </li>
            ))}
          </ol>
        </div>
      </div>
      {!atBottom && (
        <IconButton
          icon={ArrowDown}
          label="Go to the newest message"
          onClick={toBottom}
          className="absolute right-4 bottom-4 border border-line bg-panel shadow-md"
        />
      )}
    </div>
  );
}
