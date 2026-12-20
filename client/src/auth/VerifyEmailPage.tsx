import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { api, errorMessage } from '../api/client';
import { keys, queryClient, useMe } from '../api/queries';
import { Loading } from '../components/States';
import { AuthLayout, linkClass } from './AuthLayout';

/** Opened from the link in the verification email. */
export function VerifyEmailPage() {
  const { token = '' } = useParams();
  const { data: user } = useMe();
  const { isPending, error } = useQuery({
    queryKey: ['verify-email', token],
    queryFn: async () => {
      await api(`/auth/verify-email/${encodeURIComponent(token)}`);
      await queryClient.invalidateQueries({ queryKey: keys.me });
      return true;
    },
    staleTime: Infinity,
  });

  if (isPending) {
    return (
      <main className="h-dvh">
        <Loading label="Verifying your email address" />
      </main>
    );
  }
  const next = (
    <Link to={user ? '/' : '/login'} className={linkClass}>
      {user ? (error ? 'Request a new link' : 'Open your chats') : 'Log in'}
    </Link>
  );
  return error ? (
    <AuthLayout
      title="This link did not work"
      intro={`${errorMessage(error)}. Log in to request a new one.`}
      footer={next}
    />
  ) : (
    <AuthLayout title="Email verified" intro="You can start chatting now." footer={next} />
  );
}
