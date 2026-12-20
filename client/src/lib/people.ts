import type { PublicUser } from '@chat/shared';

/** Adds the person, or removes them if they were already picked. */
export function togglePerson(people: PublicUser[], user: PublicUser): PublicUser[] {
  return people.some(({ id }) => id === user.id)
    ? people.filter(({ id }) => id !== user.id)
    : [...people, user];
}
