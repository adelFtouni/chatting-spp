import {
  LIMITS,
  type ConversationDto,
  type ConversationMember,
  type PublicUser,
} from '@chat/shared';
import { useMutation } from '@tanstack/react-query';
import { ShieldCheck, ShieldOff, UserMinus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api/client';
import { keys, queryClient, useBlockedUsers, useCurrentUser } from '../api/queries';
import { Avatar } from '../components/Avatar';
import { Button, IconButton } from '../components/Button';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { Field, FormError } from '../components/Field';
import { otherMember } from '../lib/conversation';
import { formatLastSeen } from '../lib/format';
import { togglePerson } from '../lib/people';
import { PeoplePicker } from './PeoplePicker';
import { ReportDialog } from './ReportDialog';

interface InfoProps {
  conversation: ConversationDto;
  onClose: () => void;
}

export function ConversationInfo({ conversation, onClose }: InfoProps) {
  const { id: myId } = useCurrentUser();
  const other = otherMember(conversation, myId);
  return other ? (
    <PersonInfo user={other} onClose={onClose} />
  ) : (
    <GroupInfo conversation={conversation} onClose={onClose} />
  );
}

function PersonInfo({ user, onClose }: { user: ConversationMember; onClose: () => void }) {
  const { data: blocked } = useBlockedUsers();
  const [dialog, setDialog] = useState<'block' | 'report' | null>(null);
  const isBlocked = blocked?.some(({ id }) => id === user.id);
  const setBlocked = useMutation({
    mutationFn: (block: boolean) =>
      api(`/users/${user.id}/block`, { method: block ? 'PUT' : 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.blocked });
      void queryClient.invalidateQueries({ queryKey: keys.conversations });
    },
  });

  if (dialog === 'report') return <ReportDialog user={user} onClose={onClose} />;
  if (dialog === 'block') {
    return (
      <ConfirmDialog
        title={`Block ${user.displayName}?`}
        message="You will not be able to message or call each other, or see when the other is online. They are not told."
        action="Block"
        onConfirm={() => setBlocked.mutateAsync(true)}
        onClose={onClose}
      />
    );
  }
  return (
    <Dialog title="About" onClose={onClose}>
      <div className="flex flex-col items-center gap-1 text-center">
        <Avatar size="lg" name={user.displayName} url={user.avatarUrl} />
        <p className="mt-2 text-lg font-semibold">{user.displayName}</p>
        <p className="text-muted">@{user.username}</p>
        <p className="text-sm text-muted">
          {user.online ? 'Online' : formatLastSeen(user.lastSeenAt)}
        </p>
        {user.bio && <p className="mt-2 max-w-full break-words">{user.bio}</p>}
      </div>
      <div className="mt-6 space-y-3">
        <FormError>{setBlocked.error && errorMessage(setBlocked.error)}</FormError>
        <div className="flex justify-center gap-2">
          {isBlocked ? (
            <Button
              variant="secondary"
              busy={setBlocked.isPending}
              onClick={() => setBlocked.mutate(false)}
            >
              Unblock
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => setDialog('block')}>
              Block
            </Button>
          )}
          <Button variant="secondary" onClick={() => setDialog('report')}>
            Report
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function RenameForm({ conversation }: { conversation: ConversationDto }) {
  const [name, setName] = useState(conversation.name ?? '');
  const rename = useMutation({
    mutationFn: () => api(`/conversations/${conversation.id}`, { method: 'PATCH', body: { name } }),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    rename.mutate();
  };
  return (
    <form onSubmit={submit} className="space-y-2">
      <Field
        label="Group name"
        value={name}
        maxLength={LIMITS.groupNameMax}
        error={rename.error ? errorMessage(rename.error) : undefined}
        onChange={(event) => setName(event.target.value)}
      />
      <Button
        type="submit"
        variant="secondary"
        busy={rename.isPending}
        disabled={!name.trim() || name.trim() === conversation.name}
      >
        Rename
      </Button>
    </form>
  );
}

interface AddPeopleProps {
  conversation: ConversationDto;
  onDone: () => void;
}

function AddPeople({ conversation, onDone }: AddPeopleProps) {
  const [people, setPeople] = useState<PublicUser[]>([]);
  const add = useMutation({
    mutationFn: () =>
      api(`/conversations/${conversation.id}/members`, {
        method: 'POST',
        body: { userIds: people.map(({ id }) => id) },
      }),
    onSuccess: onDone,
  });
  return (
    <div className="space-y-3">
      <PeoplePicker
        excludeIds={conversation.members.map(({ id }) => id)}
        picked={people}
        onPick={(user) => setPeople(togglePerson(people, user))}
      />
      <FormError>{add.error && errorMessage(add.error)}</FormError>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button busy={add.isPending} disabled={people.length === 0} onClick={() => add.mutate()}>
          Add to group
        </Button>
      </div>
    </div>
  );
}

function GroupInfo({ conversation, onClose }: InfoProps) {
  const { id: myId } = useCurrentUser();
  const [adding, setAdding] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [removing, setRemoving] = useState<PublicUser | null>(null);
  const { id, members, adminIds } = conversation;
  const groupName = conversation.name ?? 'this group';
  const isAdmin = adminIds.includes(myId);
  const setAdmin = useMutation({
    mutationFn: ({ userId, admin }: { userId: string; admin: boolean }) =>
      api(`/conversations/${id}/admins/${userId}`, { method: admin ? 'PUT' : 'DELETE' }),
  });

  if (leaving) {
    return (
      <ConfirmDialog
        title={`Leave ${groupName}?`}
        message="You will no longer see its messages. An admin can add you again."
        action="Leave group"
        onConfirm={() => api(`/conversations/${id}/leave`, { method: 'POST' })}
        onClose={onClose}
      />
    );
  }
  if (removing) {
    return (
      <ConfirmDialog
        title={`Remove ${removing.displayName}?`}
        message={`They will no longer see the messages in ${groupName}.`}
        action="Remove"
        onConfirm={() => api(`/conversations/${id}/members/${removing.id}`, { method: 'DELETE' })}
        onClose={() => setRemoving(null)}
      />
    );
  }
  return (
    <Dialog title={conversation.name ?? 'Group'} onClose={onClose}>
      <div className="space-y-5">
        {isAdmin && <RenameForm conversation={conversation} />}
        {adding && <AddPeople conversation={conversation} onDone={() => setAdding(false)} />}
        <section aria-label="Members">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="font-semibold">{members.length} members</h3>
            {isAdmin && !adding && (
              <Button variant="secondary" onClick={() => setAdding(true)}>
                Add people
              </Button>
            )}
          </div>
          <FormError>{setAdmin.error && errorMessage(setAdmin.error)}</FormError>
          <ul>
            {members.map((member) => {
              const admin = adminIds.includes(member.id);
              return (
                <li key={member.id} className="flex items-center gap-3 py-2">
                  <Avatar name={member.displayName} url={member.avatarUrl} online={member.online} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">
                      {member.displayName}
                      {member.id === myId && ' (you)'}
                    </p>
                    <p className="truncate text-sm text-muted">
                      @{member.username}
                      {admin && ', admin'}
                    </p>
                  </div>
                  {isAdmin && member.id !== myId && (
                    <div className="flex">
                      <IconButton
                        icon={admin ? ShieldOff : ShieldCheck}
                        label={
                          admin
                            ? `Remove ${member.displayName} as admin`
                            : `Make ${member.displayName} an admin`
                        }
                        disabled={setAdmin.isPending}
                        onClick={() => setAdmin.mutate({ userId: member.id, admin: !admin })}
                      />
                      <IconButton
                        icon={UserMinus}
                        label={`Remove ${member.displayName} from the group`}
                        onClick={() => setRemoving(member)}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
        <Button variant="secondary" className="text-danger" onClick={() => setLeaving(true)}>
          Leave group
        </Button>
      </div>
    </Dialog>
  );
}
