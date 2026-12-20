import type { PublicUser } from '@chat/shared';
import { Check, X } from 'lucide-react';
import { useState } from 'react';
import { errorMessage } from '../api/client';
import { useUserSearch } from '../api/queries';
import { Avatar } from '../components/Avatar';
import { Field, FormError } from '../components/Field';
import { useDebounced } from '../lib/hooks';

interface PeoplePickerProps {
  /** Called with the person that was clicked. */
  onPick: (user: PublicUser) => void;
  /** Already picked, when several people can be chosen. */
  picked?: PublicUser[];
  excludeIds?: string[];
  disabled?: boolean;
}

export function PeoplePicker({ onPick, picked, excludeIds = [], disabled }: PeoplePickerProps) {
  const [text, setText] = useState('');
  const query = useDebounced(text.trim());
  const { data, error } = useUserSearch(query);
  const results = query ? data?.filter(({ id }) => !excludeIds.includes(id)) : undefined;

  return (
    <div className="space-y-3">
      <Field
        label="Find people"
        type="search"
        placeholder="Name or username"
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {picked && picked.length > 0 && (
        <ul aria-label="Selected people" className="flex flex-wrap gap-2">
          {picked.map((user) => (
            <li key={user.id}>
              <button
                type="button"
                aria-label={`Remove ${user.displayName}`}
                onClick={() => onPick(user)}
                className="flex items-center gap-1 rounded-full bg-accent-soft px-3 py-1 text-sm"
              >
                {user.displayName}
                <X aria-hidden className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <FormError>{error && errorMessage(error)}</FormError>
      <ul aria-label="Search results" className="max-h-72 overflow-y-auto">
        {results?.map((user) => {
          const isPicked = picked?.some(({ id }) => id === user.id);
          return (
            <li key={user.id}>
              <button
                type="button"
                disabled={disabled}
                aria-pressed={picked ? Boolean(isPicked) : undefined}
                onClick={() => onPick(user)}
                className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-canvas"
              >
                <Avatar name={user.displayName} url={user.avatarUrl} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{user.displayName}</span>
                  <span className="block truncate text-sm text-muted">@{user.username}</span>
                </span>
                {isPicked && <Check aria-hidden className="size-5 text-accent" />}
              </button>
            </li>
          );
        })}
      </ul>
      {results?.length === 0 && (
        <p role="status" className="text-muted">
          Nobody found for “{query}”.
        </p>
      )}
    </div>
  );
}
