import type { AccountUser } from '@chat/shared';
import { api } from '../api/client';
import { keys, queryClient } from '../api/queries';
import { clearOutbox } from '../stores/outbox';
import { resetUi } from '../stores/ui';

export function startSession(user: AccountUser): void {
  queryClient.setQueryData(keys.me, user);
}

/** Forgets everything about the signed-in user on this device. */
export function endSession(): void {
  queryClient.setQueryData(keys.me, null);
  queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== keys.me[0] });
  clearOutbox();
  resetUi();
}

export async function logOut(): Promise<void> {
  await api('/auth/logout', { method: 'POST' });
  endSession();
}
