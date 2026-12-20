import { LIMITS, type ConversationDto, type PublicUser } from '@chat/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { api, errorMessage } from '../api/client';
import { keys, queryClient, useCurrentUser } from '../api/queries';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { Field, FormError } from '../components/Field';
import { togglePerson } from '../lib/people';
import { putConversation } from '../realtime/cache';
import { PeoplePicker } from './PeoplePicker';

function useOpenConversation(onClose: () => void) {
  const navigate = useNavigate();
  return (conversation: ConversationDto) => {
    queryClient.setQueryData<ConversationDto[]>(
      keys.conversations,
      (list) => list && putConversation(list, conversation),
    );
    onClose();
    void navigate(`/c/${conversation.id}`);
  };
}

export function NewChatDialog({ onClose }: { onClose: () => void }) {
  const me = useCurrentUser();
  const open = useMutation({
    mutationFn: (user: PublicUser) =>
      api<ConversationDto>('/conversations/direct', { method: 'POST', body: { userId: user.id } }),
    onSuccess: useOpenConversation(onClose),
  });
  return (
    <Dialog title="New chat" onClose={onClose}>
      <div className="space-y-3">
        <PeoplePicker
          excludeIds={[me.id]}
          disabled={open.isPending}
          onPick={(user) => open.mutate(user)}
        />
        <FormError>{open.error && errorMessage(open.error)}</FormError>
      </div>
    </Dialog>
  );
}

export function NewGroupDialog({ onClose }: { onClose: () => void }) {
  const me = useCurrentUser();
  const [name, setName] = useState('');
  const [people, setPeople] = useState<PublicUser[]>([]);
  const create = useMutation({
    mutationFn: () =>
      api<ConversationDto>('/conversations/group', {
        method: 'POST',
        body: { name, memberIds: people.map(({ id }) => id) },
      }),
    onSuccess: useOpenConversation(onClose),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };
  return (
    <Dialog title="New group" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field
          label="Group name"
          value={name}
          maxLength={LIMITS.groupNameMax}
          onChange={(event) => setName(event.target.value)}
        />
        <PeoplePicker
          excludeIds={[me.id]}
          picked={people}
          onPick={(user) => setPeople(togglePerson(people, user))}
        />
        <FormError>{create.error && errorMessage(create.error)}</FormError>
        <Button
          type="submit"
          busy={create.isPending}
          disabled={!name.trim() || people.length === 0}
          className="w-full"
        >
          Create group
        </Button>
      </form>
    </Dialog>
  );
}
