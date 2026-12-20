import {
  changePasswordSchema,
  deleteAccountSchema,
  updateProfileSchema,
  type AccountUser,
} from '@chat/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { uploadAvatar } from '../api/avatar';
import { api, errorMessage } from '../api/client';
import { keys, queryClient, useBlockedUsers, useCurrentUser, useSessions } from '../api/queries';
import { endSession, logOut, startSession } from '../auth/session';
import { Avatar } from '../components/Avatar';
import { Button } from '../components/Button';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { Field, FormError, inputClass } from '../components/Field';
import { LoadError, Loading } from '../components/States';
import { showFormError } from '../lib/forms';
import { describeDevice, formatDateTime } from '../lib/format';
import { usePreferences, type Theme } from '../stores/preferences';
import { showToast } from '../stores/ui';
import { AvatarPicker } from './AvatarPicker';

const toastError = (err: unknown) => showToast(errorMessage(err), 'error');

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="border-t border-line py-8">
      <h2 id={id} className="mb-4 text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function ProfileSection() {
  const user = useCurrentUser();
  const avatar = useMutation({
    mutationFn: (file: File | null) =>
      file ? uploadAvatar(file) : api<AccountUser>('/users/me/avatar', { method: 'DELETE' }),
    onSuccess: startSession,
    onError: toastError,
  });
  const form = useForm({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: { displayName: user.displayName, bio: user.bio },
  });
  const { errors, isSubmitting, isDirty } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    try {
      const updated = await api<AccountUser>('/users/me', { method: 'PATCH', body: values });
      startSession(updated);
      form.reset({ displayName: updated.displayName, bio: updated.bio });
      showToast('Profile saved');
    } catch (err) {
      showFormError(form, err);
    }
  });

  return (
    <Section title="Profile">
      <div className="space-y-5">
        <AvatarPicker
          name={user.displayName}
          url={user.avatarUrl}
          busy={avatar.isPending}
          onPick={(file) => avatar.mutate(file)}
          onRemove={user.avatarUrl ? () => avatar.mutate(null) : undefined}
        />
        <p className="text-muted">
          @{user.username}, {user.email}
        </p>
        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          <FormError>{errors.root?.message}</FormError>
          <Field
            label="Display name"
            autoComplete="name"
            error={errors.displayName?.message}
            {...form.register('displayName')}
          />
          <Field
            label="About you"
            hint="Visible to everyone who finds you."
            error={errors.bio?.message}
            {...form.register('bio')}
          />
          <Button type="submit" busy={isSubmitting} disabled={!isDirty}>
            Save profile
          </Button>
        </form>
      </div>
    </Section>
  );
}

function PreferencesSection() {
  const { theme, notifications } = usePreferences();
  const themeId = useId();
  const supported = 'Notification' in window;
  const [permission, setPermission] = useState(supported ? Notification.permission : 'denied');

  const toggle = async (enabled: boolean) => {
    usePreferences.setState({ notifications: enabled });
    if (enabled && permission === 'default') setPermission(await Notification.requestPermission());
  };

  return (
    <Section title="Appearance and notifications">
      <label htmlFor={themeId} className="mb-1 block font-medium">
        Theme
      </label>
      <select
        id={themeId}
        value={theme}
        onChange={(event) => usePreferences.setState({ theme: event.target.value as Theme })}
        className={`${inputClass} max-w-60`}
      >
        <option value="system">Same as this device</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
      <label className="mt-5 flex items-center gap-3">
        <input
          type="checkbox"
          checked={notifications && permission === 'granted'}
          disabled={permission === 'denied'}
          onChange={(event) => void toggle(event.target.checked)}
          className="size-5 accent-accent"
        />
        Notify me about new messages
      </label>
      {permission === 'denied' && (
        <p className="mt-1 text-sm text-muted">
          {supported
            ? 'Notifications are blocked. Allow them for this site in your browser settings.'
            : 'This browser does not support notifications.'}
        </p>
      )}
    </Section>
  );
}

function PasswordSection() {
  const form = useForm({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    try {
      await api('/auth/change-password', { method: 'PATCH', body: values });
      form.reset();
      void queryClient.invalidateQueries({ queryKey: keys.sessions });
      showToast('Password changed. Your other devices were logged out.');
    } catch (err) {
      showFormError(form, err);
    }
  });

  return (
    <Section title="Password">
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        <FormError>{errors.root?.message}</FormError>
        <Field
          label="Current password"
          type="password"
          autoComplete="current-password"
          error={errors.currentPassword?.message}
          {...form.register('currentPassword')}
        />
        <Field
          label="New password"
          type="password"
          autoComplete="new-password"
          hint="At least 8 characters, with a letter and a number."
          error={errors.newPassword?.message}
          {...form.register('newPassword')}
        />
        <Button type="submit" busy={isSubmitting}>
          Change password
        </Button>
      </form>
    </Section>
  );
}

function DevicesSection() {
  const { data: sessions, error, refetch } = useSessions();
  const [confirming, setConfirming] = useState(false);
  const revoke = useMutation({
    mutationFn: (id: string) => api(`/auth/sessions/${id}`, { method: 'DELETE' }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: keys.sessions }),
    onError: toastError,
  });

  return (
    <Section title="Where you are logged in">
      {!sessions &&
        (error ? <LoadError error={error} onRetry={() => void refetch()} /> : <Loading />)}
      <ul className="divide-y divide-line">
        {sessions?.map((session) => (
          <li key={session.id} className="flex items-center justify-between gap-4 py-3">
            <div>
              <p className="font-medium">{describeDevice(session.userAgent)}</p>
              <p className="text-sm text-muted">
                {session.current ? 'This device' : `Active ${formatDateTime(session.lastUsedAt)}`},{' '}
                {session.ip}
              </p>
            </div>
            {!session.current && (
              <Button
                variant="secondary"
                disabled={revoke.isPending}
                onClick={() => revoke.mutate(session.id)}
              >
                Log out
              </Button>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => void logOut().catch(toastError)}>
          Log out
        </Button>
        <Button variant="secondary" onClick={() => setConfirming(true)}>
          Log out everywhere
        </Button>
      </div>
      {confirming && (
        <ConfirmDialog
          title="Log out everywhere?"
          message="You will be logged out on every device, including this one."
          action="Log out everywhere"
          onConfirm={async () => {
            await api('/auth/logout-all', { method: 'POST' });
            endSession();
          }}
          onClose={() => setConfirming(false)}
        />
      )}
    </Section>
  );
}

function BlockedSection() {
  const { data: blocked } = useBlockedUsers();
  const unblock = useMutation({
    mutationFn: (id: string) => api(`/users/${id}/block`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.blocked });
      void queryClient.invalidateQueries({ queryKey: keys.conversations });
    },
    onError: toastError,
  });
  if (!blocked) return null;
  return (
    <Section title="Blocked people">
      {blocked.length === 0 && <p className="text-muted">You have not blocked anyone.</p>}
      <ul className="divide-y divide-line">
        {blocked.map((user) => (
          <li key={user.id} className="flex items-center gap-3 py-3">
            <Avatar name={user.displayName} url={user.avatarUrl} />
            <span className="min-w-0 flex-1 truncate">{user.displayName}</span>
            <Button
              variant="secondary"
              disabled={unblock.isPending}
              onClick={() => unblock.mutate(user.id)}
            >
              Unblock
            </Button>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function DeleteAccountDialog({ onClose }: { onClose: () => void }) {
  const form = useForm({
    resolver: zodResolver(deleteAccountSchema),
    defaultValues: { password: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    try {
      await api('/users/me', { method: 'DELETE', body: values });
      endSession();
      showToast('Your account was deleted');
    } catch (err) {
      showFormError(form, err);
    }
  });

  return (
    <Dialog title="Delete your account?" onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        <p>
          Your profile is erased and you leave all groups. Messages you sent stay visible to the
          people you sent them to, without your name. This cannot be undone.
        </p>
        <FormError>{errors.root?.message}</FormError>
        <Field
          label="Your password"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...form.register('password')}
        />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" busy={isSubmitting}>
            Delete account
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function SettingsPage() {
  const user = useCurrentUser();
  const [deleting, setDeleting] = useState(false);
  return (
    <main className="mx-auto max-w-xl px-5 pb-16">
      <header className="flex items-center gap-2 py-5">
        <Link
          to="/"
          aria-label="Back to your chats"
          className="grid size-10 place-items-center rounded-full text-muted hover:bg-panel hover:text-ink"
        >
          <ArrowLeft aria-hidden className="size-5" />
        </Link>
        <h1 className="text-2xl font-semibold">Settings</h1>
      </header>
      <ProfileSection />
      <PreferencesSection />
      <PasswordSection />
      <DevicesSection />
      {user.emailVerified && <BlockedSection />}
      <Section title="Delete account">
        <Button variant="danger" onClick={() => setDeleting(true)}>
          Delete account
        </Button>
        {deleting && <DeleteAccountDialog onClose={() => setDeleting(false)} />}
      </Section>
    </main>
  );
}
