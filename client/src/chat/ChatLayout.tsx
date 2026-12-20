import { MessagesSquare } from 'lucide-react';
import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router';
import { useConversations } from '../api/queries';
import { Sidebar } from './Sidebar';

/** The list beside the open chat. Narrow screens show one of the two at a time. */
export function ChatLayout() {
  const { pathname } = useLocation();
  const { data: conversations } = useConversations();
  const atList = pathname === '/';
  const unread = conversations?.reduce((sum, { unreadCount }) => sum + unreadCount, 0) ?? 0;

  useEffect(() => {
    document.title = unread > 0 ? `(${unread}) Chat` : 'Chat';
    return () => {
      document.title = 'Chat';
    };
  }, [unread]);

  return (
    <div className="flex h-dvh">
      <div
        className={`w-full shrink-0 border-line bg-panel md:block md:w-80 md:border-r lg:w-96 ${atList ? '' : 'hidden'}`}
      >
        <Sidebar />
      </div>
      <main className={`min-w-0 flex-1 md:block ${atList ? 'hidden' : ''}`}>
        <Outlet />
      </main>
    </div>
  );
}

export function NoChatSelected() {
  return (
    <div className="grid h-full place-content-center justify-items-center gap-3 p-6 text-muted">
      <MessagesSquare aria-hidden className="size-10" />
      <p>Choose a chat, or start a new one.</p>
    </div>
  );
}
