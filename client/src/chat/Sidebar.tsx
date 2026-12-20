import type { ConversationDto } from '@chat/shared';
import { MessageSquarePlus, Phone, Search, Settings, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink } from 'react-router';
import { useConversations, useCurrentUser } from '../api/queries';
import { Avatar } from '../components/Avatar';
import { Button, IconButton } from '../components/Button';
import { inputClass } from '../components/Field';
import { LoadError, Loading } from '../components/States';
import { conversationTitle, messageSummary, otherMember } from '../lib/conversation';
import { formatListTime } from '../lib/format';
import { useUi } from '../stores/ui';
import { NewChatDialog, NewGroupDialog } from './NewChatDialogs';

const OFFLINE_NOTICE_MS = 2000;

/** Short interruptions are normal, for example when a laptop wakes up, and are not shown. */
function OfflineNotice() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), OFFLINE_NOTICE_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    visible && (
      <p className="bg-accent-soft px-4 py-2 text-sm">
        Connecting… Messages are sent once you are back online.
      </p>
    )
  );
}

function Preview({ conversation, myId }: { conversation: ConversationDto; myId: string }) {
  const typing = useUi((state) => state.typing[conversation.id]);
  const { lastMessage, type } = conversation;
  if (typing?.length) return <span className="text-accent">typing…</span>;
  if (!lastMessage) return <>No messages yet</>;
  const author =
    lastMessage.sender.id === myId
      ? 'You: '
      : type === 'group'
        ? `${lastMessage.sender.displayName}: `
        : '';
  return (
    <>
      {author}
      {messageSummary(lastMessage)}
    </>
  );
}

function ConversationLink({ conversation }: { conversation: ConversationDto }) {
  const { id: myId } = useCurrentUser();
  const title = conversationTitle(conversation, myId);
  const other = otherMember(conversation, myId);
  const { unreadCount, lastMessage } = conversation;
  return (
    <NavLink
      to={`/c/${conversation.id}`}
      className={({ isActive }) =>
        `flex items-center gap-3 px-4 py-2.5 ${isActive ? 'bg-accent-soft' : 'hover:bg-canvas'}`
      }
    >
      <Avatar
        name={title}
        url={other?.avatarUrl}
        online={other?.online}
        isGroup={conversation.type === 'group'}
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate font-medium">
            {title}
            {other?.online && <span className="sr-only"> (online)</span>}
          </span>
          {lastMessage && (
            <time dateTime={lastMessage.createdAt} className="shrink-0 text-xs text-muted">
              {formatListTime(lastMessage.createdAt)}
            </time>
          )}
        </span>
        <span className="flex items-center justify-between gap-2">
          <span className={`truncate text-sm ${unreadCount ? 'font-medium' : 'text-muted'}`}>
            <Preview conversation={conversation} myId={myId} />
          </span>
          {unreadCount > 0 && (
            <span className="min-w-5 shrink-0 rounded-full bg-accent px-1.5 text-center text-xs leading-5 font-semibold text-accent-ink">
              {unreadCount > 99 ? '99+' : unreadCount}
              <span className="sr-only"> unread</span>
            </span>
          )}
        </span>
      </span>
    </NavLink>
  );
}

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `grid size-10 place-items-center rounded-full hover:bg-canvas hover:text-ink ${isActive ? 'bg-accent-soft text-ink' : 'text-muted'}`;

export function Sidebar() {
  const me = useCurrentUser();
  const connected = useUi((state) => state.connected);
  const { data: conversations, error, refetch } = useConversations();
  const [filter, setFilter] = useState('');
  const [dialog, setDialog] = useState<'chat' | 'group' | null>(null);

  const query = filter.trim().toLowerCase();
  const shown = conversations?.filter((conversation) => {
    const other = otherMember(conversation, me.id);
    return `${conversationTitle(conversation, me.id)} ${other?.username ?? ''}`
      .toLowerCase()
      .includes(query);
  });

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-1 px-4 pt-3 pb-2">
        <h1 className="mr-auto text-xl font-semibold">Chats</h1>
        <IconButton icon={MessageSquarePlus} label="New chat" onClick={() => setDialog('chat')} />
        <IconButton icon={Users} label="New group" onClick={() => setDialog('group')} />
        <NavLink to="/calls" aria-label="Calls" title="Calls" className={navLinkClass}>
          <Phone aria-hidden className="size-5" />
        </NavLink>
        <NavLink to="/settings" aria-label="Settings" title="Settings" className={navLinkClass}>
          <Settings aria-hidden className="size-5" />
        </NavLink>
      </header>
      <div role="status">{!connected && <OfflineNotice />}</div>
      <div className="relative px-4 pb-3">
        <Search aria-hidden className="absolute top-3 left-7 size-4 text-muted" />
        <input
          type="search"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Search your chats"
          aria-label="Search your chats"
          className={`${inputClass} pl-9`}
        />
      </div>
      <nav aria-label="Chats" className="min-h-0 flex-1 overflow-y-auto">
        {!shown &&
          (error ? <LoadError error={error} onRetry={() => void refetch()} /> : <Loading />)}
        {shown?.map((conversation) => (
          <ConversationLink key={conversation.id} conversation={conversation} />
        ))}
        {shown?.length === 0 &&
          (query ? (
            <p className="p-4 text-muted">No chats match “{filter.trim()}”.</p>
          ) : (
            <div className="space-y-3 p-4">
              <p className="text-muted">Find someone to write to.</p>
              <Button onClick={() => setDialog('chat')}>Start a chat</Button>
            </div>
          ))}
      </nav>
      {dialog === 'chat' && <NewChatDialog onClose={() => setDialog(null)} />}
      {dialog === 'group' && <NewGroupDialog onClose={() => setDialog(null)} />}
    </div>
  );
}
