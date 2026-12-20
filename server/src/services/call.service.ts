import type { CallDto, CallEndReason, CallStatus, IceCandidate, IceServer } from '@chat/shared';
import type { Types } from 'mongoose';
import type { AppContext } from '../context';
import { CallModel, type Call } from '../models/Call';
import { UserModel } from '../models/User';
import { PUBLIC_USER_FIELDS, toPublicUser, type PublicUserSource } from '../serializers/user';
import { ConflictError, ForbiddenError, NotFoundError } from '../utils/AppError';
import { isBlockedBetween, type ConversationService } from './conversation.service';

type Id = Types.ObjectId;

const HISTORY_LIMIT = 100;

type CallRecord = Pick<Call, 'caller' | 'callee' | 'startedAt' | 'answeredAt'>;

interface ActiveCall extends CallRecord {
  callId: string;
  callerSocket: string;
  /** Set when one of the callee's devices answers. */
  calleeSocket: string | null;
  ringTimer: NodeJS.Timeout;
  /** Participants whose signaling connection is down, each with the time they have left. */
  dropTimers: Map<string, NodeJS.Timeout>;
}

type CallWithPeople = Omit<Call, 'caller' | 'callee'> & {
  caller: PublicUserSource;
  callee: PublicUserSource;
};

export interface CallTiming {
  ringMs: number;
  reconnectMs: number;
}

/**
 * Relays WebRTC signaling between two people and records the result. Audio never passes through
 * this server. Calls in progress live in memory, so this supports a single server instance.
 */
export function createCallService(
  { env, logger, realtime }: AppContext,
  conversations: ConversationService,
  timing: CallTiming = { ringMs: 30_000, reconnectMs: 10_000 },
) {
  const calls = new Map<string, ActiveCall>();
  const callIdByUser = new Map<string, string>();

  async function record(call: CallRecord, status: CallStatus): Promise<void> {
    const { caller, callee, startedAt, answeredAt } = call;
    const endedAt = new Date();
    const durationSeconds = answeredAt
      ? Math.round((endedAt.getTime() - answeredAt.getTime()) / 1000)
      : 0;
    try {
      await CallModel.create({
        caller,
        callee,
        status,
        startedAt,
        answeredAt,
        endedAt,
        durationSeconds,
      });
    } catch (err) {
      logger.error({ err }, 'Could not save call history');
    }
  }

  /** Returns false if something else ended the call first. */
  function release(call: ActiveCall): boolean {
    if (!calls.delete(call.callId)) return false;
    callIdByUser.delete(call.caller.toString());
    callIdByUser.delete(call.callee.toString());
    clearTimeout(call.ringTimer);
    for (const timer of call.dropTimers.values()) clearTimeout(timer);
    return true;
  }

  async function finish(
    call: ActiveCall,
    status: CallStatus,
    reason: CallEndReason,
  ): Promise<void> {
    if (!release(call)) return;
    await record(call, status);
    for (const user of [call.caller, call.callee]) {
      realtime.toUser(user)?.emit('call:end', { callId: call.callId, reason });
    }
  }

  function requireCall(callId: string, userId: Id): ActiveCall {
    const call = calls.get(callId);
    if (!call || !(call.caller.equals(userId) || call.callee.equals(userId))) {
      throw new NotFoundError('This call has ended');
    }
    return call;
  }

  return {
    iceServers(): IceServer[] {
      const servers: IceServer[] = [];
      if (env.STUN_URLS.length > 0) servers.push({ urls: env.STUN_URLS });
      if (env.TURN_URLS.length > 0) {
        servers.push({
          urls: env.TURN_URLS,
          username: env.TURN_USERNAME,
          credential: env.TURN_CREDENTIAL,
        });
      }
      return servers;
    },

    async offer(
      callerId: Id,
      socketId: string,
      { callId, calleeId, sdp }: { callId: string; calleeId: string; sdp: string },
    ): Promise<void> {
      // Loaded now because the names known when the socket connected may be out of date.
      const [caller, callee] = await Promise.all([
        UserModel.findOne({ _id: callerId, deletedAt: null }).lean(),
        UserModel.findOne({ _id: calleeId, deletedAt: null }).lean(),
      ]);
      if (
        !caller ||
        !callee ||
        !(await conversations.hasDirect(caller._id, calleeId)) ||
        (await isBlockedBetween(caller._id, callee._id))
      ) {
        throw new ForbiddenError('You cannot call this person');
      }

      // Nothing below waits before the call is registered, so two offers cannot interleave.
      if (callIdByUser.has(caller._id.toString()) || calls.has(callId)) {
        throw new ConflictError('You are already in a call');
      }
      const details: CallRecord = {
        caller: caller._id,
        callee: callee._id,
        startedAt: new Date(),
        answeredAt: null,
      };
      if (callIdByUser.has(calleeId)) {
        await record(details, 'busy');
        realtime.toUser(caller._id)?.emit('call:busy', { callId });
        return;
      }
      if (!realtime.isOnline(callee._id)) {
        await record(details, 'missed');
        realtime.toUser(caller._id)?.emit('call:end', { callId, reason: 'unavailable' });
        return;
      }

      const call: ActiveCall = {
        ...details,
        callId,
        callerSocket: socketId,
        calleeSocket: null,
        ringTimer: setTimeout(() => void finish(call, 'missed', 'timeout'), timing.ringMs),
        dropTimers: new Map(),
      };
      calls.set(callId, call);
      callIdByUser.set(caller._id.toString(), callId);
      callIdByUser.set(calleeId, callId);
      realtime.toUser(callee._id)?.emit('call:offer', {
        callId,
        caller: toPublicUser(caller),
        sdp,
      });
    },

    answer(userId: Id, socketId: string, callId: string, sdp: string): void {
      const call = requireCall(callId, userId);
      if (!call.callee.equals(userId) || call.calleeSocket) {
        throw new ConflictError('This call was already answered');
      }
      call.calleeSocket = socketId;
      call.answeredAt = new Date();
      clearTimeout(call.ringTimer);
      realtime.toUser(call.caller)?.emit('call:answer', { callId, sdp });
      realtime
        .toUser(call.callee)
        ?.except(socketId)
        .emit('call:end', { callId, reason: 'answered-elsewhere' });
    },

    candidate(userId: Id, callId: string, candidate: IceCandidate): void {
      const call = requireCall(callId, userId);
      const other = call.caller.equals(userId) ? call.callee : call.caller;
      realtime.toUser(other)?.emit('call:ice-candidate', { callId, candidate });
    },

    async reject(userId: Id, callId: string): Promise<void> {
      const call = requireCall(callId, userId);
      if (!call.callee.equals(userId) || call.calleeSocket) {
        throw new ConflictError('This call was already answered');
      }
      if (!release(call)) return;
      await record(call, 'rejected');
      realtime.toUser(call.caller)?.emit('call:reject', { callId });
      // Stops the ringing on the callee's other devices.
      realtime.toUser(call.callee)?.emit('call:end', { callId, reason: 'ended' });
    },

    async end(userId: Id, callId: string, failed: boolean): Promise<void> {
      const call = requireCall(callId, userId);
      if (failed) await finish(call, 'failed', 'failed');
      else if (call.answeredAt) await finish(call, 'completed', 'ended');
      else await finish(call, 'cancelled', 'cancelled');
    },

    /** Continues an answered call after the participant's connection came back. */
    resume(userId: Id, socketId: string, callId: string): void {
      const call = requireCall(callId, userId);
      if (!call.answeredAt) throw new NotFoundError('This call has ended');
      if (call.caller.equals(userId)) call.callerSocket = socketId;
      else call.calleeSocket = socketId;
      clearTimeout(call.dropTimers.get(userId.toString()));
      call.dropTimers.delete(userId.toString());
    },

    /** The audio may still be flowing, so an answered call gets a moment to reconnect. */
    socketClosed(socketId: string): void {
      for (const call of calls.values()) {
        if (call.callerSocket !== socketId && call.calleeSocket !== socketId) continue;
        if (!call.answeredAt) {
          void finish(call, 'cancelled', 'cancelled');
          continue;
        }
        const user = (call.callerSocket === socketId ? call.caller : call.callee).toString();
        call.dropTimers.set(
          user,
          setTimeout(() => void finish(call, 'completed', 'failed'), timing.reconnectMs),
        );
      }
    },

    async history(userId: Id): Promise<CallDto[]> {
      const found = await CallModel.find({ $or: [{ caller: userId }, { callee: userId }] })
        .sort({ startedAt: -1 })
        .limit(HISTORY_LIMIT)
        .populate([
          { path: 'caller', select: PUBLIC_USER_FIELDS },
          { path: 'callee', select: PUBLIC_USER_FIELDS },
        ])
        .lean<CallWithPeople[]>();
      return found.map((call) => ({
        id: call._id.toString(),
        caller: toPublicUser(call.caller),
        callee: toPublicUser(call.callee),
        status: call.status,
        startedAt: call.startedAt.toISOString(),
        durationSeconds: call.durationSeconds,
      }));
    },
  };
}

export type CallService = ReturnType<typeof createCallService>;
