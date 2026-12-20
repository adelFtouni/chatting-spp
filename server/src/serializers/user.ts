import type { AccountUser, PublicUser } from '@chat/shared';
import type { User } from '../models/User';

/** Fields needed by `toPublicUser`, for `.select()` and `.populate()`. */
export const PUBLIC_USER_FIELDS = 'username displayName bio avatar';

export type PublicUserSource = Pick<User, '_id' | 'username' | 'displayName' | 'bio' | 'avatar'>;

export function toPublicUser(user: PublicUserSource): PublicUser {
  const id = user._id.toString();
  return {
    id,
    username: user.username,
    displayName: user.displayName,
    bio: user.bio,
    // The version changes with each upload, so browsers can cache avatars indefinitely.
    avatarUrl: user.avatar ? `/api/users/${id}/avatar?v=${user.avatar.key.slice(-8)}` : null,
  };
}

export function toAccountUser(user: User): AccountUser {
  return {
    ...toPublicUser(user),
    email: user.email,
    emailVerified: user.emailVerifiedAt !== null,
    createdAt: user.createdAt.toISOString(),
  };
}
