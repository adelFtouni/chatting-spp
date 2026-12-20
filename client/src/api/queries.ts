import type {
  AccountUser,
  CallDto,
  ConversationDto,
  MessagePage,
  PublicUser,
  SessionInfo,
  UserSearchResult,
} from '@chat/shared';
import { QueryClient, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, ApiError } from './client';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // Repeat only what may succeed the next time.
      retry: (count, err) =>
        count < 2 && err instanceof ApiError && (err.status === 0 || err.status >= 500),
    },
  },
});

export const keys = {
  me: ['me'],
  conversations: ['conversations'],
  messages: (conversationId: string) => ['messages', conversationId],
  calls: ['calls'],
  sessions: ['sessions'],
  blocked: ['blocked'],
  search: (query: string) => ['search', query],
} as const;

/** The signed-in user, or null. */
export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: async ({ signal }) => {
      try {
        return await api<AccountUser>('/auth/me', { signal });
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: Infinity,
  });
}

/** For screens that are only shown to signed-in users. */
export function useCurrentUser(): AccountUser {
  const { data } = useMe();
  if (!data) throw new Error('useCurrentUser needs a signed-in user');
  return data;
}

export const currentUserId = () => queryClient.getQueryData<AccountUser | null>(keys.me)?.id;

// Conversations and messages are kept current by socket events, so they never go stale by age.
export function useConversations() {
  return useQuery({
    queryKey: keys.conversations,
    queryFn: ({ signal }) => api<ConversationDto[]>('/conversations', { signal }),
    staleTime: Infinity,
  });
}

export function useMessages(conversationId: string) {
  return useInfiniteQuery({
    queryKey: keys.messages(conversationId),
    queryFn: ({ pageParam, signal }) => {
      const query = pageParam ? `?cursor=${pageParam}` : '';
      return api<MessagePage>(`/conversations/${conversationId}/messages${query}`, { signal });
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    staleTime: Infinity,
  });
}

export function useUserSearch(query: string) {
  return useQuery({
    queryKey: keys.search(query),
    queryFn: ({ signal }) =>
      api<UserSearchResult[]>(`/users/search?q=${encodeURIComponent(query)}`, { signal }),
    enabled: query !== '',
    placeholderData: (previous) => previous,
  });
}

export function useSessions() {
  return useQuery({
    queryKey: keys.sessions,
    queryFn: () => api<SessionInfo[]>('/auth/sessions'),
    staleTime: 0,
  });
}

export function useBlockedUsers() {
  return useQuery({ queryKey: keys.blocked, queryFn: () => api<PublicUser[]>('/users/blocked') });
}

export function useCallHistory() {
  return useQuery({
    queryKey: keys.calls,
    queryFn: () => api<CallDto[]>('/calls'),
    staleTime: 0,
  });
}
