import { forgotPasswordSchema, passwordSchema } from '@chat/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useParams } from 'react-router';
import { z } from 'zod';
import { api } from '../api/client';
import { Button } from '../components/Button';
import { Field, FormError } from '../components/Field';
import { showFormError } from '../lib/forms';
import { AuthLayout, linkClass } from './AuthLayout';
import { endSession } from './session';

export function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useForm({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    try {
      await api('/auth/forgot-password', { method: 'POST', body: values });
      setSentTo(values.email);
    } catch (err) {
      showFormError(form, err);
    }
  });

  const backToLogin = (
    <Link to="/login" className={linkClass}>
      Back to log in
    </Link>
  );

  if (sentTo) {
    return (
      <AuthLayout
        title="Check your email"
        intro={`If ${sentTo} belongs to an account, a link to choose a new password is on its way. It works for 1 hour.`}
        footer={backToLogin}
      />
    );
  }
  return (
    <AuthLayout
      title="Reset your password"
      intro="Enter the email address of your account and we will send you a link."
      footer={backToLogin}
    >
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        <FormError>{errors.root?.message}</FormError>
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          autoFocus
          error={errors.email?.message}
          {...form.register('email')}
        />
        <Button type="submit" busy={isSubmitting} className="w-full">
          {isSubmitting ? 'Sending…' : 'Send link'}
        </Button>
      </form>
    </AuthLayout>
  );
}

const newPasswordSchema = z
  .object({ password: passwordSchema, repeat: z.string() })
  .refine(({ password, repeat }) => password === repeat, {
    path: ['repeat'],
    message: 'The passwords do not match',
  });

export function ResetPasswordPage() {
  const { token = '' } = useParams();
  const [done, setDone] = useState(false);
  const form = useForm({
    resolver: zodResolver(newPasswordSchema),
    defaultValues: { password: '', repeat: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async ({ password }) => {
    try {
      const path = `/auth/reset-password/${encodeURIComponent(token)}`;
      await api(path, { method: 'POST', body: { password } });
      // The server ended every session, including one in this browser.
      endSession();
      setDone(true);
    } catch (err) {
      showFormError(form, err);
    }
  });

  if (done) {
    return (
      <AuthLayout
        title="Password changed"
        intro="You have been logged out on all devices."
        footer={
          <Link to="/login" className={linkClass}>
            Log in with your new password
          </Link>
        }
      />
    );
  }
  return (
    <AuthLayout
      title="Choose a new password"
      footer={
        <Link to="/forgot-password" className={linkClass}>
          Request a new link
        </Link>
      }
    >
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        <FormError>{errors.root?.message}</FormError>
        <Field
          label="New password"
          type="password"
          autoComplete="new-password"
          autoFocus
          hint="At least 8 characters, with a letter and a number."
          error={errors.password?.message}
          {...form.register('password')}
        />
        <Field
          label="Repeat the new password"
          type="password"
          autoComplete="new-password"
          error={errors.repeat?.message}
          {...form.register('repeat')}
        />
        <Button type="submit" busy={isSubmitting} className="w-full">
          {isSubmitting ? 'Saving…' : 'Change password'}
        </Button>
      </form>
    </AuthLayout>
  );
}
