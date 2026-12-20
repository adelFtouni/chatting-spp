import { randomUUID } from 'node:crypto';
import type { CallDto } from '@chat/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  emit,
  nextEvent,
  unwrap,
  useTestServer,
  type ChatClientSocket,
  type TestClient,
} from './harness';

const server = useTestServer({ callTiming: { ringMs: 400, reconnectMs: 400 } });

async function pair() {
  const alice = await server.user('alice');
  const bob = await server.user('bob');
  await server.direct(alice, bob);
  const [aliceSocket, bobSocket] = await Promise.all([alice.connect(), bob.connect()]);
  return { alice, bob, aliceSocket, bobSocket };
}

const call = (socket: ChatClientSocket, callee: TestClient, callId = randomUUID()) =>
  emit(socket, 'call:offer', { callId, calleeId: callee.id, sdp: 'offer' });

async function ring(socket: ChatClientSocket, callee: TestClient, calleeSocket: ChatClientSocket) {
  const callId = randomUUID();
  const offered = nextEvent(calleeSocket, 'call:offer');
  unwrap(await call(socket, callee, callId));
  return { callId, offer: await offered };
}

const statuses = async (client: TestClient) =>
  ((await client.send('get', '/calls')).body as CallDto[]).map((item) => item.status);

describe('voice calls', () => {
  it('connect two people, relay candidates and save the result', async () => {
    const { alice, bob, aliceSocket, bobSocket } = await pair();
    const { callId, offer } = await ring(aliceSocket, bob, bobSocket);
    expect(offer).toMatchObject({ sdp: 'offer', caller: { username: 'alice' } });

    const answered = nextEvent(aliceSocket, 'call:answer');
    unwrap(await emit(bobSocket, 'call:answer', { callId, sdp: 'answer' }));
    expect(await answered).toEqual({ callId, sdp: 'answer' });

    const candidate = { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 };
    for (const [from, to] of [
      [aliceSocket, bobSocket],
      [bobSocket, aliceSocket],
    ] as const) {
      const relayed = nextEvent(to, 'call:ice-candidate');
      unwrap(await emit(from, 'call:ice-candidate', { callId, candidate }));
      expect(await relayed).toEqual({ callId, candidate });
    }

    const ended = nextEvent(aliceSocket, 'call:end');
    unwrap(await emit(bobSocket, 'call:end', { callId }));
    expect(await ended).toEqual({ callId, reason: 'ended' });
    expect(await statuses(alice)).toEqual(['completed']);
    expect(await statuses(bob)).toEqual(['completed']);
  });

  it('can be declined', async () => {
    const { bob, aliceSocket, bobSocket } = await pair();
    const { callId } = await ring(aliceSocket, bob, bobSocket);
    const rejected = nextEvent(aliceSocket, 'call:reject');
    unwrap(await emit(bobSocket, 'call:reject', { callId }));
    expect(await rejected).toEqual({ callId });
    expect(await statuses(bob)).toEqual(['rejected']);
  });

  it('stop ringing after a while', async () => {
    const { bob, aliceSocket, bobSocket } = await pair();
    const stopped = nextEvent(bobSocket, 'call:end');
    await ring(aliceSocket, bob, bobSocket);
    expect((await stopped).reason).toBe('timeout');
    expect(await statuses(bob)).toEqual(['missed']);
  });

  it('can be cancelled by the caller, also by closing the page', async () => {
    const { bob, aliceSocket, bobSocket } = await pair();
    const { callId } = await ring(aliceSocket, bob, bobSocket);
    const cancelled = nextEvent(bobSocket, 'call:end');
    unwrap(await emit(aliceSocket, 'call:end', { callId }));
    expect((await cancelled).reason).toBe('cancelled');

    await ring(aliceSocket, bob, bobSocket);
    const closed = nextEvent(bobSocket, 'call:end');
    aliceSocket.disconnect();
    expect((await closed).reason).toBe('cancelled');
  });

  it('report a busy line', async () => {
    const { bob, aliceSocket, bobSocket } = await pair();
    const carol = await server.user('carol');
    await server.direct(carol, bob);
    const carolSocket = await carol.connect();
    await ring(aliceSocket, bob, bobSocket);

    const busy = nextEvent(carolSocket, 'call:busy');
    const callId = randomUUID();
    unwrap(await call(carolSocket, bob, callId));
    expect(await busy).toEqual({ callId });
    expect(await statuses(carol)).toEqual(['busy']);
    // The caller cannot start a second call either.
    expect(await call(aliceSocket, carol)).toMatchObject({ ok: false });
  });

  it('end at once when the other person is offline', async () => {
    const { alice, bob, aliceSocket, bobSocket } = await pair();
    const offline = nextEvent(aliceSocket, 'presence:update', (event) => !event.online);
    bobSocket.disconnect();
    await offline;
    const ended = nextEvent(aliceSocket, 'call:end');
    unwrap(await call(aliceSocket, bob));
    expect((await ended).reason).toBe('unavailable');
    expect(await statuses(alice)).toEqual(['missed']);
  });

  it('ring every device and stop on the others once one answers', async () => {
    const { bob, aliceSocket, bobSocket } = await pair();
    const tablet = await bob.connect();
    const onTablet = nextEvent(tablet, 'call:offer');
    const { callId } = await ring(aliceSocket, bob, bobSocket);
    await onTablet;
    const stopped = nextEvent(tablet, 'call:end');
    unwrap(await emit(bobSocket, 'call:answer', { callId, sdp: 'answer' }));
    expect((await stopped).reason).toBe('answered-elsewhere');
    const late = await emit(tablet, 'call:answer', { callId, sdp: 'late' });
    expect(late).toMatchObject({ ok: false, error: { code: 'CONFLICT' } });
  });

  it('survive a short disconnect but not a long one', async () => {
    const { alice, bob, aliceSocket, bobSocket } = await pair();
    const { callId } = await ring(aliceSocket, bob, bobSocket);
    unwrap(await emit(bobSocket, 'call:answer', { callId, sdp: 'answer' }));

    aliceSocket.disconnect();
    const back = await alice.connect();
    unwrap(await emit(back, 'call:resume', { callId }));
    await new Promise((resolve) => setTimeout(resolve, 500));
    const candidate = { candidate: 'candidate:2' };
    unwrap(await emit(back, 'call:ice-candidate', { callId, candidate }));

    const lost = nextEvent(bobSocket, 'call:end');
    back.disconnect();
    expect((await lost).reason).toBe('failed');
    await vi.waitFor(async () => expect(await statuses(bob)).toEqual(['completed']));
  });

  it('are refused for strangers, blocked people and outsiders', async () => {
    const { alice, bob, aliceSocket, bobSocket } = await pair();
    const eve = await server.user('eve');
    const eveSocket = await eve.connect();
    expect(await call(eveSocket, bob)).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });

    const { callId } = await ring(aliceSocket, bob, bobSocket);
    for (const [event, payload] of [
      ['call:answer', { callId, sdp: 'x' }],
      ['call:end', { callId }],
      ['call:ice-candidate', { callId, candidate: { candidate: 'x' } }],
    ] as const) {
      expect(await emit(eveSocket, event, payload)).toMatchObject({ ok: false });
    }
    unwrap(await emit(aliceSocket, 'call:end', { callId }));
    await bob.send('put', `/users/${alice.id}/block`);
    expect(await call(aliceSocket, bob)).toMatchObject({ ok: false, error: { code: 'FORBIDDEN' } });
  });

  it('offer the configured STUN and TURN servers to signed-in users only', async () => {
    const alice = await server.user('alice');
    expect((await alice.send('get', '/calls/ice-servers')).status).toBe(200);
    expect((await server.guest().send('get', '/calls/ice-servers')).status).toBe(401);
  });
});
