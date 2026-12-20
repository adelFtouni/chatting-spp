import { loginSchema, type AccountUser } from '@chat/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, useLocation } from 'react-router';
import { api } from '../api/client';
import { Button } from '../components/Button';
import { Field, FormError } from '../components/Field';
import { showFormError } from '../lib/forms';
import { AuthLayout, linkClass } from './AuthLayout';
import { startSession } from './session';

export function LoginPage() {
  const location = useLocation();
  const form = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { identifier: '', password: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    try {
      startSession(await api<AccountUser>('/auth/login', { method: 'POST', body: values }));
    } catch (err) {
      showFormError(form, err);
    }
  });

  return (
    <AuthLayout
      title="Log in"
      footer={
        <>
          New here?{' '}
          <Link to="/register" state={location.state as unknown} className={linkClass}>
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
        <FormError>{errors.root?.message}</FormError>
        <Field
          label="Email or username"
          autoComplete="username"
          autoCapitalize="none"
          autoFocus
          error={errors.identifier?.message}
          {...form.register('identifier')}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...form.register('password')}
        />
        <Button type="submit" busy={isSubmitting} className="w-full">
          {isSubmitting ? 'Logging in…' : 'Log in'}
        </Button>
        <p>
          <Link to="/forgot-password" className={linkClass}>
            Forgot your password?
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
