import type { CallEndReason, IceCandidate, IceServer, PublicUser } from '@chat/shared';
import { create } from 'zustand';
import { api, errorMessage } from '../api/client';
import { keys, queryClient } from '../api/queries';
import { closeStream, MicrophoneError, openMicrophone } from '../lib/microphone';
import { notify, request, socket } from '../realtime/socket';
import { showToast } from '../stores/ui';
import { startRinging, stopRinging } from './ringtone';

export type CallPhase = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'active' | 'ended';

interface CallState {
  phase: CallPhase;
  callId: string | null;
  peer: PublicUser | null;
  muted: boolean;
  /** The audio connection was lost and the browser is trying to restore it. */
  reconnecting: boolean;
  /** When the audio connected, in milliseconds. */
  startedAt: number | null;
  /** Why the call ended. */
  message: string;
}

const idle: CallState = {
  phase: 'idle',
  callId: null,
  peer: null,
  muted: false,
  reconnecting: false,
  startedAt: null,
  message: '',
};

export const useCall = create<CallState>()(() => idle);

const CONNECT_TIMEOUT_MS = 20_000;
const SHOW_RESULT_MS = 3_000;
/** Problems come with instructions, which take longer to read. */
const SHOW_PROBLEM_MS = 8_000;

const END_MESSAGES: Record<CallEndReason, string> = {
  ended: 'Call ended',
  cancelled: 'Call cancelled',
  timeout: 'No answer',
  unavailable: 'Not available right now',
  'answered-elsewhere': 'Answered on another device',
  failed: 'The connection was lost',
};

interface IncomingOffer {
  callId: string;
  caller: PublicUser;
  sdp: string;
}

let connection: RTCPeerConnection | null = null;
let microphone: MediaStream | null = null;
const speaker = new Audio();
speaker.autoplay = true;

/** The offer being shown, or one that arrived while this user was calling the same person. */
let offer: IncomingOffer | null = null;
/** Candidates can arrive before the description they belong to. */
let remoteCandidates: IceCandidate[] = [];
/** The server only relays candidates for calls it knows, so early ones wait here. */
let localCandidates: IceCandidate[] | null = [];
let connectTimer: ReturnType<typeof setTimeout> | undefined;
let resultTimer: ReturnType<typeof setTimeout> | undefined;

const isCurrent = (callId: string) => useCall.getState().callId === callId;

function closeMedia(): void {
  stopRinging();
  clearTimeout(connectTimer);
  if (connection) {
    connection.onicecandidate = null;
    connection.ontrack = null;
    connection.onconnectionstatechange = null;
    connection.close();
  }
  connection = null;
  closeStream(microphone);
  microphone = null;
  speaker.srcObject = null;
  remoteCandidates = [];
  localCandidates = [];
}

/** Ends the call on this device and briefly shows why. */
function finish(message: string, showMs = SHOW_RESULT_MS): void {
  closeMedia();
  offer = null;
  useCall.setState({ phase: 'ended', callId: null, message, reconnecting: false });
  clearTimeout(resultTimer);
  resultTimer = setTimeout(dismissCall, showMs);
  void queryClient.invalidateQueries({ queryKey: keys.calls });
}

export function dismissCall(): void {
  if (useCall.getState().phase === 'ended') useCall.setState(idle);
}

function begin(state: Pick<CallState, 'phase' | 'callId' | 'peer'>): void {
  clearTimeout(resultTimer);
  closeMedia();
  useCall.setState({ ...idle, ...state });
}

function showIncoming(incoming: IncomingOffer): void {
  begin({ phase: 'incoming', callId: incoming.callId, peer: incoming.caller });
  offer = incoming;
  startRinging('incoming');
}

function fail(callId: string, message: string): void {
  if (!isCurrent(callId)) return;
  notify('call:end', { callId, failed: true });
  finish(message, SHOW_PROBLEM_MS);
}

function armConnectTimeout(callId: string): void {
  clearTimeout(connectTimer);
  connectTimer = setTimeout(
    () => fail(callId, 'The call could not connect. A firewall may be blocking it.'),
    CONNECT_TIMEOUT_MS,
  );
}

/** Opens the microphone and prepares the connection. Returns null if the call ended meanwhile. */
async function connect(callId: string): Promise<RTCPeerConnection | null> {
  const [stream, iceServers] = await Promise.all([
    openMicrophone(),
    api<IceServer[]>('/calls/ice-servers').catch((): IceServer[] => []),
  ]);
  if (!isCurrent(callId)) {
    closeStream(stream);
    return null;
  }
  microphone = stream;

  const peer = new RTCPeerConnection({ iceServers });
  connection = peer;
  for (const track of stream.getAudioTracks()) {
    track.enabled = !useCall.getState().muted;
    track.onended = () => showToast('Your microphone was disconnected', 'error');
    peer.addTrack(track, stream);
  }

  peer.onicecandidate = ({ candidate }) => {
    if (!candidate) return;
    const json = candidate.toJSON();
    const payload = { ...json, candidate: json.candidate ?? '' };
    if (localCandidates) localCandidates.push(payload);
    else notify('call:ice-candidate', { callId, candidate: payload });
  };
  peer.ontrack = ({ streams }) => {
    speaker.srcObject = streams[0] ?? null;
    speaker.play().catch(() => showToast('Click anywhere to hear the call', 'error'));
  };
  peer.onconnectionstatechange = () => {
    if (peer !== connection) return;
    if (peer.connectionState === 'connected') {
      clearTimeout(connectTimer);
      const startedAt = useCall.getState().startedAt ?? Date.now();
      useCall.setState({ phase: 'active', reconnecting: false, startedAt });
    } else if (peer.connectionState === 'disconnected') {
      useCall.setState({ reconnecting: true });
    } else if (peer.connectionState === 'failed') {
      fail(callId, END_MESSAGES.failed);
    }
  };
  return peer;
}

function releaseLocalCandidates(callId: string): void {
  const waiting = localCandidates ?? [];
  localCandidates = null;
  for (const candidate of waiting) notify('call:ice-candidate', { callId, candidate });
}

async function applyRemote(peer: RTCPeerConnection, description: RTCSessionDescriptionInit) {
  await peer.setRemoteDescription(description);
  const waiting = remoteCandidates;
  remoteCandidates = [];
  for (const candidate of waiting) await addCandidate(peer, candidate);
}

async function addCandidate(peer: RTCPeerConnection, candidate: IceCandidate): Promise<void> {
  // One unusable candidate does not matter as long as another one works.
  await peer.addIceCandidate(candidate).catch(() => undefined);
}

function reportFailure(callId: string, err: unknown, announce: () => void): void {
  if (!isCurrent(callId)) return;
  announce();
  finish(err instanceof MicrophoneError ? err.message : errorMessage(err), SHOW_PROBLEM_MS);
}

export async function startCall(peer: PublicUser): Promise<void> {
  const { phase } = useCall.getState();
  if (phase !== 'idle' && phase !== 'ended') return;
  const callId = crypto.randomUUID();
  begin({ phase: 'outgoing', callId, peer });
  let offered = false;
  try {
    const pc = await connect(callId);
    if (!pc) return;
    await pc.setLocalDescription();
    if (!isCurrent(callId)) return;
    startRinging('outgoing');
    offered = true;
    await request('call:offer', {
      callId,
      calleeId: peer.id,
      sdp: pc.localDescription?.sdp ?? '',
    });
    if (isCurrent(callId)) releaseLocalCandidates(callId);
  } catch (err) {
    // Both people called each other at once: theirs got through, so show it instead.
    if (offer && isCurrent(callId)) {
      showIncoming(offer);
      return;
    }
    reportFailure(callId, err, () => {
      if (offered) notify('call:end', { callId, failed: true });
    });
  }
}

export async function acceptCall(): Promise<void> {
  const { phase } = useCall.getState();
  if (phase !== 'incoming' || !offer) return;
  const { callId, sdp } = offer;
  stopRinging();
  useCall.setState({ phase: 'connecting' });
  try {
    const pc = await connect(callId);
    if (!pc) return;
    await applyRemote(pc, { type: 'offer', sdp });
    await pc.setLocalDescription();
    if (!isCurrent(callId)) return;
    await request('call:answer', { callId, sdp: pc.localDescription?.sdp ?? '' });
    if (!isCurrent(callId)) return;
    releaseLocalCandidates(callId);
    if (useCall.getState().phase === 'connecting') armConnectTimeout(callId);
  } catch (err) {
    reportFailure(callId, err, () => notify('call:end', { callId, failed: true }));
  }
}

export function declineCall(): void {
  const { phase, callId } = useCall.getState();
  if (phase !== 'incoming' || !callId) return;
  notify('call:reject', { callId });
  finish('Call declined');
}

export function hangUp(): void {
  const { phase, callId } = useCall.getState();
  if (!callId) return;
  notify('call:end', { callId });
  finish(phase === 'outgoing' ? END_MESSAGES.cancelled : END_MESSAGES.ended);
}

export function toggleMute(): void {
  const muted = !useCall.getState().muted;
  microphone?.getAudioTracks().forEach((track) => (track.enabled = !muted));
  useCall.setState({ muted });
}

/** Listens for call events. Returns a cleanup function, which also ends a running call. */
export function bindCallEvents(): () => void {
  const onOffer = (incoming: IncomingOffer) => {
    const { phase, peer } = useCall.getState();
    if (phase === 'idle' || phase === 'ended') showIncoming(incoming);
    else if (phase === 'outgoing' && peer?.id === incoming.caller.id) offer = incoming;
  };
  const onAnswer = ({ callId, sdp }: { callId: string; sdp: string }) => {
    if (!isCurrent(callId) || !connection) return;
    stopRinging();
    useCall.setState({ phase: 'connecting' });
    armConnectTimeout(callId);
    applyRemote(connection, { type: 'answer', sdp }).catch(() =>
      fail(callId, 'The call could not connect.'),
    );
  };
  const onCandidate = (event: { callId: string; candidate: IceCandidate }) => {
    if (!isCurrent(event.callId)) return;
    if (connection?.remoteDescription) void addCandidate(connection, event.candidate);
    else remoteCandidates.push(event.candidate);
  };
  const onReject = ({ callId }: { callId: string }) => {
    if (isCurrent(callId)) finish('Call declined');
  };
  const onBusy = ({ callId }: { callId: string }) => {
    if (isCurrent(callId)) finish('In another call');
  };
  const onEnd = ({ callId, reason }: { callId: string; reason: CallEndReason }) => {
    if (offer?.callId === callId) offer = null;
    if (!isCurrent(callId)) return;
    const missed = useCall.getState().phase === 'incoming' && reason !== 'answered-elsewhere';
    finish(missed ? 'Missed call' : END_MESSAGES[reason]);
  };
  // Signaling came back. The audio never stopped, so tell the server the call goes on.
  const onReady = () => {
    const { phase, callId } = useCall.getState();
    if (!callId || (phase !== 'active' && phase !== 'connecting')) return;
    request('call:resume', { callId }).catch(() => {
      if (isCurrent(callId)) finish(END_MESSAGES.failed);
    });
  };

  socket.on('call:offer', onOffer);
  socket.on('call:answer', onAnswer);
  socket.on('call:ice-candidate', onCandidate);
  socket.on('call:reject', onReject);
  socket.on('call:busy', onBusy);
  socket.on('call:end', onEnd);
  socket.on('ready', onReady);
  return () => {
    socket.off('call:offer', onOffer);
    socket.off('call:answer', onAnswer);
    socket.off('call:ice-candidate', onCandidate);
    socket.off('call:reject', onReject);
    socket.off('call:busy', onBusy);
    socket.off('call:end', onEnd);
    socket.off('ready', onReady);
    closeMedia();
    offer = null;
    useCall.setState(idle);
  };
}
