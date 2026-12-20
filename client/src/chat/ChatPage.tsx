import type { ConversationDto, MessageDto } from '@chat/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, Info, Phone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api, errorMessage } from '../api/client';
import {
  keys,
  queryClient,
  useBlockedUsers,
  useConversations,
  useCurrentUser,
  useMessages,
} from '../api/queries';
import { startCall, useCall } from '../calls/callManager';
import { Avatar } from '../components/Avatar';
import { Button, IconButton } from '../components/Button';
import { LoadError, Loading } from '../components/States';
import { conversationTitle, otherMember } from '../lib/conversation';
import { formatLastSeen } from '../lib/format';
import { putConversation } from '../realtime/cache';
import { notify } from '../realtime/socket';
import { isWatching } from '../realtime/useRealtime';
import { setDraft, showToast, useUi } from '../stores/ui';
import { Composer, EditComposer } from './Composer';
import { ConversationInfo } from './ConversationInfo';
import { MessageList } from './MessageList';

const NOBODY: string[] = [];

/** Who is typing, or else who is there. */
function Status({ conversation, myId }: { conversation: ConversationDto; myId: string }) {
  const typing = useUi((state) => state.typing[conversation.id]) ?? NOBODY;
  const other = otherMember(conversation, myId);
  if (typing.length > 0) {
    if (other) return <span className="text-accent">typing…</span>;
    const names = conversation.members
      .filter(({ id }) => typing.includes(id))
      .map(({ displayName }) => displayName);
    return (
      <span className="text-accent">
        {names.join(', ')} {names.length === 1 ? 'is' : 'are'} typing…
      </span>
    );
  }
  if (other) return <>{other.online ? 'Online' : formatLastSeen(other.lastSeenAt)}</>;
  const online = conversation.members.filter((member) => member.online).length;
  return (
    <>
      {conversation.members.length} members, {online} online
    </>
  );
}

function Header({ conversation }: { conversation: ConversationDto }) {
  const { id: myId } = useCurrentUser();
  const [showInfo, setShowInfo] = useState(false);
  const callPhase = useCall((state) => state.phase);
  const title = conversationTitle(conversation, myId);
  const other = otherMember(conversation, myId);
  return (
    <header className="flex items-center gap-3 border-b border-line bg-panel px-3 py-2">
      <Link
        to="/"
        aria-label="Back to your chats"
        className="-mr-2 grid size-10 place-items-center rounded-full text-muted hover:bg-canvas md:hidden"
      >
        <ArrowLeft aria-hidden className="size-5" />
      </Link>
      <Avatar
        name={title}
        url={other?.avatarUrl}
        online={other?.online}
        isGroup={conversation.type === 'group'}
      />
      <div className="min-w-0 flex-1">
        <h2 className="truncate font-semibold">{title}</h2>
        <p className="truncate text-sm text-muted">
          <Status conversation={conversation} myId={myId} />
        </p>
      </div>
      {other && (
        <IconButton
          icon={Phone}
          label={`Call ${title}`}
          disabled={callPhase !== 'idle' && callPhase !== 'ended'}
          onClick={() => void startCall(other)}
        />
      )}
      <IconButton
        icon={Info}
        label={other ? 'About this person' : 'About this group'}
        onClick={() => setShowInfo(true)}
      />
      {showInfo && (
        <ConversationInfo conversation={conversation} onClose={() => setShowInfo(false)} />
      )}
    </header>
  );
}

/** Tells the server what has been seen, also when the user comes back to the window. */
function useMarkRead(conversationId: string, messages: MessageDto[] | undefined): void {
  const { id: myId } = useCurrentUser();
  const connected = useUi((state) => state.connected);
  const newest = messages?.find((message) => message.sender.id !== myId);
  const unreadId = newest && !newest.readBy.includes(myId) ? newest.id : undefined;

  useEffect(() => {
    useUi.setState({ activeConversationId: conversationId });
    return () => useUi.setState({ activeConversationId: null });
  }, [conversationId]);

  useEffect(() => {
    if (!unreadId || !connected) return;
    const mark = () => {
      if (isWatching(conversationId)) {
        notify('message:read', { conversationId, messageId: unreadId });
      }
    };
    mark();
    window.addEventListener('focus', mark);
    document.addEventListener('visibilitychange', mark);
    return () => {
      window.removeEventListener('focus', mark);
      document.removeEventListener('visibilitychange', mark);
    };
  }, [conversationId, unreadId, connected]);
}

function BlockedNotice({ userId, name }: { userId: string; name: string }) {
  const unblock = useMutation({
    mutationFn: () => api(`/users/${userId}/block`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.blocked });
      void queryClient.invalidateQueries({ queryKey: keys.conversations });
    },
    onError: (err) => showToast(errorMessage(err), 'error'),
  });
  return (
    <div className="flex flex-wrap items-center justify-center gap-3 border-t border-line bg-panel p-3">
      <p>You blocked {name}.</p>
      <Button variant="secondary" busy={unblock.isPending} onClick={() => unblock.mutate()}>
        Unblock
      </Button>
    </div>
  );
}

function Chat({ conversation }: { conversation: ConversationDto }) {
  const { id: myId } = useCurrentUser();
  const { data: blocked } = useBlockedUsers();
  const history = useMessages(conversation.id);
  const [editing, setEditing] = useState<MessageDto | null>(null);
  const messages = history.data?.pages.flatMap((page) => page.messages);
  useMarkRead(conversation.id, messages);

  const other = otherMember(conversation, myId);
  const isBlocked = other && blocked?.some(({ id }) => id === other.id);

  const reply = (message: MessageDto) => {
    setEditing(null);
    setDraft(conversation.id, {
      replyTo: {
        id: message.id,
        senderId: message.sender.id,
        senderName: message.sender.displayName,
        type: message.type,
        content: message.content,
        deleted: false,
      },
    });
  };

  return (
    <div className="flex h-full flex-col">
      <Header conversation={conversation} />
      {messages ? (
        <MessageList
          conversation={conversation}
          messages={messages}
          hasOlder={history.hasNextPage}
          loadingOlder={history.isFetchingNextPage}
          onLoadOlder={() => void history.fetchNextPage({ cancelRefetch: false })}
          onEdit={setEditing}
          onReply={reply}
        />
      ) : (
        <div className="min-h-0 flex-1">
          {history.error ? (
            <LoadError error={history.error} onRetry={() => void history.refetch()} />
          ) : (
            <Loading label="Loading messages" />
          )}
        </div>
      )}
      {isBlocked ? (
        <BlockedNotice userId={other.id} name={other.displayName} />
      ) : editing ? (
        <EditComposer key={editing.id} message={editing} onClose={() => setEditing(null)} />
      ) : (
        <Composer conversationId={conversation.id} />
      )}
    </div>
  );
}

export function ChatPage() {
  const { conversationId = '' } = useParams();
  const list = useConversations();
  const listed = list.data?.find(({ id }) => id === conversationId);
  // A chat that is not in the list, for example an empty one that the other person opened.
  const single = useQuery({
    queryKey: ['conversation', conversationId],
    queryFn: async () => {
      const found = await api<ConversationDto>(`/conversations/${conversationId}`);
      queryClient.setQueryData<ConversationDto[]>(
        keys.conversations,
        (conversations) => conversations && putConversation(conversations, found),
      );
      return found;
    },
    enabled: list.isSuccess && !listed,
    gcTime: 0,
  });

  if (listed) return <Chat key={conversationId} conversation={listed} />;
  const failed = list.isError ? list : single.isError ? single : null;
  if (failed) {
    return (
      <div className="grid h-full place-content-center justify-items-center">
        <LoadError error={failed.error} onRetry={() => void failed.refetch()} />
        <Link to="/" className="text-accent underline">
          Back to your chats
        </Link>
      </div>
    );
  }
  return <Loading />;
}
