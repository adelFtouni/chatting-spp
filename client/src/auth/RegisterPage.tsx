import { registerSchema, type AccountUser } from '@chat/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useLocation } from 'react-router';
import { uploadAvatar } from '../api/avatar';
import { api, errorMessage } from '../api/client';
import { Button } from '../components/Button';
import { Field, FormError } from '../components/Field';
import { showFormError } from '../lib/forms';
import { AvatarPicker } from '../settings/AvatarPicker';
import { showToast } from '../stores/ui';
import { AuthLayout, linkClass } from './AuthLayout';
import { startSession } from './session';

export function RegisterPage() {
  const location = useLocation();
  const [avatar, setAvatar] = useState<File | null>(null);
  const form = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: { displayName: '', username: '', email: '', password: '' },
  });
  const { errors, isSubmitting } = form.formState;
  const displayName = useWatch({ control: form.control, name: 'displayName' });

  const submit = form.handleSubmit(async (values) => {
    let user: AccountUser;
    try {
      user = await api<AccountUser>('/auth/register', { method: 'POST', body: values });
    } catch (err) {
      showFormError(form, err);
      return;
    }
    // The account exists from here on, so a bad photo must not look like a failed registration.
    if (avatar) {
      try {
        user = await uploadAvatar(avatar);
      } catch (err) {
        showToast(`Your photo was not saved. ${errorMessage(err)}`, 'error');
      }
    }
    startSession(user);
  });

  return (
    <AuthLayout
      title="Create an account"
      footer={
        <>
          Already have one?{' '}
          <Link to="/login" state={location.state as unknown} className={linkClass}>
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        <FormError>{errors.root?.message}</FormError>
        <AvatarPicker
          name={displayName}
          file={avatar}
          onPick={setAvatar}
          onRemove={avatar ? () => setAvatar(null) : undefined}
        />
        <Field
          label="Display name"
          autoComplete="name"
          error={errors.displayName?.message}
          {...form.register('displayName')}
        />
        <Field
          label="Username"
          autoComplete="username"
          autoCapitalize="none"
          hint="Other people find you by this name."
          error={errors.username?.message}
          {...form.register('username')}
        />
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...form.register('email')}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="new-password"
          hint="At least 8 characters, with a letter and a number."
          error={errors.password?.message}
          {...form.register('password')}
        />
        <Button type="submit" busy={isSubmitting} className="w-full">
          {isSubmitting ? 'Creating your account…' : 'Create account'}
        </Button>
      </form>
    </AuthLayout>
  );
}
