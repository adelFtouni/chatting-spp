import {
  callAnswerSchema,
  callEndSchema,
  callIdSchema,
  callOfferSchema,
  iceCandidateSchema,
} from '@chat/shared';
import type { CallService } from '../services/call.service';
import type { Bind, ChatSocket } from './handler';

export function registerCallHandlers(socket: ChatSocket, bind: Bind, calls: CallService): void {
  const { user } = socket.data.auth;

  bind('call:offer', callOfferSchema, async (input) => {
    await calls.offer(user._id, socket.id, input);
    return null;
  });
  bind('call:answer', callAnswerSchema, ({ callId, sdp }) => {
    calls.answer(user._id, socket.id, callId, sdp);
    return null;
  });
  bind('call:ice-candidate', iceCandidateSchema, ({ callId, candidate }) => {
    calls.candidate(user._id, callId, candidate);
    return null;
  });
  bind('call:reject', callIdSchema, async ({ callId }) => {
    await calls.reject(user._id, callId);
    return null;
  });
  bind('call:end', callEndSchema, async ({ callId, failed }) => {
    await calls.end(user._id, callId, failed ?? false);
    return null;
  });
  bind('call:resume', callIdSchema, ({ callId }) => {
    calls.resume(user._id, socket.id, callId);
    return null;
  });
}
