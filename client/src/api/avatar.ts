import type { AccountUser } from '@chat/shared';
import { api } from './client';

export function uploadAvatar(file: File): Promise<AccountUser> {
  const form = new FormData();
  form.set('file', file);
  return api<AccountUser>('/users/me/avatar', { method: 'POST', body: form });
}
