import type { CallDto, CallStatus } from '@chat/shared';
import { ArrowLeft, Phone, PhoneIncoming, PhoneMissed, PhoneOutgoing } from 'lucide-react';
import { Link } from 'react-router';
import { useCallHistory, useCurrentUser } from '../api/queries';
import { Avatar } from '../components/Avatar';
import { IconButton } from '../components/Button';
import { LoadError, Loading } from '../components/States';
import { formatDateTime, formatDuration } from '../lib/format';
import { startCall, useCall } from './callManager';

const OUTGOING_LABELS: Record<CallStatus, string> = {
  completed: 'Outgoing call',
  missed: 'No answer',
  rejected: 'Declined',
  busy: 'Busy',
  cancelled: 'Cancelled',
  failed: 'Connection failed',
};
const INCOMING_LABELS: Record<CallStatus, string> = {
  completed: 'Incoming call',
  missed: 'Missed call',
  rejected: 'You declined',
  busy: 'Missed while you were in another call',
  cancelled: 'Missed call',
  failed: 'Connection failed',
};
const MISSED: CallStatus[] = ['missed', 'busy', 'cancelled'];

function CallRow({ call }: { call: CallDto }) {
  const { id: myId } = useCurrentUser();
  const phase = useCall((state) => state.phase);
  const outgoing = call.caller.id === myId;
  const peer = outgoing ? call.callee : call.caller;
  const missed = !outgoing && MISSED.includes(call.status);
  const Icon = missed ? PhoneMissed : outgoing ? PhoneOutgoing : PhoneIncoming;
  return (
    <li className="flex items-center gap-3 py-3">
      <Avatar name={peer.displayName} url={peer.avatarUrl} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{peer.displayName}</p>
        <p className={`flex items-center gap-1.5 text-sm ${missed ? 'text-danger' : 'text-muted'}`}>
          <Icon aria-hidden className="size-4 shrink-0" />
          {(outgoing ? OUTGOING_LABELS : INCOMING_LABELS)[call.status]}
          {call.status === 'completed' && `, ${formatDuration(call.durationSeconds)}`}
        </p>
        <p className="text-sm text-muted">{formatDateTime(call.startedAt)}</p>
      </div>
      <IconButton
        icon={Phone}
        label={`Call ${peer.displayName}`}
        disabled={phase !== 'idle' && phase !== 'ended'}
        onClick={() => void startCall(peer)}
      />
    </li>
  );
}

export function CallsPage() {
  const { data: calls, error, refetch } = useCallHistory();
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-xl px-5 py-3">
        <header className="flex items-center gap-2">
          <Link
            to="/"
            aria-label="Back to your chats"
            className="grid size-10 place-items-center rounded-full text-muted hover:bg-panel md:hidden"
          >
            <ArrowLeft aria-hidden className="size-5" />
          </Link>
          <h2 className="text-xl font-semibold">Calls</h2>
        </header>
        {!calls &&
          (error ? <LoadError error={error} onRetry={() => void refetch()} /> : <Loading />)}
        {calls?.length === 0 && (
          <p className="py-4 text-muted">
            No calls yet. Open a chat and use the phone button to start one.
          </p>
        )}
        <ul className="divide-y divide-line">
          {calls?.map((call) => (
            <CallRow key={call.id} call={call} />
          ))}
        </ul>
      </div>
    </div>
  );
}
