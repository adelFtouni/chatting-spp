import { Mic, MicOff, Phone, PhoneOff, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Avatar } from '../components/Avatar';
import { IconButton } from '../components/Button';
import { formatDuration } from '../lib/format';
import { useNow } from '../lib/hooks';
import {
  acceptCall,
  declineCall,
  dismissCall,
  hangUp,
  toggleMute,
  useCall,
  type CallPhase,
} from './callManager';

/** The incoming call window, and the small panel shown during a call. */
export function CallOverlay() {
  const phase = useCall((state) => state.phase);
  if (phase === 'idle') return null;
  return phase === 'incoming' ? <IncomingCall /> : <CallPanel />;
}

function IncomingCall() {
  const peer = useCall((state) => state.peer);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    // The panel and not a button, so that someone who is typing does not answer by accident.
    panel.current?.focus();
    return () => {
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, []);
  if (!peer) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
      <div
        ref={panel}
        role="alertdialog"
        aria-modal
        aria-label={`${peer.displayName} is calling`}
        tabIndex={-1}
        className="flex w-full max-w-xs flex-col items-center rounded-2xl bg-panel p-8 text-center shadow-xl outline-none"
      >
        <Avatar size="lg" name={peer.displayName} url={peer.avatarUrl} />
        <p className="mt-4 text-xl font-semibold">{peer.displayName}</p>
        <p className="text-muted">Incoming call</p>
        <div className="mt-8 flex gap-12">
          <IconButton
            icon={PhoneOff}
            label="Decline"
            onClick={declineCall}
            tone="danger"
            size="lg"
          />
          <IconButton
            icon={Phone}
            label="Accept"
            onClick={() => void acceptCall()}
            tone="accent"
            size="lg"
          />
        </div>
      </div>
    </div>
  );
}

const PHASE_LABELS: Partial<Record<CallPhase, string>> = {
  outgoing: 'Calling…',
  connecting: 'Connecting…',
};

function CallPanel() {
  const { phase, peer, muted, reconnecting, startedAt, message } = useCall();
  const now = useNow(phase === 'active');
  if (!peer) return null;
  const ended = phase === 'ended';
  const status = ended ? message : reconnecting ? 'Reconnecting…' : PHASE_LABELS[phase];
  return (
    <section
      aria-label={`Call with ${peer.displayName}`}
      className="fixed inset-x-3 top-3 z-50 mx-auto flex max-w-sm items-center gap-3 rounded-2xl border border-line bg-panel p-3 shadow-xl"
    >
      <Avatar name={peer.displayName} url={peer.avatarUrl} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{peer.displayName}</p>
        <p className="text-sm text-muted tabular-nums">
          <span role="status">{status}</span>
          {!status && startedAt && (
            <span role="timer">{formatDuration((now - startedAt) / 1000)}</span>
          )}
        </p>
      </div>
      {ended ? (
        <IconButton icon={X} label="Close" onClick={dismissCall} />
      ) : (
        <>
          <IconButton
            icon={muted ? MicOff : Mic}
            label={muted ? 'Unmute' : 'Mute'}
            onClick={toggleMute}
            tone={muted ? 'warning' : 'plain'}
          />
          <IconButton icon={PhoneOff} label="End call" onClick={hangUp} tone="danger" />
        </>
      )}
    </section>
  );
}
