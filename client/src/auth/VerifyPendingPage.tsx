import { useMutation } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../api/client';
import { keys, queryClient, useCurrentUser } from '../api/queries';
import { Button } from '../components/Button';
import { FormError } from '../components/Field';
import { showToast } from '../stores/ui';
import { AuthLayout, linkClass } from './AuthLayout';
import { logOut } from './session';

const CHECK_MS = 5000;

/** Shown instead of the chats until the email address is verified. */
export function VerifyPendingPage() {
  const user = useCurrentUser();
  const resend = useMutation({
    mutationFn: () => api('/auth/resend-verification', { method: 'POST' }),
  });

  // The link usually opens in another tab or on a phone; this page then continues by itself.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void queryClient.invalidateQueries({ queryKey: keys.me });
      }
    }, CHECK_MS);
    return () => clearInterval(timer);
  }, []);

  return (
    <AuthLayout
      title="Verify your email address"
      intro={
        <>
          We sent a link to <strong className="text-ink">{user.email}</strong>. Open it to start
          chatting.
        </>
      }
      footer={
        <>
          Wrong address?{' '}
          <Link to="/settings" className={linkClass}>
            Delete this account
          </Link>{' '}
          and sign up again.
        </>
      }
    >
      <div className="space-y-4">
        <FormError>{resend.error && errorMessage(resend.error)}</FormError>
        <div className="flex gap-2">
          <Button busy={resend.isPending} onClick={() => resend.mutate()}>
            {resend.isSuccess ? 'Send again' : 'Send a new link'}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              logOut().catch((err: unknown) => showToast(errorMessage(err), 'error'));
            }}
          >
            Log out
          </Button>
        </div>
        {resend.isSuccess && <p role="status">A new link is on its way.</p>}
      </div>
    </AuthLayout>
  );
}
