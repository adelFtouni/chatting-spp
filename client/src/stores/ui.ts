import type { ReplyPreview } from '@chat/shared';
import { create } from 'zustand';

export interface Toast {
  id: number;
  message: string;
  kind: 'info' | 'error';
}

interface UiState {
  connected: boolean;
  /** The conversation on screen, if any. */
  activeConversationId: string | null;
  toasts: Toast[];
  /** Who is typing in each conversation. */
  typing: Record<string, string[]>;
  /** Unsent text and the message being answered, kept while switching conversations. */
  drafts: Record<string, { text: string; replyTo: ReplyPreview | null }>;
}

const initial: UiState = {
  connected: false,
  activeConversationId: null,
  toasts: [],
  typing: {},
  drafts: {},
};

export const useUi = create<UiState>()(() => initial);

const TOAST_MS = 5000;
/** A little longer than the interval at which typing is repeated. */
const TYPING_MS = 6000;

let nextToastId = 1;

export function showToast(message: string, kind: Toast['kind'] = 'info'): void {
  const id = nextToastId;
  nextToastId += 1;
  useUi.setState((state) => ({ toasts: [...state.toasts, { id, message, kind }] }));
  setTimeout(() => dismissToast(id), TOAST_MS);
}

export function dismissToast(id: number): void {
  useUi.setState((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
}

const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** Someone who stops without saying so, for example by going offline, is removed after a while. */
export function setTyping(conversationId: string, userId: string, typing: boolean): void {
  const key = `${conversationId}:${userId}`;
  clearTimeout(typingTimers.get(key));
  typingTimers.delete(key);
  if (typing) {
    typingTimers.set(
      key,
      setTimeout(() => setTyping(conversationId, userId, false), TYPING_MS),
    );
  }
  useUi.setState((state) => {
    const others = (state.typing[conversationId] ?? []).filter((id) => id !== userId);
    return {
      typing: { ...state.typing, [conversationId]: typing ? [...others, userId] : others },
    };
  });
}

export function setDraft(conversationId: string, change: Partial<UiState['drafts'][string]>): void {
  useUi.setState((state) => {
    const draft = state.drafts[conversationId] ?? { text: '', replyTo: null };
    return { drafts: { ...state.drafts, [conversationId]: { ...draft, ...change } } };
  });
}

export function resetUi(): void {
  for (const timer of typingTimers.values()) clearTimeout(timer);
  typingTimers.clear();
  useUi.setState((state) => ({ ...initial, toasts: state.toasts }));
}
