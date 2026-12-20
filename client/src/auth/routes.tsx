import { Navigate, Outlet, useLocation } from 'react-router';
import { useMe } from '../api/queries';
import { CallOverlay } from '../calls/CallOverlay';
import { LoadError, Loading } from '../components/States';
import { useRealtime } from '../realtime/useRealtime';
import { VerifyPendingPage } from './VerifyPendingPage';

function FullPage({ children }: { children: React.ReactNode }) {
  return <main className="h-dvh">{children}</main>;
}

/** Mounted on every screen of a verified user, so calls continue while moving around the app. */
function RealtimeOutlet() {
  useRealtime();
  return (
    <>
      <CallOverlay />
      <Outlet />
    </>
  );
}

/** Sends visitors to the login page and brings them back afterwards. */
export function ProtectedRoute() {
  const { data: user, isPending, error, refetch } = useMe();
  const location = useLocation();
  if (isPending) {
    return (
      <FullPage>
        <Loading />
      </FullPage>
    );
  }
  if (user) return user.emailVerified ? <RealtimeOutlet key={user.id} /> : <Outlet />;
  if (error) {
    return (
      <FullPage>
        <LoadError error={error} onRetry={() => void refetch()} />
      </FullPage>
    );
  }
  return <Navigate to="/login" replace state={{ from: location.pathname }} />;
}

/** Chatting needs a verified email address; settings do not. */
export function VerifiedRoute() {
  const { data: user } = useMe();
  return user?.emailVerified ? <Outlet /> : <VerifyPendingPage />;
}

/** Login and registration make no sense for someone who is already signed in. */
export function PublicOnlyRoute() {
  const { data: user, isPending } = useMe();
  const location = useLocation();
  if (isPending) {
    return (
      <FullPage>
        <Loading />
      </FullPage>
    );
  }
  const { from } = (location.state ?? {}) as { from?: string };
  return user ? <Navigate to={from ?? '/'} replace /> : <Outlet />;
}
